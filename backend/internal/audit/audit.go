// Package audit makes the server's audit log hard to falsify.
//
// Every entry contains the hash of the entry before it and is signed with an
// Ed25519 key that exists only in the running server (derived from
// SERVER_KEYS). A signed head names the first and the last entry. Somebody
// who can write to the database, but does not have the server's keys, cannot
// change, insert, reorder or remove an entry without Verify noticing.
//
// What it cannot do: stop somebody who holds the server's keys from writing a
// new, consistent log, or notice that the whole database was put back to an
// earlier state. Exports kept elsewhere show both. The public key is part of
// every export, so an export can be checked without this server
// (docs/audit-log.md).
package audit

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"time"
)

const (
	entryLabel = "avikeep-audit-v1"
	headLabel  = "avikeep-audit-head-v1"
)

// Results of an action.
const (
	Success = "success"
	Failure = "failure"
	Denied  = "denied"
)

// Entry is one line of the audit log. Ids are strings so that an entry reads
// the same wherever it is checked.
type Entry struct {
	Seq         int64     `json:"seq"`
	At          time.Time `json:"at"`
	ActorID     string    `json:"actor_id"`
	ActorEmail  string    `json:"actor_email"`
	ActorRole   string    `json:"actor_role"`
	Action      string    `json:"action"`
	Result      string    `json:"result"`
	TargetType  string    `json:"target_type"`
	TargetID    string    `json:"target_id"`
	TargetLabel string    `json:"target_label"`
	SpaceID     string    `json:"space_id"`
	VisitID     string    `json:"visit_id"`
	IP          string    `json:"ip"`
	Location    string    `json:"location"`
	UserAgent   string    `json:"user_agent"`
	Details     string    `json:"details"` // a JSON object
	PrevHash    string    `json:"prev_hash"`
	Hash        string    `json:"hash"`
	KeyID       string    `json:"key_id"`
	Signature   []byte    `json:"signature"`
}

// Head names both ends of the log. FirstSeq moves forward when old entries
// are removed after their retention time; FirstPrev is the hash of the last
// one removed.
type Head struct {
	FirstSeq  int64  `json:"first_seq"`
	FirstPrev string `json:"first_prev"`
	LastSeq   int64  `json:"last_seq"`
	LastHash  string `json:"last_hash"`
	KeyID     string `json:"key_id"`
	Signature []byte `json:"signature"`
}

// Time cuts a time to what the database keeps, so a stored entry hashes to
// the same value as the one that was signed.
func Time(t time.Time) time.Time { return t.UTC().Truncate(time.Microsecond) }

// canonical is the exact text that is hashed: a JSON array of strings in a
// fixed order.
func (e *Entry) canonical() []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode([]string{ // a []string always encodes
		entryLabel, strconv.FormatInt(e.Seq, 10), Time(e.At).Format(time.RFC3339Nano),
		e.ActorID, e.ActorEmail, e.ActorRole, e.Action, e.Result, e.TargetType, e.TargetID, e.TargetLabel,
		e.SpaceID, e.VisitID, e.IP, e.Location, e.UserAgent, e.Details, e.PrevHash, e.KeyID,
	})
	return bytes.TrimRight(buf.Bytes(), "\n")
}

func (e *Entry) computeHash() string {
	sum := sha256.Sum256(e.canonical())
	return hex.EncodeToString(sum[:])
}

func signedHash(hash string) []byte { return []byte(entryLabel + "\n" + hash) }

func (h *Head) signed() []byte {
	b, _ := json.Marshal([]string{
		headLabel, strconv.FormatInt(h.FirstSeq, 10), h.FirstPrev, strconv.FormatInt(h.LastSeq, 10), h.LastHash, h.KeyID,
	})
	return b
}

