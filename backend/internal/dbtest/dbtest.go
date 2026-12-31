// Package dbtest gives every test an AVIkeep database of its own, in the
// PostgreSQL server that AVIKEEP_TEST_PG_DSN names, and people to work with.
package dbtest

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"avikeep/internal/blob"
	"avikeep/internal/company"
	"avikeep/internal/db"
	"avikeep/internal/keyring"
	"avikeep/internal/storage"
	"avikeep/migrations"
)

// server returns the address of the test server. Without one the test is
// skipped, except where CI is set: there a missing database is a failure.
func server(t testing.TB) string {
	t.Helper()
	dsn := os.Getenv("AVIKEEP_TEST_PG_DSN")
	if dsn == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("AVIKEEP_TEST_PG_DSN is not set")
		}
		t.Skip("AVIKEEP_TEST_PG_DSN is not set")
	}
	return dsn
}

func in(t testing.TB, dsn, database string) string {
	t.Helper()
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + database
	return u.String()
}

func admin(t testing.TB, dsn string, f func(context.Context, *pgx.Conn)) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("test database: %v", err)
	}
	defer conn.Close(ctx)
	f(ctx, conn)
}

func create(t testing.TB, dsn, from string) string {
	t.Helper()
	name := "t_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	admin(t, dsn, func(ctx context.Context, conn *pgx.Conn) {
		if _, err := conn.Exec(ctx, "CREATE DATABASE "+name+" TEMPLATE "+from); err != nil {
			t.Fatal(err)
		}
	})
	t.Cleanup(func() {
		admin(t, dsn, func(ctx context.Context, conn *pgx.Conn) {
			if _, err := conn.Exec(ctx, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)"); err != nil {
				t.Errorf("dropping the test database: %v", err)
			}
		})
	})
	return in(t, dsn, name)
}

// Empty makes a database without anything in it and returns its address.
func Empty(t testing.TB) string { return create(t, server(t), "template0") }

var templateOnce sync.Mutex

// linkOrders are the orders in which the links between the tables can have been
// made. When a row is deleted, PostgreSQL follows them one after another in
// that order, and a server that was restored has another one than a new server:
// what we delete must not depend on it. The tests run as on a restored server
// (the browser tests use new ones), or with AVIKEEP_TEST_LINKS in one of the
// other orders.
var linkOrders = map[string]string{
	"created":  "",
	"restored": `conname COLLATE "C", conrelid::regclass::text COLLATE "C"`, // pg_dump's
	"reversed": `oid DESC`,
}

func remakeLinks(ctx context.Context, pool *pgxpool.Pool, order string) error {
	_, err := pool.Exec(ctx, `DO $do$
		DECLARE c record;
		BEGIN
			FOR c IN SELECT conrelid::regclass AS tbl, conname, pg_get_constraintdef(oid) AS def
			           FROM pg_constraint WHERE contype = 'f' ORDER BY `+order+`
			LOOP
				EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
				EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', c.tbl, c.conname, c.def);
			END LOOP;
		END $do$`)
	return err
}

