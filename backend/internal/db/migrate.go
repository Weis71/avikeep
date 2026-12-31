package db

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MigrateMode selects what Migrate may do.
type MigrateMode string

const (
	// MigrateAuto applies what is missing. The default.
	MigrateAuto MigrateMode = "auto"
	// MigrateCheck changes nothing and fails if something is missing, for
	// people who apply changes to the database by hand.
	MigrateCheck MigrateMode = "check"
)

// ParseMigrateMode reads DB_MIGRATE.
func ParseMigrateMode(s string) (MigrateMode, error) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "", "auto":
		return MigrateAuto, nil
	case "check":
		return MigrateCheck, nil
	}
	return "", fmt.Errorf("DB_MIGRATE must be auto or check, not %q", s)
}

var (
	// ErrPendingMigrations: the database is older than the program (check mode).
	ErrPendingMigrations = errors.New("the database is older than this version of AVIkeep")
	// ErrForeignDatabase: the database is not one this program can use.
	ErrForeignDatabase = errors.New("this database cannot be used by this version of AVIkeep")
)

// migrationLock makes servers that start together take turns.
const migrationLock int64 = 0x4156494b45455001

var migrationName = regexp.MustCompile(`^\d{3}_[a-z0-9_]+\.sql$`)

type migration struct {
	version  string // the file name without ".sql"
	script   string
	checksum string
}

// loadMigrations reads the embedded files in order. A file with a wrong name
// or a number that is used twice is an error, not something to skip.
func loadMigrations(files fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		return nil, err
	}
	var out []migration
	for _, e := range entries { // sorted by name
		name := e.Name()
		if !strings.HasSuffix(name, ".sql") {
			continue
		}
		if !migrationName.MatchString(name) {
			return nil, fmt.Errorf("migration %q is not named 001_some_words.sql", name)
		}
		if n := len(out); n > 0 && out[n-1].version[:3] == name[:3] {
			return nil, fmt.Errorf("two migrations have the number %s", name[:3])
		}
		raw, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, err
		}
		script := strings.ReplaceAll(string(raw), "\r\n", "\n")
		sum := sha256.Sum256([]byte(script))
		out = append(out, migration{strings.TrimSuffix(name, ".sql"), script, hex.EncodeToString(sum[:])})
	}
	return out, nil
}

// Migrate brings the database to the structure this program needs and
// returns the names of the migrations it applied (or, in check mode, the
// ones that are missing). Each file runs in a transaction of its own: when
// one fails, nothing of it stays and the server does not start.
//
// It refuses databases it does not know: one that holds something else, one
// written by a newer version, and one whose applied migrations differ from
// the files of the same name.
func Migrate(ctx context.Context, pool *pgxpool.Pool, files fs.FS, mode MigrateMode) ([]string, error) {
	migrations, err := loadMigrations(files)
	if err != nil {
		return nil, err
	}
	// A connection of its own, closed at the end: that is what releases the
	// lock, whatever happens in between.
	pooled, err := pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	conn := pooled.Hijack()
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = conn.Close(closeCtx)
	}()
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationLock); err != nil {
		return nil, err
	}

	applied, err := appliedMigrations(ctx, conn)
	if err != nil {
		return nil, err
	}
	if applied == nil && mode == MigrateAuto {
		if _, err := conn.Exec(ctx, `CREATE TABLE schema_migrations (
			version    text PRIMARY KEY,
			checksum   text NOT NULL,
			applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
			return nil, err
		}
	}
	for version := range applied {
		if !slices.ContainsFunc(migrations, func(m migration) bool { return m.version == version }) {
			return nil, fmt.Errorf("%w: it was changed by a newer version (%s); use that version or restore a backup", ErrForeignDatabase, version)
		}
	}

	var todo []string
	for _, m := range migrations {
		if sum, ok := applied[m.version]; ok {
			if sum != m.checksum {
				return nil, fmt.Errorf("%w: %s was applied with a different content", ErrForeignDatabase, m.version)
			}
			continue
		}
		todo = append(todo, m.version)
		if mode != MigrateAuto {
			continue
		}
		log.Printf("[db] applying %s", m.version)
		if err := applyMigration(ctx, conn, m); err != nil {
			return todo[:len(todo)-1], fmt.Errorf("migration %s failed, nothing of it was kept: %w", m.version, err)
		}
	}
	if mode == MigrateCheck && len(todo) > 0 {
		return todo, fmt.Errorf("%w: missing %s; start with DB_MIGRATE=auto to apply", ErrPendingMigrations, strings.Join(todo, ", "))
	}
	return todo, nil
}

// appliedMigrations returns version → checksum, or nil for an empty database.
func appliedMigrations(ctx context.Context, conn *pgx.Conn) (map[string]string, error) {
	var tracked, checksums bool
	var tables int
	if err := conn.QueryRow(ctx, `
		SELECT to_regclass('schema_migrations') IS NOT NULL,
		       EXISTS (SELECT 1 FROM information_schema.columns
		                WHERE table_schema = current_schema() AND table_name = 'schema_migrations' AND column_name = 'checksum'),
		       (SELECT count(*) FROM pg_tables WHERE schemaname = current_schema())`).Scan(&tracked, &checksums, &tables); err != nil {
		return nil, err
	}
	if !tracked {
		if tables > 0 {
			return nil, fmt.Errorf("%w: it already contains other tables; AVIkeep needs an empty database", ErrForeignDatabase)
		}
		return nil, nil
	}
	if !checksums {
		return nil, fmt.Errorf("%w: it belongs to a test version from before 1.0, which cannot be upgraded; start with an empty database", ErrForeignDatabase)
	}
	rows, err := conn.Query(ctx, `SELECT version, checksum FROM schema_migrations`)
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	var version, sum string
	_, err = pgx.ForEachRow(rows, []any{&version, &sum}, func() error {
		out[version] = sum
		return nil
	})
	return out, err
}

func applyMigration(ctx context.Context, conn *pgx.Conn, m migration) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		// The simple protocol accepts a script of many statements.
		if _, err := conn.PgConn().Exec(ctx, m.script).ReadAll(); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)`, m.version, m.checksum)
		return err
	})
}
