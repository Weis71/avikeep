// Package confidential holds the signed texts that let browsers trust a
// confidential space without trusting the server: who is in it (the membership
// log) and what is in it (the content state).
//
// Both are written and signed in browsers, and browsers check them every time.
// The server keeps them and checks them as well, for one reason only: a faulty
// or malicious browser must not leave a space behind that nobody else can open.
//
// # Membership log
//
// A space begins with a statement by the person who makes it. Every change of
// who is in it is another statement: numbered, naming the digest of the one
// before it, and signed by somebody who is a manager according to the
// statements before. Taking somebody in names that person's public keys, so
// the log is complete in itself: who is in, with which role, under which keys.
// The server can withhold a statement. It cannot add a person or change a role.
//
// A space has a random 256-bit key. It changes (a new epoch) whenever somebody
// is taken out. The log carries a check value for the key of each epoch, so
// nobody can be handed another key than the one the others use, whoever sealed
// it for them.
//
// # Content state
//
// Every change of the contents is signed by an editor or a manager, always as
// a whole: a number, the head of the log, the digest of the sealed name, and
// the digest of the list of items (id, revision, digest of the sealed
// description). So nothing can be added, swapped, taken away or brought back
// from an older day without being noticed.
//
// frontend/src/utils/spaces/texts.ts writes and checks the same texts. Both
// sides are tested with testdata/vectors.json.
package confidential

import (
	"bytes"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"math/big"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

// Role is what somebody may do in a space. A higher one includes the lower.
type Role int

const (
	Viewer  Role = 1 // reads
	Editor  Role = 2 // changes the contents
	Manager Role = 3 // decides who is in the space
)

var roleNames = map[Role]string{Viewer: "viewer", Editor: "editor", Manager: "manager"}

func (r Role) String() string { return roleNames[r] }

// RoleNamed returns the role with this name, or 0.
func RoleNamed(name string) Role {
	for r, n := range roleNames {
		if n == name {
			return r
		}
	}
	return 0
}

// MostMembers is how many people a space can have.
const MostMembers = 200

// None stands where the first statement names the one before it.
const None = "-"

var (
	// ErrInvalid: the text says something that is not allowed, or its signature
	// is not right. A sound browser never sends one.
	ErrInvalid = errors.New("the statement is not valid")
	// ErrStale: the statement was written for an older state of the log.
	// Somebody else's came first.
	ErrStale = errors.New("another statement came first")
)

func invalid(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalid, fmt.Sprintf(format, args...))
}

