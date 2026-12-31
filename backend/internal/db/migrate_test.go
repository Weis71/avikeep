package db_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5/pgxpool"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/migrations"
)

func empty(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), dbtest.Empty(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func files(kv ...string) fstest.MapFS {
	out := fstest.MapFS{}
	for i := 0; i < len(kv); i += 2 {
		out[kv[i]] = &fstest.MapFile{Data: []byte(kv[i+1])}
	}
	return out
}

func TestMigrateBuildsTheDatabaseOnce(t *testing.T) {
	ctx, pool := context.Background(), empty(t)
	if missing, err := db.Migrate(ctx, pool, migrations.FS, db.MigrateCheck); !errors.Is(err, db.ErrPendingMigrations) || len(missing) == 0 {
		t.Fatalf("check mode on an empty database: %v, %v", missing, err)
	}
	var tables int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM pg_tables WHERE schemaname = 'public'`).Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("check mode made %d tables, %v", tables, err)
	}
	// Servers that start together: each finds a finished database.
	var wg sync.WaitGroup
	applied := make([]int, 4)
	for i := range applied {
		wg.Go(func() {
			done, err := db.Migrate(ctx, pool, migrations.FS, db.MigrateAuto)
			if err != nil {
				t.Error(err)
			}
			applied[i] = len(done)
		})
	}
	wg.Wait()
	total := 0
	for _, n := range applied {
		total += n
	}
	var recorded int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM schema_migrations`).Scan(&recorded); err != nil {
		t.Fatal(err)
	}
	if total != recorded || recorded == 0 {
		t.Fatalf("applied %v, recorded %d", applied, recorded)
	}
	if done, err := db.Migrate(ctx, pool, migrations.FS, db.MigrateCheck); err != nil || len(done) != 0 {
		t.Fatalf("a finished database: %v, %v", done, err)
	}
}

func TestMigrateKeepsNothingOfAFailedFile(t *testing.T) {
	ctx, pool := context.Background(), empty(t)
	good := "CREATE TABLE a (x int); INSERT INTO a VALUES (1);"
	done, err := db.Migrate(ctx, pool, files("001_a.sql", good, "002_b.sql", "CREATE TABLE b (x int); SELECT nonsense;"), db.MigrateAuto)
	if err == nil || len(done) != 1 || !strings.Contains(err.Error(), "002_b") {
		t.Fatalf("got %v, %v", done, err)
	}
	var b bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('b') IS NOT NULL`).Scan(&b); err != nil || b {
		t.Fatalf("half of the failed file stayed: %v, %v", b, err)
	}
	// Corrected, it goes on where it stopped; line endings do not matter.
	done, err = db.Migrate(ctx, pool, files("001_a.sql", strings.ReplaceAll(good, "; ", ";\r\n "), "002_b.sql", "CREATE TABLE b (x int);"), db.MigrateAuto)
	if !errors.Is(err, db.ErrForeignDatabase) {
		t.Fatalf("an applied file with another content was accepted: %v, %v", done, err)
	}
	done, err = db.Migrate(ctx, pool, files("001_a.sql", good, "002_b.sql", "CREATE TABLE b (x int);"), db.MigrateAuto)
	if err != nil || len(done) != 1 {
		t.Fatalf("got %v, %v", done, err)
	}
}

func TestMigrateRefusesDatabasesItDoesNotKnow(t *testing.T) {
	ctx := context.Background()
	for name, script := range map[string]string{
		"something else":                  "CREATE TABLE customers (id int)",
		"a test version from before 1.0":  "CREATE TABLE schema_migrations (version text PRIMARY KEY, applied_at timestamptz); INSERT INTO schema_migrations VALUES ('001_init', now())",
		"a newer version":                 "CREATE TABLE schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO schema_migrations VALUES ('999_later', 'x')",
		"the same name, another content ": "CREATE TABLE schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO schema_migrations VALUES ('001_init', 'x')",
	} {
		t.Run(name, func(t *testing.T) {
			pool := empty(t)
			if _, err := pool.Exec(ctx, script); err != nil {
				t.Fatal(err)
			}
			if done, err := db.Migrate(ctx, pool, migrations.FS, db.MigrateAuto); !errors.Is(err, db.ErrForeignDatabase) || len(done) != 0 {
				t.Fatalf("got %v, %v", done, err)
			}
			var users bool
			if err := pool.QueryRow(ctx, `SELECT to_regclass('users') IS NOT NULL`).Scan(&users); err != nil || users {
				t.Fatalf("it was changed: %v, %v", users, err)
			}
		})
	}
}

func TestMigrateRefusesDisorderlyFiles(t *testing.T) {
	ctx, pool := context.Background(), empty(t)
	for _, f := range []fstest.MapFS{files("init.sql", "SELECT 1"), files("001_a.sql", "SELECT 1", "001_b.sql", "SELECT 1")} {
		if _, err := db.Migrate(ctx, pool, f, db.MigrateAuto); err == nil {
			t.Error("accepted")
		}
	}
	if m, err := db.ParseMigrateMode(" Check "); err != nil || m != db.MigrateCheck {
		t.Error(m, err)
	}
	if _, err := db.ParseMigrateMode("yes"); err == nil {
		t.Error("DB_MIGRATE=yes was accepted")
	}
}
