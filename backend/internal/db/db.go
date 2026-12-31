// Package db is every query AVIkeep makes.
//
// Secrets are sealed under the server's keys here, on their way into the
// database, and opened here on their way out: no other package sees a sealed
// value. An action that has to appear in the audit log is recorded in the
// same transaction that does it, so there is never one without the other.
package db

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"avikeep/internal/keyring"
)

// DB is a connection pool together with the keys that seal what goes in.
type DB struct {
	Pool *pgxpool.Pool
	Ring *keyring.Ring
}

// AppName is how the server's connections are called in the database. The
// commands (avikeep backup, …) call theirs something else.
const AppName = "avikeep"

// Connect opens the pool. A database that is still starting (both containers
// start together) is given a minute.
func Connect(ctx context.Context, dsn string, ring *keyring.Ring) (*DB, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("the database address cannot be read: %w", err)
	}
	if cfg.MaxConns < 20 {
		cfg.MaxConns = 20
	}
	if cfg.ConnConfig.RuntimeParams["application_name"] == "" {
		cfg.ConnConfig.RuntimeParams["application_name"] = AppName
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	for try := 0; ; try++ {
		pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		err = pool.Ping(pingCtx)
		cancel()
		if err == nil {
			return &DB{Pool: pool, Ring: ring}, nil
		}
		if try == 30 || ctx.Err() != nil {
			pool.Close()
			return nil, fmt.Errorf("no connection to the database: %w", err)
		}
		log.Printf("[db] not ready yet: %v", err)
		time.Sleep(2 * time.Second)
	}
}

// Close closes the pool.
func (d *DB) Close() { d.Pool.Close() }

// tx runs f in a transaction. When two transactions wait for each other,
// Postgres ends one of them; that one runs again. So f has to set what it
// returns from the start, not add to it.
func (d *DB) tx(ctx context.Context, f func(pgx.Tx) error) error {
	for try := 1; ; try++ {
		err := pgx.BeginFunc(ctx, d.Pool, f)
		if pe := (*pgconn.PgError)(nil); try == 3 || !errors.As(err, &pe) || pe.Code != "40P01" {
			return err
		}
	}
}

// querier is a pool or a transaction.
type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// ErrNotFound: there is no such row, or the caller may not know about it.
var ErrNotFound = errors.New("not found")

// ErrRevisionConflict: the content changed since the caller read it.
var ErrRevisionConflict = errors.New("changed somewhere else meanwhile")

// ErrIDTaken: a browser chose an id that exists already.
var ErrIDTaken = errors.New("the id is taken")

// many reads every row into T, column by column in the order of its fields.
func many[T any](ctx context.Context, q querier, sql string, args ...any) ([]T, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[T])
}

// column reads the only column of every row.
func column[T any](ctx context.Context, q querier, sql string, args ...any) ([]T, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[T])
}

// single reads one row like many, or answers ErrNotFound.
func single[T any](ctx context.Context, q querier, sql string, args ...any) (*T, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	v, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[T])
	if err != nil {
		return nil, notFound(err)
	}
	return &v, nil
}

// notFound turns "no rows" into ErrNotFound.
func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// one requires that a statement changed exactly one row.
func one(tag pgconn.CommandTag, err error) error {
	if err == nil && tag.RowsAffected() != 1 {
		return ErrNotFound
	}
	return err
}

// violates reports whether err is a violation of the named constraint or
// index; an empty name means any unique one.
func violates(err error, constraint string) bool {
	var pg *pgconn.PgError
	if !errors.As(err, &pg) {
		return false
	}
	if constraint == "" {
		return pg.Code == "23505"
	}
	return pg.ConstraintName == constraint
}

// raised reports whether one of the database's own rules (001_init.sql,
// errcode AK…) refused a statement.
func raised(err error, code string) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == code
}
