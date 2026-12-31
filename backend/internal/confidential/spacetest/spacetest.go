// Package spacetest plays the browser's part of confidential spaces in tests:
// it makes keys, writes statements, and signs. What a browser would encrypt is
// noise in the right form, because the server cannot tell the difference.
package spacetest

import (
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"maps"

	"github.com/google/uuid"

	"avikeep/internal/confidential"
)

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func noise(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return b
}

// Person is somebody with keys in their Vault.
type Person struct {
	ID  uuid.UUID
	KEM string
	Sig string
	key *ecdsa.PrivateKey
}

// NewPerson makes keys for somebody.
func NewPerson(id uuid.UUID) *Person {
	key := must(ecdsa.GenerateKey(elliptic.P256(), rand.Reader))
	kem := must(ecdh.P256().GenerateKey(rand.Reader))
	spki := func(pub any) string { return base64.StdEncoding.EncodeToString(must(x509.MarshalPKIXPublicKey(pub))) }
	return &Person{ID: id, KEM: spki(kem.PublicKey()), Sig: spki(&key.PublicKey), key: key}
}

// Sign signs a text the way browsers do.
func (p *Person) Sign(text string) string {
	sum := sha256.Sum256([]byte(text))
	r, s, err := ecdsa.Sign(rand.Reader, p.key, sum[:])
	if err != nil {
		panic(err)
	}
	return base64.StdEncoding.EncodeToString(append(r.FillBytes(make([]byte, 32)), s.FillBytes(make([]byte, 32))...))
}

// Proof shows that both keys are theirs.
func (p *Person) Proof() string {
	return p.Sign(confidential.Identity{User: p.ID, KEM: p.KEM, Sig: p.Sig}.String())
}

// In, Now and Out are the changes a statement can make.
func (p *Person) In(role confidential.Role) confidential.Change {
	return confidential.Change{Do: confidential.Add, Person: p.ID, Role: role, KEM: p.KEM, Sig: p.Sig}
}

func (p *Person) Now(role confidential.Role) confidential.Change {
	return confidential.Change{Do: confidential.SetRole, Person: p.ID, Role: role}
}

func (p *Person) Out() confidential.Change {
	return confidential.Change{Do: confidential.Remove, Person: p.ID}
}

// Sealed is something of this size, sealed under a space's key with this number.
func Sealed(epoch, size int) string {
	head := []byte{1, byte(epoch >> 8), byte(epoch)}
	return "2." + base64.StdEncoding.EncodeToString(append(head, noise(12+size+16)...))
}

// SealedKey is a space's key sealed for one person.
func SealedKey() string {
	once := must(ecdh.P256().GenerateKey(rand.Reader))
	return "x1." + base64.StdEncoding.EncodeToString(append(once.PublicKey().Bytes(), noise(12+48)...))
}

// Space is what a member's browser knows of a space. Its methods say what the
// browser sends; Next is the space once the server took it.
type Space struct {
	ID    uuid.UUID
	Log   *confidential.Log
	Name  string // sealed
	Seq   int64  // of the content state
	Items map[uuid.UUID]confidential.Item
}

// NewSpace is a space nobody has made yet.
func NewSpace() *Space {
	id := uuid.New()
	return &Space{ID: id, Log: confidential.NewLog(id), Items: map[uuid.UUID]confidential.Item{}}
}

func (s *Space) copy() *Space {
	l := *s.Log
	l.Members = maps.Clone(s.Log.Members)
	return &Space{s.ID, &l, s.Name, s.Seq, maps.Clone(s.Items)}
}

// State is the text that is signed for the space as it is.
func (s *Space) State(by *Person) string {
	items := make([]confidential.Item, 0, len(s.Items))
	for _, it := range s.Items {
		items = append(items, it)
	}
	return confidential.State{Space: s.ID, Seq: s.Seq, LogSeq: s.Log.Seq, LogHead: s.Log.Head, Name: confidential.Digest(s.Name),
		Items: len(items), List: confidential.ListDigest(items), By: by.ID}.String()
}

// Change is what goes with a statement.
type Change struct {
	Statement, Signature string
	Keys                 map[uuid.UUID]string
	NameEnc, PreviousEnc string
	Seq                  int64
	StateSignature       string
	Next                 *Space
}

// Change writes a statement, also one that is not allowed.
func (s *Space) Change(by *Person, newKey bool, changes ...confidential.Change) Change {
	before, next := s.Log, s.copy()
	st := confidential.Statement{Space: s.ID, Seq: before.Seq + 1, Previous: before.Head, Epoch: before.Epoch, Check: before.Check, By: by.ID, Changes: changes}
	c := Change{Keys: map[uuid.UUID]string{}, Next: next}
	if newKey {
		st.Epoch, st.Check = before.Epoch+1, confidential.Digest(string(noise(32)))
		next.Name = Sealed(st.Epoch, 20)
		c.NameEnc = next.Name
		if before.Epoch > 0 {
			c.PreviousEnc = Sealed(st.Epoch, 32)
		}
	}
	c.Statement = st.String()
	c.Signature = by.Sign(c.Statement)
	if _, err := next.Log.Add(c.Statement, c.Signature); err != nil {
		next.Log.Seq, next.Log.Head = st.Seq, confidential.Digest(c.Statement)
	}
	for id := range next.Log.Members {
		if _, was := before.Members[id]; newKey || !was {
			c.Keys[id] = SealedKey()
		}
	}
	next.Seq++
	c.Seq, c.StateSignature = next.Seq, by.Sign(next.State(by))
	return c
}

// Put is a new or changed item.
type Put struct {
	ID       uuid.UUID
	MetaEnc  string
	Contents []uuid.UUID
}

// Commit is a change of the contents.
type Commit struct {
	Seq       int64
	Signature string
	Put       []Put
	Delete    []uuid.UUID
	NameEnc   string
	Next      *Space
}

// Item describes an item anew, or for the first time, with what it holds.
func (s *Space) Item(id uuid.UUID, contents ...uuid.UUID) Put {
	return Put{id, Sealed(s.Log.Epoch, 200), contents}
}

// Commit signs a change of the contents. rename: with a new name.
func (s *Space) Commit(by *Person, put []Put, remove []uuid.UUID, rename bool) Commit {
	next := s.copy()
	for _, p := range put {
		next.Items[p.ID] = confidential.Item{ID: p.ID, Rev: next.Items[p.ID].Rev + 1, Hash: confidential.Digest(p.MetaEnc)}
	}
	for _, id := range remove {
		delete(next.Items, id)
	}
	c := Commit{Put: put, Delete: remove, Next: next}
	if rename {
		next.Name = Sealed(s.Log.Epoch, 20)
		c.NameEnc = next.Name
	}
	next.Seq++
	c.Seq, c.Signature = next.Seq, by.Sign(next.State(by))
	return c
}
