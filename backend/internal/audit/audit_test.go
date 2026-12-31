package audit

import (
	"crypto/ed25519"
	"fmt"
	"testing"
	"time"
)

type server struct {
	id  string
	key ed25519.PrivateKey
}

func newServer(t *testing.T, id string) server {
	t.Helper()
	_, key, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	return server{id, key}
}

func (s server) public() ed25519.PublicKey { return s.key.Public().(ed25519.PublicKey) }

func write(log []Entry, head Head, s server, n int) ([]Entry, Head) {
	for range n {
		e := Entry{
			At: time.Now(), ActorID: "u1", ActorEmail: "anna@example.com", Action: "file.open", Result: Success,
			TargetType: "file", TargetID: "f1", TargetLabel: `Plan "2027" <a>` + "\u2028", Details: `{"n":1}`,
		}
		head = Append(head, &e, s.id, s.key)
		log = append(log, e)
	}
	return log, head
}

func verify(head Head, log []Entry, servers ...server) Report {
	keys := map[string]ed25519.PublicKey{}
	for _, s := range servers {
		keys[s.id] = s.public()
	}
	v := NewVerifier(head, keys)
	for i := range log {
		if v.Add(&log[i]) != nil {
			break
		}
	}
	return v.Finish()
}

func TestIntactLogs(t *testing.T) {
	s := newServer(t, "k1")
	if r := verify(Head{FirstSeq: 1}, nil, s); !r.OK {
		t.Errorf("a new log: %+v", r)
	}
	log, head := write(nil, Head{FirstSeq: 1}, s, 5)
	if r := verify(head, log, s); !r.OK || r.Checked != 5 {
		t.Errorf("five entries: %+v", r)
	}
	// After a new key, and after old entries were removed on purpose.
	s2 := newServer(t, "k2")
	log, head = write(log, head, s2, 3)
	if r := verify(head, log, s, s2); !r.OK || r.Checked != 8 {
		t.Errorf("two keys: %+v", r)
	}
	head.FirstSeq, head.FirstPrev = log[3].Seq, log[3].PrevHash
	SignHead(&head, s2.id, s2.key)
	if r := verify(head, log[3:], s, s2); !r.OK || r.Checked != 5 {
		t.Errorf("after retention: %+v", r)
	}
	// The time survives a database that keeps microseconds.
	log[3].At = log[3].At.Truncate(time.Microsecond).In(time.FixedZone("x", 3600))
	if r := verify(head, log[3:], s, s2); !r.OK {
		t.Errorf("another time zone: %+v", r)
	}
}

func TestEveryManipulationIsNoticed(t *testing.T) {
	s, other := newServer(t, "k1"), newServer(t, "k1")
	base, baseHead := write(nil, Head{FirstSeq: 1}, s, 6)
	for name, c := range map[string]struct {
		change func(log []Entry, head Head) ([]Entry, Head)
		reason string
	}{
		"a changed field": {func(l []Entry, h Head) ([]Entry, Head) {
			l[2].TargetLabel = "harmless"
			return l, h
		}, BadHash},
		"a changed field with a new hash": {func(l []Entry, h Head) ([]Entry, Head) {
			l[5].ActorEmail = "bob@example.com"
			l[5].Hash = l[5].computeHash()
			return l, h
		}, BadSignature},
		"a removed entry": {func(l []Entry, h Head) ([]Entry, Head) {
			return append(l[:2], l[3:]...), h
		}, Missing},
		"removed and renumbered": {func(l []Entry, h Head) ([]Entry, Head) {
			l = append(l[:2], l[3:]...)
			for i := 2; i < len(l); i++ {
				l[i].Seq--
			}
			return l, h
		}, BadLink},
		"the end cut off":   {func(l []Entry, h Head) ([]Entry, Head) { return l[:4], h }, Missing},
		"the start cut off": {func(l []Entry, h Head) ([]Entry, Head) { return l[2:], h }, Missing},
		"cut off, and the head changed to match": {func(l []Entry, h Head) ([]Entry, Head) {
			h.LastSeq, h.LastHash = l[3].Seq, l[3].Hash
			return l[:4], h
		}, BadHead},
		"everything removed": {func(_ []Entry, h Head) ([]Entry, Head) { return nil, h }, Missing},
		"everything removed with the head": {func(l []Entry, h Head) ([]Entry, Head) {
			return l, Head{FirstSeq: 1, LastSeq: h.LastSeq, LastHash: h.LastHash}
		}, EmptyHead},
		"an entry added by somebody without the key": {func(l []Entry, h Head) ([]Entry, Head) {
			return write(l, h, other, 1)
		}, BadHead},
		"entries after the head": {func(l []Entry, h Head) ([]Entry, Head) {
			l, _ = write(l, h, s, 1)
			return l, h
		}, Beyond},
		"two swapped": {func(l []Entry, h Head) ([]Entry, Head) {
			l[1], l[2] = l[2], l[1]
			return l, h
		}, Missing},
		"a key nobody knows": {func(l []Entry, h Head) ([]Entry, Head) {
			return write(l, h, server{"k9", other.key}, 1)
		}, UnknownKey},
	} {
		log, head := c.change(append([]Entry{}, base...), baseHead)
		if r := verify(head, log, s); r.OK || r.Reason != c.reason {
			t.Errorf("%s: %+v, want %s", name, r, c.reason)
		}
	}
	if r := verify(baseHead, base, s); !r.OK {
		t.Fatalf("the original no longer verifies: %+v", r)
	}
}

// The text that is signed must never change: old logs would stop verifying.
func TestCanonicalTextIsFixed(t *testing.T) {
	e := Entry{
		Seq: 7, At: time.Date(2027, 1, 2, 3, 4, 5, 678000, time.UTC), ActorID: "a", ActorEmail: "b", ActorRole: "c", Action: "d",
		Result: "e", TargetType: "f", TargetID: "g", TargetLabel: `<h>"&` + "é", SpaceID: "i", VisitID: "j", IP: "k", Location: "l",
		UserAgent: "m", Details: `{"n":1}`, PrevHash: "o", KeyID: "p",
	}
	want := `["avikeep-audit-v1","7","2027-01-02T03:04:05.000678Z","a","b","c","d","e","f","g","<h>\"&é","i","j","k","l","m","{\"n\":1}","o","p"]`
	if got := string(e.canonical()); got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func BenchmarkVerify(b *testing.B) {
	_, key, _ := ed25519.GenerateKey(nil)
	s := server{"k1", key}
	log, head := write(nil, Head{FirstSeq: 1}, s, 2000)
	for range b.N {
		if r := verify(head, log, s); !r.OK {
			b.Fatal(fmt.Sprint(r))
		}
	}
}