// Digest is the lower-case hex SHA-256 of a text.
func Digest(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

func isDigest(s string) bool { return len(s) == 64 && strings.Trim(s, "0123456789abcdef") == "" }

// ── Keys and signatures ─────────────────────────────────────────────────────

// decode reads standard base64 of exactly size bytes, written in the one way
// there is to write it.
func decode(s string, size int) ([]byte, bool) {
	if len(s) != base64.StdEncoding.EncodedLen(size) {
		return nil, false // compared first: the decoder skips line breaks
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(s)
	return raw, err == nil && len(raw) == size
}

// publicKey reads a P-256 public key the way browsers export it: the base64 of
// its SPKI form.
func publicKey(s string) (*ecdsa.PublicKey, bool) {
	raw, ok := decode(s, 91)
	if !ok {
		return nil, false
	}
	key, err := x509.ParsePKIXPublicKey(raw)
	ec, is := key.(*ecdsa.PublicKey)
	if err != nil || !is || ec.Curve != elliptic.P256() {
		return nil, false
	}
	again, err := x509.MarshalPKIXPublicKey(ec)
	return ec, err == nil && bytes.Equal(again, raw)
}

// Verify reports whether signature is this key's ECDSA signature (SHA-256) of
// text, in the form browsers make: the base64 of r and s, 32 bytes each.
func Verify(key, text, signature string) bool {
	pub, ok := publicKey(key)
	raw, is := decode(signature, 64)
	if !ok || !is {
		return false
	}
	sum := sha256.Sum256([]byte(text))
	return ecdsa.Verify(pub, sum[:], new(big.Int).SetBytes(raw[:32]), new(big.Int).SetBytes(raw[32:]))
}

// SealedKey reports whether s can be a space's key sealed for one person:
// "x1." and the base64 of a one-time public key (65 bytes), a nonce (12), and
// the key with its tag (48).
func SealedKey(s string) bool {
	text, is := strings.CutPrefix(s, "x1.")
	raw, ok := decode(text, 65+12+48)
	if !is || !ok {
		return false
	}
	_, err := ecdh.P256().NewPublicKey(raw[:65])
	return err == nil
}

// Identity is what somebody publishes in their Vault, so that others can seal
// keys for them and check what they signed.
type Identity struct {
	User uuid.UUID
	KEM  string // the key that space keys are sealed to
	Sig  string // the key that checks their signatures
}

// String is the text they sign to show that both keys are theirs.
func (i Identity) String() string {
	return "avikeep-vault-identity v1\nuser " + i.User.String() + "\nkem " + i.KEM + "\nsig " + i.Sig
}

// Valid reports whether both keys are sound and the proof is right.
func (i Identity) Valid(proof string) bool {
	_, ok := publicKey(i.KEM)
	return ok && i.KEM != i.Sig && Verify(i.Sig, i.String(), proof)
}

// ── Membership log ──────────────────────────────────────────────────────────

// Change is one line of a statement.
type Change struct {
	Do     string // Add, SetRole or Remove
	Person uuid.UUID
	Role   Role   // for Add and SetRole
	KEM    string // for Add: their public keys
	Sig    string
}

const (
	Add     = "add"
	SetRole = "role"
	Remove  = "remove"
)

// Statement is one entry of the log.
type Statement struct {
	Space    uuid.UUID
	Seq      int
	Previous string // digest of the statement before, None for the first
	Epoch    int
	Check    string // check value of this epoch's key
	By       uuid.UUID
	Changes  []Change // in this order; none for a new key alone
}

const logHeader = "avikeep-space-log v1"

// String is the text that is signed.
func (s *Statement) String() string {
	lines := []string{logHeader, "space " + s.Space.String(), "seq " + strconv.Itoa(s.Seq), "previous " + s.Previous,
		"epoch " + strconv.Itoa(s.Epoch) + " " + s.Check, "by " + s.By.String()}
	for _, c := range s.Changes {
		line := c.Do + " " + c.Person.String()
		if c.Do != Remove {
			line += " " + c.Role.String()
		}
		if c.Do == Add {
			line += " " + c.KEM + " " + c.Sig
		}
		lines = append(lines, line)
	}
	return strings.Join(lines, "\n")
}

// Parse reads a statement. There is one way to write each; anything else is
// refused, so that its digest is always the same.
func Parse(text string) (*Statement, error) {
	lines := strings.Split(text, "\n")
	if len(lines) < 6 || len(lines) > 6+2*MostMembers || lines[0] != logHeader {
		return nil, invalid("not a statement")
	}
	s := &Statement{}
	field := func(line, name string) string {
		value, _ := strings.CutPrefix(line, name+" ")
		return value
	}
	s.Space, _ = uuid.Parse(field(lines[1], "space"))
	s.Seq, _ = strconv.Atoi(field(lines[2], "seq"))
	s.Previous = field(lines[3], "previous")
	epoch, check, _ := strings.Cut(field(lines[4], "epoch"), " ")
	s.Epoch, _ = strconv.Atoi(epoch)
	s.Check = check
	s.By, _ = uuid.Parse(field(lines[5], "by"))
	for _, line := range lines[6:] {
		words := strings.Split(line, " ")
		c := Change{Do: words[0]}
		switch {
		case c.Do == Add && len(words) == 5:
			c.Role, c.KEM, c.Sig = RoleNamed(words[2]), words[3], words[4]
		case c.Do == SetRole && len(words) == 3:
			c.Role = RoleNamed(words[2])
		case c.Do == Remove && len(words) == 2:
		default:
			return nil, invalid("a line that says nothing")
		}
		c.Person, _ = uuid.Parse(words[1])
		s.Changes = append(s.Changes, c)
	}
	if !isDigest(s.Check) || (s.Previous != None && !isDigest(s.Previous)) || s.String() != text {
		return nil, invalid("not written the way it has to be")
	}
	return s, nil
}

// Member is somebody in a space.
type Member struct {
	Role Role
	KEM  string
	Sig  string
}

// Log is what the statements of a space add up to.
type Log struct {
	Space   uuid.UUID
	Seq     int
	Head    string // digest of the newest statement
	Epoch   int
	Check   string // check value of the newest key
	Members map[uuid.UUID]Member
}

// NewLog is the log of a space nobody has said anything about yet.
func NewLog(space uuid.UUID) *Log {
	return &Log{Space: space, Head: None, Members: map[uuid.UUID]Member{}}
}

// Add checks the next statement and applies it. After an error nothing has
// changed.
func (l *Log) Add(text, signature string) (*Statement, error) {
	s, err := Parse(text)
	if err != nil {
		return nil, err
	}
	first := l.Seq == 0
	if s.Space != l.Space || s.Space == uuid.Nil {
		return nil, invalid("it is about another space")
	}
	if s.Seq != l.Seq+1 || s.Previous != l.Head {
		return nil, ErrStale
	}

	members, removed := maps.Clone(l.Members), false
	for _, c := range s.Changes {
		m, in := members[c.Person]
		switch {
		case c.Person == uuid.Nil:
			return nil, invalid("a change without a person")
		case c.Do == Add && !in:
			if _, ok := publicKey(c.KEM); !ok || c.Role == 0 || c.KEM == c.Sig {
				return nil, invalid("%s cannot be taken in like that", c.Person)
			}
			if _, ok := publicKey(c.Sig); !ok {
				return nil, invalid("%s cannot be taken in like that", c.Person)
			}
			members[c.Person] = Member{c.Role, c.KEM, c.Sig}
		case c.Do == SetRole && in && c.Role != 0 && c.Role != m.Role:
			m.Role = c.Role
			members[c.Person] = m
		case c.Do == Remove && in:
			delete(members, c.Person)
			removed = true
		default:
			return nil, invalid("%s %s changes nothing", c.Do, c.Person)
		}
	}

	signer := l.Members[s.By]
	if first {
		signer = members[s.By] // whoever makes a space is its first manager
	}
	switch {
	case signer.Role != Manager:
		return nil, invalid("only a manager decides who is in the space")
	case members[s.By].Role < Editor:
		// They sign the content state that goes with the statement.
		return nil, invalid("whoever signs has to stay, at least as an editor")
	case len(members) > MostMembers:
		return nil, invalid("a space has at most %d members", MostMembers)
	}
	if managers := tally(members, Manager); managers == 0 {
		return nil, invalid("a space needs a manager")
	}

	switch newKey := s.Epoch == l.Epoch+1 && s.Check != l.Check; {
	case newKey:
	case first, removed:
		return nil, invalid("the key has to change")
	case s.Epoch != l.Epoch || s.Check != l.Check:
		return nil, invalid("the key does not follow the one before")
	case len(s.Changes) == 0:
		return nil, invalid("it changes nothing")
	}
	if !Verify(signer.Sig, text, signature) {
		return nil, invalid("the signature is wrong")
	}
	l.Seq, l.Head, l.Epoch, l.Check, l.Members = s.Seq, Digest(text), s.Epoch, s.Check, members
	return s, nil
}

func tally(members map[uuid.UUID]Member, role Role) (n int) {
	for _, m := range members {
		if m.Role == role {
			n++
		}
	}
	return n
}

// ── Content state ───────────────────────────────────────────────────────────

// Item is a line in the list of what a space holds.
type Item struct {
	ID   uuid.UUID
	Rev  int
	Hash string // digest of the sealed description
}

// ListDigest is the digest of a list of items, whatever order they come in.
// internal/db computes the same in the database.
func ListDigest(items []Item) string {
	lines := make([]string, len(items))
	for i, it := range items {
		lines[i] = it.ID.String() + " " + strconv.Itoa(it.Rev) + " " + it.Hash
	}
	sort.Strings(lines)
	return Digest(strings.Join(lines, "\n"))
}

// State is what an editor signs with every change.
type State struct {
	Space   uuid.UUID
	Seq     int64
	LogSeq  int
	LogHead string
	Name    string // digest of the sealed name
	Items   int
	List    string // ListDigest of the items
	By      uuid.UUID
}

// String is the text that is signed.
func (s State) String() string {
	return strings.Join([]string{"avikeep-space-state v1", "space " + s.Space.String(), "seq " + strconv.FormatInt(s.Seq, 10),
		"log " + strconv.Itoa(s.LogSeq) + " " + s.LogHead, "name " + s.Name, "items " + strconv.Itoa(s.Items) + " " + s.List,
		"by " + s.By.String()}, "\n")
}