// template prepares one database with the current structure, from which every
// test gets a copy: that is much faster than running the script each time.
func template(t testing.TB, dsn string) string {
	t.Helper()
	templateOnce.Lock()
	defer templateOnce.Unlock()
	links := os.Getenv("AVIKEEP_TEST_LINKS")
	if links == "" {
		links = "restored"
	}
	order, known := linkOrders[links]
	if !known {
		t.Fatalf("AVIKEEP_TEST_LINKS=%s: not one of the orders in dbtest.go", links)
	}
	h := sha256.New()
	h.Write([]byte(order))
	names, err := fs.Glob(migrations.FS, "*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		b, err := fs.ReadFile(migrations.FS, name)
		if err != nil {
			t.Fatal(err)
		}
		h.Write(b)
	}
	name := "template_" + hex.EncodeToString(h.Sum(nil))[:16]
	admin(t, dsn, func(ctx context.Context, conn *pgx.Conn) {
		// Test programs of several packages run side by side.
		if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended($1, 0))`, name); err != nil {
			t.Fatal(err)
		}
		var ready bool
		if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&ready); err != nil {
			t.Fatal(err)
		}
		if ready {
			return
		}
		building := "building_" + strings.ReplaceAll(uuid.NewString(), "-", "")
		if _, err := conn.Exec(ctx, "CREATE DATABASE "+building+" TEMPLATE template0"); err != nil {
			t.Fatal(err)
		}
		pool, err := pgxpool.New(ctx, in(t, dsn, building))
		if err != nil {
			t.Fatal(err)
		}
		_, err = db.Migrate(ctx, pool, migrations.FS, db.MigrateAuto)
		if err == nil && order != "" {
			err = remakeLinks(ctx, pool, order)
		}
		pool.Close()
		if err != nil {
			t.Fatal(err)
		}
		if _, err := conn.Exec(ctx, "ALTER DATABASE "+building+" RENAME TO "+name); err != nil {
			t.Fatal(err)
		}
	})
	return name
}

// Ring returns a new set of server keys.
func Ring(t testing.TB) *keyring.Ring {
	t.Helper()
	ring, err := keyring.Parse(keyring.Generate("test"))
	if err != nil {
		t.Fatal(err)
	}
	return ring
}

// New returns an empty AVIkeep database that is dropped after the test.
func New(t testing.TB) *db.DB { return Open(t, create(t, server(t), template(t, server(t))), Ring(t)) }

// Open connects to a database made here, with these server keys.
func Open(t testing.TB, dsn string, ring *keyring.Ring) *db.DB {
	t.Helper()
	d, err := db.Connect(context.Background(), dsn, ring)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	if err := d.AdoptServerKeys(context.Background()); err != nil {
		t.Fatal(err)
	}
	return d
}

// ── People ──────────────────────────────────────────────────────────────────

// Hex returns n random bytes in hex.
func Hex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Password returns what the server stores for some password. The hash is not
// a real one: only tests that sign in need that.
func Password() db.Password {
	return db.Password{Hash: "hash-" + Hex(16), Salt: Hex(32), Iterations: 600000}
}

// Key returns a sealed account key.
func Key() db.SealedKey { return db.SealedKey{Wrapped: "k2." + Hex(60), Check: Hex(32)} }

// Owner sets the server up and returns its first account, signed in.
func Owner(t testing.TB, d *db.DB) db.Actor {
	t.Helper()
	key := Key()
	u, err := d.CreateFirstOwner(context.Background(), db.Actor{IP: "192.0.2.1"}, db.FirstOwner{
		CompanyName: "Example Ltd", Email: "owner@example.com", FullName: "Olive Owner", Password: Password(), Key: &key})
	if err != nil {
		t.Fatal(err)
	}
	return SignIn(t, d, u)
}

// Person makes an account in the name of an administrator and returns the
// person, signed in, with a password of their own.
func Person(t testing.TB, d *db.DB, by db.Actor, role company.Role, name string) db.Actor {
	t.Helper()
	ctx := context.Background()
	u, err := d.CreatePerson(ctx, by, db.NewPerson{Email: name + "@example.com", FullName: strings.ToUpper(name[:1]) + name[1:] + " Example", Role: role,
		Password: Password(), PasswordTTL: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	in, err := d.GetSignInByID(ctx, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := d.SetOwnPassword(ctx, db.Actor{ID: u.ID, Email: u.Email, Role: string(role)}, in.Password.Hash, Password(), Key(), false); err != nil {
		t.Fatal(err)
	}
	return SignIn(t, d, u)
}

// SignIn opens a session for a person.
func SignIn(t testing.TB, d *db.DB, u *db.User) db.Actor {
	t.Helper()
	who := db.Actor{ID: u.ID, Email: u.Email, Role: string(u.Role), IP: "192.0.2.7", UserAgent: "test"}
	token := sha256.Sum256([]byte(uuid.NewString()))
	id, err := d.StartSession(context.Background(), who, token[:], db.Proven{How: "password"})
	if err != nil {
		t.Fatal(err)
	}
	who.SessionID = id
	return who
}

// ── Files ───────────────────────────────────────────────────────────────────

// Blobs returns a content store on disk for this test.
func Blobs(t testing.TB, d *db.DB) *blob.Store {
	t.Helper()
	disk, err := storage.OpenDisk(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return blob.NewStore(disk, d.Ring)
}

// Upload puts a file into a space, the way a browser does.
func Upload(t testing.TB, d *db.DB, s *blob.Store, who db.Actor, space uuid.UUID, parent *uuid.UUID, name, content string) *db.Item {
	t.Helper()
	it, err := TryUpload(d, s, who, db.NewUpload{Space: space, Parent: parent, Name: name, Mime: "text/plain", Conflict: db.Ask}, content)
	if err != nil {
		t.Fatalf("uploading %s: %v", name, err)
	}
	return it
}

// TryUpload is Upload for tests that expect it to fail.
func TryUpload(d *db.DB, s *blob.Store, who db.Actor, n db.NewUpload, content string) (*db.Item, error) {
	ctx := context.Background()
	b := s.New(int64(len(content)))
	id, err := d.StartUpload(ctx, who, n, b)
	if err != nil {
		return nil, err
	}
	for c := 0; c < blob.Chunks(b.Size); c++ {
		if err := s.PutChunk(ctx, b, c, bytes.NewReader([]byte(content)[c*blob.ChunkSize:][:blob.ChunkBytes(b.Size, c)])); err != nil {
			return nil, fmt.Errorf("chunk %d: %w", c, err)
		}
		if err := d.ChunkStored(ctx, id, c); err != nil {
			return nil, err
		}
	}
	return d.FinishUpload(ctx, who, id, "")
}
