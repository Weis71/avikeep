package company

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestWhoMayDoWhat(t *testing.T) {
	// Every permission is written out for the owner, so a new one that was
	// forgotten in the matrix is noticed here.
	if got := Owner.Permissions(); !slices.Equal(got, all) {
		t.Errorf("owner has %v, want all of them", got)
	}
	// An auditor sees records and changes nothing, and opens no file.
	for _, p := range Auditor.Permissions() {
		if !strings.HasSuffix(string(p), ".view") {
			t.Errorf("an auditor must not have %s", p)
		}
	}
	if !Auditor.Can(ViewAudit) || Auditor.Can(OpenFiles) {
		t.Error("an auditor reads the audit log and opens no files")
	}
	// How the server runs and where its backups go is for owners.
	for _, p := range []Permission{ManageSettings, ManageBackups} {
		if Admin.Can(p) {
			t.Errorf("an administrator must not have %s", p)
		}
	}
	// Members and unknown roles have nothing.
	for _, r := range []Role{Member, Operator, "", "super_admin", "OWNER"} {
		if len(r.Permissions()) != 0 || r.Elevated() {
			t.Errorf("%q has rights", r)
		}
	}
	if Operator.Valid() {
		t.Error("an account could be given the role of the server's commands")
	}
	if !Owner.Elevated() || !Admin.Elevated() || !Auditor.Elevated() {
		t.Error("the three elevated roles need a second factor")
	}
}

func TestWhoManagesWhom(t *testing.T) {
	want := map[[2]Role]bool{
		{Owner, Owner}: true, {Owner, Admin}: true, {Owner, Auditor}: true, {Owner, Member}: true,
		{Admin, Member}:   true,
		{Operator, Owner}: true, {Operator, Admin}: true, {Operator, Auditor}: true, {Operator, Member}: true,
	}
	for _, actor := range []Role{Owner, Admin, Auditor, Member, Operator, ""} {
		for _, target := range []Role{Owner, Admin, Auditor, Member, Operator, "root", ""} {
			if got := actor.CanManage(target); got != want[[2]Role{actor, target}] {
				t.Errorf("%q manages %q: %v", actor, target, got)
			}
			if got := actor.CanGive(target); got != want[[2]Role{actor, target}] {
				t.Errorf("%q gives the role %q: %v", actor, target, got)
			}
		}
	}
}

func valid() Policy {
	return Policy{PublicLinks: LinksAllowed, ConfidentialCreators: Everyone, TrashDays: 30, VersionsKept: 10}
}

func TestPolicyNormalize(t *testing.T) {
	n := func(v int) *int { return &v }
	b := func(v int64) *int64 { return &v }
	p := valid()
	p.IPAllowlist = []string{" 10.1.2.3/8 ", "192.0.2.7", "2001:db8::1/32", "::ffff:198.51.100.4", "10.0.0.0/8"}
	p.SessionIdleMinutes, p.LinkMaxDays = n(30), n(0)
	if err := p.Normalize(); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(p.IPAllowlist, " "); got != "10.0.0.0/8 192.0.2.7/32 198.51.100.4/32 2001:db8::/32" {
		t.Errorf("networks: %s", got)
	}
	if p.LinkMaxDays != nil || *p.SessionIdleMinutes != 30 {
		t.Error("0 days means no limit")
	}
	for field, change := range map[string]func(*Policy){
		"session_idle_minutes":     func(p *Policy) { p.SessionIdleMinutes = n(4) },
		"link_max_days":            func(p *Policy) { p.LinkMaxDays = n(-1) },
		"audit_keep_days":          func(p *Policy) { p.AuditKeepDays = n(30) },
		"public_links":             func(p *Policy) { p.PublicLinks = "sometimes" },
		"confidential_creators":    func(p *Policy) { p.ConfidentialCreators = "" },
		"trash_days":               func(p *Policy) { p.TrashDays = 0 },
		"versions_kept":            func(p *Policy) { p.VersionsKept = 101 },
		"default_quota_bytes":      func(p *Policy) { p.DefaultQuotaBytes = b(-1) },
		"confidential_quota_bytes": func(p *Policy) { p.ConfidentialQuotaBytes = b(-1) },
		"ip_allowlist":             func(p *Policy) { p.IPAllowlist = []string{"10.0.0.0/33"} },
	} {
		p := valid()
		change(&p)
		var pe *Error
		if err := p.Normalize(); !errors.As(err, &pe) || pe.Field != field {
			t.Errorf("%s: %v", field, err)
		}
	}
	for _, list := range [][]string{{"not-an-ip"}, {""}, slices.Repeat([]string{"10.0.0.1"}, MaxNetworks+1)} {
		p := valid()
		p.IPAllowlist = list
		if p.Normalize() == nil {
			t.Errorf("accepted %d networks starting with %q", len(list), list[0])
		}
	}
}

func TestAllowsIP(t *testing.T) {
	open := valid()
	if !open.AllowsIP("203.0.113.9") {
		t.Error("without a list every address is fine")
	}
	p := valid()
	p.IPAllowlist = []string{"10.0.0.0/8", "2001:db8::/32", "192.0.2.7/32"}
	for ip, want := range map[string]bool{
		"10.200.3.4": true, "11.0.0.1": false, "192.0.2.7": true, "192.0.2.8": false,
		"2001:db8:1::5": true, "2001:db9::1": false,
		"::ffff:10.9.9.9": true, // the IPv4-mapped form of an allowed address
		"garbage":         false, "": false,
		"10.0.0.1, 192.0.2.7": false, // a header list is not an address
	} {
		if got := p.AllowsIP(ip); got != want {
			t.Errorf("%q: %v, want %v", ip, got, want)
		}
	}
}

func TestCleanName(t *testing.T) {
	if n, err := CleanName("  Acme   Corp  ", 80); err != nil || n != "Acme Corp" {
		t.Errorf("%q, %v", n, err)
	}
	if _, err := CleanName(strings.Repeat("é", 80), 80); err != nil {
		t.Errorf("80 characters of two bytes each: %v", err)
	}
	for _, bad := range []string{"", "   ", strings.Repeat("a", 81), "Acme\x00Corp", "<b>Acme"} {
		if _, err := CleanName(bad, 80); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
}
