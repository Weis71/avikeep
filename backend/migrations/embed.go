// Package migrations holds the database's structure. The files are part of
// the program: it applies what a database is missing when it starts (see
// internal/db/migrate.go). A change of the structure is a new file with the
// next number; one that was released is never edited.
package migrations

import "embed"

// FS holds every NNN_name.sql file in this directory.
//
//go:embed *.sql
var FS embed.FS
