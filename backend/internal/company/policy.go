package company

import (
	"errors"
	"fmt"
	"net/netip"
	"sort"
	"strings"
)

// What public links may be made.
const (
	LinksAllowed  = "allowed"
	LinksApproval = "approval"
	LinksDisabled = "disabled"
)

// Who may create a confidential space.
const (
	Everyone       = "everyone"
	Administrators = "administrators"
)

const (
	MinIdleMinutes = 5
	MaxIdleMinutes = 1440
	MaxLinkDays    = 3650
	MaxNetworks    = 50
	MinTrashDays   = 1
	MaxTrashDays   = 3650
	MaxVersions    = 100
	MinAuditDays   = 90
	MaxAuditDays   = 36500
)

// Policy is the set of rules that applies to everybody on the server.
type Policy struct {
	Require2FA             bool     `json:"require_2fa"`
	SessionIdleMinutes     *int     `json:"session_idle_minutes"`
	IPAllowlist            []string `json:"ip_allowlist"`
	PublicLinks            string   `json:"public_links"`
	LinkMaxDays            *int     `json:"link_max_days"`
	LinkPasswordRequired   bool     `json:"link_password_required"`
	ThirdPartyAI           bool     `json:"third_party_ai"`
	AdminsOpenPersonal     bool     `json:"admins_open_personal"`
	DefaultQuotaBytes      *int64   `json:"default_quota_bytes"`
	ConfidentialQuotaBytes *int64   `json:"confidential_quota_bytes"`
	ConfidentialCreators   string   `json:"confidential_creators"`
	TrashDays              int      `json:"trash_days"`
	VersionsKept           int      `json:"versions_kept"`
	AuditKeepDays          *int     `json:"audit_keep_days"`
}

// Error says which setting is wrong and why.
type Error struct {
	Field  string
	Reason string
}

func (e *Error) Error() string { return e.Field + ": " + e.Reason }

// Normalize brings a policy into its stored form or says what is wrong.
func (p *Policy) Normalize() error {
	for _, n := range []struct {
		field    string
		value    **int
		min, max int
	}{
		{"session_idle_minutes", &p.SessionIdleMinutes, MinIdleMinutes, MaxIdleMinutes},
		{"link_max_days", &p.LinkMaxDays, 1, MaxLinkDays},
		{"audit_keep_days", &p.AuditKeepDays, MinAuditDays, MaxAuditDays},
	} {
		if v := *n.value; v != nil && *v == 0 {
			*n.value = nil // 0 is how a form says "no limit"
		} else if v != nil && (*v < n.min || *v > n.max) {
			return &Error{n.field, fmt.Sprintf("must be between %d and %d", n.min, n.max)}
		}
	}
	switch {
	case p.PublicLinks != LinksAllowed && p.PublicLinks != LinksApproval && p.PublicLinks != LinksDisabled:
		return &Error{"public_links", "must be allowed, approval or disabled"}
	case p.ConfidentialCreators != Everyone && p.ConfidentialCreators != Administrators:
		return &Error{"confidential_creators", "must be everyone or administrators"}
	case p.TrashDays < MinTrashDays || p.TrashDays > MaxTrashDays:
		return &Error{"trash_days", fmt.Sprintf("must be between %d and %d", MinTrashDays, MaxTrashDays)}
	case p.VersionsKept < 0 || p.VersionsKept > MaxVersions:
		return &Error{"versions_kept", fmt.Sprintf("must be between 0 and %d", MaxVersions)}
	case p.DefaultQuotaBytes != nil && *p.DefaultQuotaBytes < 0:
		return &Error{"default_quota_bytes", "cannot be negative"}
	case p.ConfidentialQuotaBytes != nil && *p.ConfidentialQuotaBytes < 0:
		return &Error{"confidential_quota_bytes", "cannot be negative"}
	case len(p.IPAllowlist) > MaxNetworks:
		return &Error{"ip_allowlist", fmt.Sprintf("at most %d entries", MaxNetworks)}
	}
	seen := map[string]bool{}
	list := []string{}
	for _, raw := range p.IPAllowlist {
		prefix, err := ParseNetwork(raw)
		if err != nil {
			return &Error{"ip_allowlist", err.Error()}
		}
		if s := prefix.String(); !seen[s] {
			seen[s] = true
			list = append(list, s)
		}
	}
	sort.Strings(list)
	p.IPAllowlist = list
	return nil
}

// ParseNetwork reads "203.0.113.0/24" or a single address.
func ParseNetwork(raw string) (netip.Prefix, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return netip.Prefix{}, errors.New("empty entry")
	}
	if strings.Contains(s, "/") {
		prefix, err := netip.ParsePrefix(s)
		if err != nil || (prefix.Addr().Is4In6() && prefix.Bits() < 96) {
			return netip.Prefix{}, fmt.Errorf("%q is not a network (example: 203.0.113.0/24)", raw)
		}
		if prefix.Addr().Is4In6() {
			prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
		}
		return prefix.Masked(), nil
	}
	addr, err := netip.ParseAddr(s)
	if err != nil {
		return netip.Prefix{}, fmt.Errorf("%q is not an IP address (example: 203.0.113.9)", raw)
	}
	addr = addr.Unmap()
	return netip.PrefixFrom(addr, addr.BitLen()), nil
}

// AllowsIP reports whether the policy lets this address in. An address that
// cannot be read is refused as soon as there is a list.
func (p *Policy) AllowsIP(ip string) bool {
	if len(p.IPAllowlist) == 0 {
		return true
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(ip))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, raw := range p.IPAllowlist {
		if prefix, err := ParseNetwork(raw); err == nil && prefix.Contains(addr) {
			return true
		}
	}
	return false
}

// CleanName tidies a display name and refuses what cannot be one.
func CleanName(raw string, longest int) (string, error) {
	name := strings.Join(strings.Fields(raw), " ")
	if n := len([]rune(name)); n < 1 || n > longest {
		return "", fmt.Errorf("must have 1 to %d characters", longest)
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f || r == '<' || r == '>' {
			return "", errors.New("contains a character that is not allowed")
		}
	}
	return name, nil
}
