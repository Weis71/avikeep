// Package useragent extracts a best-effort device/browser/OS summary from a
// raw HTTP User-Agent string. It is deliberately NOT a full UA-parsing
// library — no external dependency, no database of device signatures — just
// enough substring matching to make an audit log entry or a session listing
// readable to a human ("Chrome on Windows · Desktop" beats a raw 200-char UA
// string). Parsing happens at read time from the raw stored string, so
// improving the rules here benefits every historical row for free.
package useragent

import "strings"

// Parsed is the human-readable summary of a raw User-Agent string.
type Parsed struct {
	Browser string `json:"browser"`
	OS      string `json:"os"`
	Device  string `json:"device"` // "Desktop" | "Mobile" | "Tablet"
}

// Parse extracts browser/OS/device from a raw User-Agent header. Order of
// checks matters: several browsers embed other browsers' names in their UA
// string (e.g. Edge and Opera both include "Chrome"; Chrome on iOS includes
// "Safari"), so the more specific tokens are checked first.
func Parse(ua string) Parsed {
	if strings.TrimSpace(ua) == "" {
		return Parsed{Browser: "Unknown", OS: "Unknown", Device: "Unknown"}
	}
	return Parsed{
		Browser: parseBrowser(ua),
		OS:      parseOS(ua),
		Device:  parseDevice(ua),
	}
}

func parseBrowser(ua string) string {
	switch {
	case contains(ua, "edg/", "edga/", "edgios/"):
		return "Edge"
	case contains(ua, "opr/", "opera"):
		return "Opera"
	case contains(ua, "samsungbrowser/"):
		return "Samsung Internet"
	case contains(ua, "firefox/", "fxios/"):
		return "Firefox"
	case contains(ua, "crios/"):
		return "Chrome" // Chrome on iOS
	case contains(ua, "chrome/", "chromium/"):
		return "Chrome"
	case contains(ua, "safari/") && contains(ua, "version/"):
		return "Safari"
	case contains(ua, "msie ", "trident/"):
		return "Internet Explorer"
	case contains(ua, "curl/"):
		return "curl"
	case contains(ua, "postmanruntime"):
		return "Postman"
	default:
		return "Unknown"
	}
}

func parseOS(ua string) string {
	switch {
	case contains(ua, "windows nt"):
		return "Windows"
	case contains(ua, "iphone", "ipad", "ipod"):
		return "iOS"
	case contains(ua, "mac os x", "macintosh"):
		return "macOS"
	case contains(ua, "android"):
		return "Android"
	case contains(ua, "cros"):
		return "ChromeOS"
	case contains(ua, "linux"):
		return "Linux"
	default:
		return "Unknown"
	}
}

func parseDevice(ua string) string {
	switch {
	case contains(ua, "ipad", "tablet", "kindle", "playbook") ||
		(contains(ua, "android") && !contains(ua, "mobile")):
		return "Tablet"
	case contains(ua, "mobi", "iphone", "ipod", "android"):
		return "Mobile"
	case contains(ua, "curl/", "postmanruntime", "python-requests", "go-http-client"):
		return "API Client"
	default:
		return "Desktop"
	}
}

// contains reports whether s (case-insensitively) contains any of the given
// substrings.
func contains(s string, substrs ...string) bool {
	lower := strings.ToLower(s)
	for _, sub := range substrs {
		if strings.Contains(lower, sub) {
			return true
		}
	}
	return false
}
