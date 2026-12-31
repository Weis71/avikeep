package db

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"avikeep/internal/audit"
)

// What the tests in package db_test may look at.

// SealedColumn names a column that RotateServerKeys knows.
type SealedColumn struct{ Table, Column string }

// SealedColumns lists them.
func SealedColumns() (out []SealedColumn) {
	for _, c := range sealedColumns {
		out = append(out, SealedColumn{c.table, c.column})
	}
	return out
}

// Limits the tests go up to.
const (
	MaxDepth          = maxDepth
	MaxOpenUploads    = maxOpenUploads
	MaxVaultSessions  = maxVaultSessions
	NotificationsKept = notificationsKept
	BackupLockID      = backupLock
)

// VerifyAuditIn checks the audit log as a transaction sees it.
func VerifyAuditIn(ctx context.Context, d *DB, tx pgx.Tx) (audit.Report, error) {
	return d.verifyAudit(ctx, tx)
}

// RecordAt writes an entry with another time than now.
func RecordAt(ctx context.Context, d *DB, who Actor, ev Event, at time.Time) error {
	return d.tx(ctx, func(tx pgx.Tx) error { return d.recordAt(ctx, tx, who, ev, at) })
}

// VaultRootAfter works out what the browser would sign for a write.
func VaultRootAfter(ctx context.Context, d *DB, user uuid.UUID, seq int64, write func(VaultTx) error) (root string, err error) {
	tx, err := d.Pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if write != nil {
		if err := write(VaultTx{tx: tx, user: user}); err != nil {
			return "", err
		}
	}
	body, err := vaultManifest(ctx, tx, user, seq)
	return VaultManifestRoot(body), err
}