// Append completes an entry as the next one after head and returns the head
// after it.
func Append(head Head, e *Entry, keyID string, key ed25519.PrivateKey) Head {
	e.Seq = head.LastSeq + 1
	e.At = Time(e.At)
	e.PrevHash = head.LastHash
	e.KeyID = keyID
	e.Hash = e.computeHash()
	e.Signature = ed25519.Sign(key, signedHash(e.Hash))
	head.LastSeq, head.LastHash = e.Seq, e.Hash
	SignHead(&head, keyID, key)
	return head
}

// SignHead signs a head after its ends moved.
func SignHead(h *Head, keyID string, key ed25519.PrivateKey) {
	h.KeyID = keyID
	h.Signature = ed25519.Sign(key, h.signed())
}

// Reasons why a log does not verify.
const (
	BadHash      = "entry_changed"  // an entry is not what was written
	BadLink      = "chain_broken"   // an entry does not follow the one before it
	Missing      = "entry_missing"  // a number is missing in between or at an end
	BadSignature = "bad_signature"  // written by somebody without the server's key
	UnknownKey   = "unknown_key"    // signed with a key this server does not know
	BadHead      = "head_changed"   // the head is not what was written
	EmptyHead    = "head_unsigned"  // entries, but a head nobody signed
	Beyond       = "entries_beyond" // entries after the head
)

// Report is the outcome of a verification.
type Report struct {
	OK       bool   `json:"ok"`
	Checked  int64  `json:"checked"`
	FirstSeq int64  `json:"first_seq"`
	LastSeq  int64  `json:"last_seq"`
	LastHash string `json:"last_hash"`
	Reason   string `json:"reason,omitempty"`
	At       int64  `json:"at,omitempty"` // the entry where it went wrong
}

// Verifier checks a log entry by entry, so a long one needs little memory.
type Verifier struct {
	keys map[string]ed25519.PublicKey
	head Head
	next int64
	prev string
	rep  Report
}

// ErrStop is returned by Add when the log is already known to be bad.
var ErrStop = errors.New("audit: verification failed")

// NewVerifier starts with the head and the public keys that may have signed.
func NewVerifier(head Head, keys map[string]ed25519.PublicKey) *Verifier {
	v := &Verifier{keys: keys, head: head, next: head.FirstSeq, prev: head.FirstPrev}
	v.rep = Report{FirstSeq: head.FirstSeq, LastSeq: head.LastSeq, LastHash: head.LastHash}
	if len(head.Signature) == 0 {
		if head.LastSeq != 0 || head.FirstSeq != 1 {
			v.fail(EmptyHead, 0)
		}
		return v
	}
	if key, ok := keys[head.KeyID]; !ok {
		v.fail(UnknownKey, 0)
	} else if !ed25519.Verify(key, head.signed(), head.Signature) {
		v.fail(BadHead, 0)
	}
	return v
}

func (v *Verifier) fail(reason string, at int64) error {
	if v.rep.Reason == "" {
		v.rep.Reason, v.rep.At = reason, at
	}
	return ErrStop
}

// Add checks the next entry.
func (v *Verifier) Add(e *Entry) error {
	if v.rep.Reason != "" {
		return ErrStop
	}
	switch {
	case e.Seq > v.head.LastSeq:
		return v.fail(Beyond, e.Seq)
	case e.Seq != v.next:
		return v.fail(Missing, v.next)
	case e.PrevHash != v.prev:
		return v.fail(BadLink, e.Seq)
	case e.computeHash() != e.Hash:
		return v.fail(BadHash, e.Seq)
	}
	key, ok := v.keys[e.KeyID]
	if !ok {
		return v.fail(UnknownKey, e.Seq)
	}
	if !ed25519.Verify(key, signedHash(e.Hash), e.Signature) {
		return v.fail(BadSignature, e.Seq)
	}
	v.next, v.prev = e.Seq+1, e.Hash
	v.rep.Checked++
	return nil
}

// Finish compares the end of the log with its head.
func (v *Verifier) Finish() Report {
	if v.rep.Reason == "" && (v.next != v.head.LastSeq+1 || v.prev != v.head.LastHash) {
		_ = v.fail(Missing, v.next)
	}
	v.rep.OK = v.rep.Reason == ""
	return v.rep
}
