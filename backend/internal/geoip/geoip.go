// Package geoip resolves an IP address to an approximate city/country using
// an OPTIONAL local MaxMind GeoLite2 database file. This package makes NO
// network calls, ever — it is a pure local file read (memory-mapped by the
// underlying maxminddb library). If no database file is present at the
// configured path, Lookup always returns ok=false and the rest of the
// platform (audit log, access history, sessions) simply shows "Unknown" for
// location while continuing to log everything else (IP, timestamp, device,
// browser, etc.) normally.
//
// To enable real location data: obtain a free MaxMind GeoLite2-City.mmdb
// file (requires a free MaxMind account, no cost) and place it at the path
// given by the GEOIP_DB_PATH environment variable — an offline, one-time,
// user-controlled setup step, never a runtime dependency of this package.
package geoip

import (
	"log"
	"net"
	"os"
	"sync"

	"github.com/oschwald/geoip2-golang"
)

// Resolver wraps an optional local MaxMind reader. The zero value is safe to
// use (Loaded() reports false, Lookup always misses) so callers never need a
// nil check.
type Resolver struct {
	mu     sync.RWMutex
	db     *geoip2.Reader
	loaded bool
}

// Open attempts to load a GeoLite2 .mmdb file at path. A missing file is not
// an error — it just means location resolution stays disabled — but a file
// that exists and fails to parse is logged loudly since that's likely a
// misconfiguration (wrong file, corrupt download) worth the operator knowing
// about.
func Open(path string) *Resolver {
	r := &Resolver{}
	if path == "" {
		return r
	}
	db, err := geoip2.Open(path)
	if err != nil {
		// os.IsNotExist would be more precise, but geoip2.Open wraps the
		// underlying error inconsistently across platforms; a plain "file not
		// found" is expected and silent, anything else gets a log line.
		if !isNotExist(err) {
			log.Printf("[geoip] failed to open GeoIP database at %q: %v", path, err)
		}
		return r
	}
	r.db = db
	r.loaded = true
	log.Printf("[geoip] loaded local GeoIP database from %q — location resolution enabled", path)
	return r
}

// Loaded reports whether a usable local database is open.
func (r *Resolver) Loaded() bool {
	if r == nil {
		return false
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.loaded
}

// Close releases the underlying memory-mapped file, if any.
func (r *Resolver) Close() {
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.db != nil {
		_ = r.db.Close()
	}
}

// Lookup resolves ip to a human-readable "City, Country" string. Private,
// loopback, link-local, and otherwise unspecified addresses always resolve
// to "Local" without ever touching the database — that covers virtually all
// traffic in a typical Docker-networked deployment and correctly reflects
// that there's nothing meaningful to geolocate about an internal address.
func (r *Resolver) Lookup(ipStr string) (location string, ok bool) {
	ip := net.ParseIP(ipStr)
	if ip == nil {
		return "", false
	}
	if ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return "Local", true
	}
	if !r.Loaded() {
		return "", false
	}

	r.mu.RLock()
	db := r.db
	r.mu.RUnlock()

	record, err := db.City(ip)
	if err != nil || record == nil {
		return "", false
	}
	city := record.City.Names["en"]
	country := record.Country.Names["en"]
	switch {
	case city != "" && country != "":
		return city + ", " + country, true
	case country != "":
		return country, true
	default:
		return "", false
	}
}

func isNotExist(err error) bool {
	return os.IsNotExist(err)
}
