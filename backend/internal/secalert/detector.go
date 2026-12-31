// Package secalert turns what the server records anyway, the audit log and the
// failed sign-ins, into alerts for administrators.
package secalert

import (
	"context"
	"log"
	"sort"
	"time"

	"avikeep/internal/db"
	"avikeep/internal/security"
)

// Categories. The browser writes the sentence for each, in the reader's
// language, from the numbers that come with it.
const (
	SignInLocked    = "signin_locked"        // an address failed so often that it has to wait
	AccountGuessing = "account_guessing"     // accounts that somebody tries passwords for
	FailedSignIns   = "failed_signins"       // many failures from one address, over many accounts
	TooManyRequests = "too_many_requests"    // an address keeps running into limits
	DeniedRequests  = "denied_requests"      // somebody keeps asking for what is not theirs
	PasskeyCopied   = "passkey_copied"       // a passkey that seems to exist twice
	ConfirmGuessing = "confirm_guessing"     // wrong passwords inside a session
	VaultGuessing   = "vault_guessing"       // wrong Vault PINs
	VaultChanged    = "vault_changed"        // a Vault does not match what its owner signed
	StorageDamaged  = "storage_damaged"      // stored content that cannot be read
	DiskSpace       = "disk_space"           // the disk is nearly full
	BackupFailed    = "backup_failed"        // no fresh backup
	BackupDamaged   = "backup_damaged"       // the backups had lost files, which were copied again
	ComponentDown   = "component_down"       // database, storage or office server does not answer
	AuditBroken     = "audit_log_not_intact" // the audit log does not add up
)

// Raise records an alert and tells whoever has to know.
type Raise func(ctx context.Context, ev db.AlertEvent)

// rule finds addresses that did something often within the last 15 minutes.
type rule struct {
	action, category       string
	medium, high, critical int
}

var rules = []rule{
	{"signin.failed", FailedSignIns, 20, 50, 200},
	{"request.limited", TooManyRequests, 10, 50, 200},
	{"access.denied", DeniedRequests, 10, 30, 100},
}

const window = 15 * time.Minute

func (r rule) severity(n int) string {
	switch {
	case n >= r.critical:
		return "critical"
	case n >= r.high:
		return "high"
	}
	return "medium"
}

// Run looks once. What cannot be read is logged and looked at next time.
func Run(ctx context.Context, d *db.DB, guard *security.LoginGuard, raise Raise) {
	streaks, err := guard.Snapshot(ctx)
	if err != nil {
		log.Printf("[alerts] could not read the failed sign-ins: %v", err)
	}
	var accounts []string
	worst := 0
	for _, s := range streaks {
		if !s.Locked {
			continue // somebody who mistypes a few times is no alert
		}
		if s.Kind == "ip" {
			raise(ctx, db.AlertEvent{Severity: "high", Category: SignInLocked, IP: s.Key, Metadata: map[string]any{"failures": s.Failures}})
			continue
		}
		accounts = append(accounts, s.Key)
		worst = max(worst, s.Failures)
	}
	if len(accounts) > 0 {
		sort.Strings(accounts)
		raise(ctx, db.AlertEvent{Severity: "high", Category: AccountGuessing,
			Metadata: map[string]any{"accounts": accounts[:min(len(accounts), 10)], "number": len(accounts), "failures": worst}})
	}

	for _, r := range rules {
		busy, err := d.BusyAddresses(ctx, r.action, r.category, window, r.medium)
		if err != nil {
			log.Printf("[alerts] could not look for %s: %v", r.category, err)
			continue
		}
		for ip, n := range busy {
			raise(ctx, db.AlertEvent{Severity: r.severity(n), Category: r.category, IP: ip,
				Metadata: map[string]any{"number": n, "minutes": int(window.Minutes())}})
		}
	}
}
