package secalert_test

import (
	"context"
	"fmt"
	"testing"

	"avikeep/internal/db"
	"avikeep/internal/dbtest"
	"avikeep/internal/secalert"
	"avikeep/internal/security"
)

func TestDetector(t *testing.T) {
	ctx := context.Background()
	d := dbtest.New(t)
	dbtest.Owner(t, d)
	guard := security.NewLoginGuard(d)
	got := map[string]db.AlertEvent{}
	look := func() {
		clear(got)
		secalert.Run(ctx, d, guard, func(_ context.Context, ev db.AlertEvent) { got[ev.Category+" "+ev.IP] = ev })
	}

	look()
	if len(got) != 0 {
		t.Fatalf("alerts on a quiet server: %v", got)
	}
	// Somebody mistypes a few times: no alert.
	for range 5 {
		if _, _, err := guard.RecordFailure(ctx, "203.0.113.5", "mia@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	look()
	if len(got) != 0 {
		t.Fatalf("alerts for a few typing mistakes: %v", got)
	}
	// One account from many addresses, and many accounts from one address.
	for i := range 10 {
		for ip, email := range map[string]string{fmt.Sprintf("198.51.100.%d", i): "tom@example.com", "203.0.113.9": fmt.Sprintf("p%d@example.com", i)} {
			if _, _, err := guard.RecordFailure(ctx, ip, email); err != nil {
				t.Fatal(err)
			}
		}
	}
	for range 30 {
		if err := d.Record(ctx, db.Actor{IP: "192.0.2.44"}, db.Event{Action: "access.denied", Result: db.Denied}); err != nil {
			t.Fatal(err)
		}
	}
	look()
	if len(got) != 3 {
		t.Fatalf("%d alerts: %v", len(got), got)
	}
	if a := got["signin_locked 203.0.113.9"]; a.Severity != "high" || a.Metadata["failures"] != 10 {
		t.Errorf("the address: %+v", a)
	}
	if a := got["account_guessing "]; fmt.Sprint(a.Metadata["accounts"]) != "[tom@example.com]" {
		t.Errorf("the account: %+v", a)
	}
	if a := got["denied_requests 192.0.2.44"]; a.Severity != "high" || a.Metadata["number"] != 30 {
		t.Errorf("the requests: %+v", a)
	}
}
