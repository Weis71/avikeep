package confidential_test

import (
	"crypto/ecdh"
	"crypto/rand"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	. "avikeep/internal/confidential"
	"avikeep/internal/confidential/spacetest"
)

// someone is a person whose browser writes statements.
type someone struct{ *spacetest.Person }

func newPerson(*testing.T) someone { return someone{spacetest.NewPerson(uuid.New())} }

// next is a statement that follows l and that its writer has not spoiled yet.
func (p someone) next(l *Log, newKey bool, changes ...Change) *Statement {
	s := &Statement{Space: l.Space, Seq: l.Seq + 1, Previous: l.Head, Epoch: l.Epoch, Check: l.Check, By: p.ID, Changes: changes}
	if newKey {
		s.Epoch, s.Check = l.Epoch+1, Digest(uuid.NewString())
	}
	return s
}

func (p someone) says(l *Log, newKey bool, changes ...Change) error {
	text := p.next(l, newKey, changes...).String()
	_, err := l.Add(text, p.Sign(text))
	return err
}

func ok(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

//go:embed testdata/vectors.json
var vectors []byte

// TestBrowserExamples reads what the browser wrote. frontend/tests/spaces.test.ts
// checks the same examples there.
func TestBrowserExamples(t *testing.T) {
	var v struct {
		People []struct {
			User            uuid.UUID
			KEM, Sig, Proof string
		}
		Space      uuid.UUID
		Statements []struct{ Text, Signature, Digest string }
		Key        struct {
			Epoch         int
			Check, Sealed string
		}
		State struct {
			Text, Signature string
			Seq             int64
			NameEnc         string `json:"name_enc"`
			Items           []struct {
				ID      uuid.UUID
				Rev     int
				MetaEnc string `json:"meta_enc"`
			}
		}
	}
	ok(t, json.Unmarshal(vectors, &v))
	for _, p := range v.People {
		if !(Identity{User: p.User, KEM: p.KEM, Sig: p.Sig}).Valid(p.Proof) {
			t.Errorf("the identity of %s is refused", p.User)
		}
	}
	l := NewLog(v.Space)
	for _, s := range v.Statements {
		st, err := l.Add(s.Text, s.Signature)
		ok(t, err)
		if st.String() != s.Text || l.Head != s.Digest {
			t.Errorf("statement %d reads differently here", st.Seq)
		}
	}
	if l.Epoch != v.Key.Epoch || l.Check != v.Key.Check || !SealedKey(v.Key.Sealed) {
		t.Error("the key is not the one the log names")
	}
	items := make([]Item, len(v.State.Items))
	for i, it := range v.State.Items {
		items[i] = Item{ID: it.ID, Rev: it.Rev, Hash: Digest(it.MetaEnc)}
	}
	state := State{Space: v.Space, Seq: v.State.Seq, LogSeq: l.Seq, LogHead: l.Head, Name: Digest(v.State.NameEnc),
		Items: len(items), List: ListDigest(items), By: v.People[0].User}
	if state.String() != v.State.Text || !Verify(v.People[0].Sig, state.String(), v.State.Signature) {
		t.Errorf("the state reads differently here:\n%s", state)
	}
}

func TestLog(t *testing.T) {
	alice, bob, carol, eve := newPerson(t), newPerson(t), newPerson(t), newPerson(t)
	l := NewLog(uuid.New())
	start := func() { t.Helper(); l = NewLog(l.Space); ok(t, alice.says(l, true, alice.In(Manager))) }
	refused := func(what string, err error) {
		t.Helper()
		if !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", what, err)
		}
	}

	t.Run("beginning", func(t *testing.T) {
		refused("a space nobody manages", alice.says(l, true, alice.In(Editor)))
		refused("a space made by somebody who is not in it", alice.says(l, true, bob.In(Manager)))
		refused("a space without a key", alice.says(l, false, alice.In(Manager)))
		refused("a space without anybody", alice.says(l, true))
		if l.Seq != 0 || l.Head != None || len(l.Members) != 0 {
			t.Fatalf("a refused statement left something behind: %+v", l)
		}
		ok(t, alice.says(l, true, alice.In(Manager), bob.In(Viewer)))
		if l.Seq != 1 || l.Epoch != 1 || len(l.Members) != 2 || l.Members[bob.ID] != (Member{Role: Viewer, KEM: bob.KEM, Sig: bob.Sig}) {
			t.Fatalf("%+v", l)
		}
	})

	t.Run("changes", func(t *testing.T) {
		start()
		ok(t, alice.says(l, false, bob.In(Editor), carol.In(Viewer)))
		key := l.Check
		if l.Epoch != 1 || l.Seq != 2 {
			t.Fatalf("%+v", l)
		}
		refused("the same person twice", alice.says(l, false, bob.In(Viewer)))
		refused("the role they have", alice.says(l, false, bob.Now(Editor)))
		refused("a role for a stranger", alice.says(l, false, eve.Now(Editor)))
		refused("a stranger taken out", alice.says(l, true, eve.Out()))
		refused("somebody taken out while the key stays", alice.says(l, false, bob.Out()))
		refused("nothing", alice.says(l, false))
		refused("an editor who decides", bob.says(l, false, eve.In(Viewer)))
		refused("a viewer who decides", carol.says(l, false, carol.Now(Manager)))
		refused("a stranger who decides", eve.says(l, false, eve.In(Manager)))
		refused("the last manager steps down", alice.says(l, false, alice.Now(Editor)))
		refused("a manager takes themselves out", alice.says(l, true, bob.Now(Manager), alice.Out()))
		refused("a manager who could not sign the contents", alice.says(l, false, bob.Now(Manager), alice.Now(Viewer)))
		if l.Check != key || l.Seq != 2 {
			t.Fatal("a refused statement changed the log")
		}
		ok(t, alice.says(l, true, carol.Out()))
		if l.Epoch != 2 || l.Check == key || len(l.Members) != 2 {
			t.Fatalf("%+v", l)
		}
		ok(t, alice.says(l, true)) // a new key alone
		ok(t, alice.says(l, false, bob.Now(Manager), alice.Now(Editor)))
		refused("somebody who managed it once", alice.says(l, false, alice.Now(Manager)))
		ok(t, bob.says(l, true, alice.Out()))
		if l.Epoch != 4 || len(l.Members) != 1 {
			t.Fatalf("%+v", l)
		}
	})

	t.Run("new keys of the same person", func(t *testing.T) {
		start()
		ok(t, alice.says(l, false, bob.In(Editor)))
		again := newPerson(t)
		again.ID = bob.ID
		refused("keys changed without taking them out", alice.says(l, true, again.In(Editor)))
		ok(t, alice.says(l, true, bob.Out(), again.In(Viewer)))
		if l.Members[bob.ID].Sig != again.Sig {
			t.Fatal("their old key still counts")
		}
	})

	t.Run("order", func(t *testing.T) {
		start()
		late := alice.next(l, false, carol.In(Viewer)).String()
		ok(t, alice.says(l, false, bob.In(Manager)))
		if _, err := l.Add(late, alice.Sign(late)); !errors.Is(err, ErrStale) {
			t.Fatalf("a statement for an older log: %v", err)
		}
		for what, spoil := range map[string]func(*Statement){
			"a number left out":        func(s *Statement) { s.Seq++ },
			"another statement before": func(s *Statement) { s.Previous = Digest("x") },
		} {
			s := alice.next(l, false, carol.In(Viewer))
			spoil(s)
			if _, err := l.Add(s.String(), alice.Sign(s.String())); !errors.Is(err, ErrStale) {
				t.Errorf("%s: %v", what, err)
			}
		}
	})

	t.Run("keys", func(t *testing.T) {
		start()
		for what, spoil := range map[string]func(*Statement){
			"an epoch left out":         func(s *Statement) { s.Epoch++; s.Check = Digest("n") },
			"an old epoch":              func(s *Statement) { s.Epoch--; s.Check = Digest("n") },
			"a new epoch, the same key": func(s *Statement) { s.Epoch++ },
			"another key, no new epoch": func(s *Statement) { s.Check = Digest("n") },
			"another space":             func(s *Statement) { s.Space = uuid.New() },
			"one key for both purposes": func(s *Statement) { s.Changes[0].KEM = s.Changes[0].Sig },
			"no key":                    func(s *Statement) { s.Changes[0].KEM = base64.StdEncoding.EncodeToString(make([]byte, 91)) },
			"no role":                   func(s *Statement) { s.Changes[0].Role = 0 },
			"nobody":                    func(s *Statement) { s.Changes[0].Person = uuid.Nil },
		} {
			s := alice.next(l, false, carol.In(Viewer))
			if what == "an epoch left out" {
				s.Epoch++
			}
			spoil(s)
			_, err := l.Add(s.String(), alice.Sign(s.String()))
			refused(what, err)
		}
	})

	t.Run("signature", func(t *testing.T) {
		start()
		text := alice.next(l, false, carol.In(Viewer)).String()
		for what, signature := range map[string]string{
			"somebody else's":  eve.Sign(text),
			"of another text":  alice.Sign(text + "\n"),
			"none":             "",
			"with a line feed": alice.Sign(text) + "\n",
			"zeros":            base64.StdEncoding.EncodeToString(make([]byte, 64)),
		} {
			_, err := l.Add(text, signature)
			refused("a signature "+what, err)
		}
		if _, err := l.Add(text, alice.Sign(text)); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("one way to write it", func(t *testing.T) {
		start()
		text := alice.next(l, false, carol.In(Viewer)).String()
		for what, other := range map[string]string{
			"an empty line at the end": text + "\n",
			"capitals":                 strings.Replace(text, carol.ID.String(), strings.ToUpper(carol.ID.String()), 1),
			"a zero in front":          strings.Replace(text, "seq 2", "seq 02", 1),
			"a plus":                   strings.Replace(text, "seq 2", "seq +2", 1),
			"two blanks":               strings.Replace(text, "add ", "add  ", 1),
			"a word more":              text + " x",
			"braces around an id":      strings.Replace(text, carol.ID.String(), "{"+carol.ID.String()+"}", 1),
			"another heading":          strings.Replace(text, "v1", "v2", 1),
			"windows line ends":        strings.ReplaceAll(text, "\n", "\r\n"),
			"an unknown line":          text + "\nowner " + carol.ID.String(),
			"nothing":                  "",
		} {
			if other == text {
				t.Fatalf("%s: the test changes nothing", what)
			}
			_, err := l.Add(other, alice.Sign(other))
			refused(what, err)
		}
	})

	t.Run("size", func(t *testing.T) {
		start()
		var many []Change
		for range MostMembers {
			many = append(many, newPerson(t).In(Viewer))
		}
		refused("one member too many", alice.says(l, false, many...))
		ok(t, alice.says(l, false, many[1:]...))
	})
}

func TestIdentity(t *testing.T) {
	alice, eve := newPerson(t), newPerson(t)
	i := Identity{User: alice.ID, KEM: alice.KEM, Sig: alice.Sig}
	if !i.Valid(alice.Sign(i.String())) {
		t.Fatal("a sound identity is refused")
	}
	// Eve cannot pass off Alice's keys as hers, nor put her own under Alice's name.
	stolen := Identity{User: eve.ID, KEM: alice.KEM, Sig: alice.Sig}
	mixed := Identity{User: eve.ID, KEM: alice.KEM, Sig: eve.Sig}
	same := Identity{User: alice.ID, KEM: alice.Sig, Sig: alice.Sig}
	for what, bad := range map[string]bool{
		"somebody else's keys":         stolen.Valid(eve.Sign(stolen.String())),
		"an old proof for another one": stolen.Valid(alice.Sign(i.String())),
		"no proof":                     i.Valid(""),
		"one key for both":             same.Valid(alice.Sign(same.String())),
		"a key that is none":           Identity{User: alice.ID, KEM: "x", Sig: alice.Sig}.Valid(alice.Sign(Identity{User: alice.ID, KEM: "x", Sig: alice.Sig}.String())),
	} {
		if bad {
			t.Errorf("%s is accepted", what)
		}
	}
	if mixed.String() == i.String() {
		t.Error("two identities read the same")
	}
}

func TestSealedKey(t *testing.T) {
	one, err := ecdh.P256().GenerateKey(rand.Reader)
	ok(t, err)
	sound := append(one.PublicKey().Bytes(), make([]byte, 60)...)
	text := func(raw []byte) string { return "x1." + base64.StdEncoding.EncodeToString(raw) }
	if !SealedKey(text(sound)) {
		t.Fatal("a sealed key is refused")
	}
	off := append([]byte{}, sound...)
	off[40] ^= 1 // not a point on the curve
	for what, s := range map[string]string{"nothing": "", "another form": strings.Replace(text(sound), "x1.", "g1.", 1), "too short": text(sound[:124]),
		"too long": text(append(sound, 0)), "no point": text(off), "a line break": text(sound) + "\n"} {
		if SealedKey(s) {
			t.Errorf("%s is accepted", what)
		}
	}
}

func TestListDigest(t *testing.T) {
	a, b := Item{ID: uuid.New(), Rev: 1, Hash: Digest("a")}, Item{ID: uuid.New(), Rev: 12, Hash: Digest("b")}
	if ListDigest([]Item{a, b}) != ListDigest([]Item{b, a}) {
		t.Error("the order counts")
	}
	if ListDigest(nil) != Digest("") {
		t.Error("the empty list")
	}
	changed := b
	changed.Rev++
	if ListDigest([]Item{a, b}) == ListDigest([]Item{a, changed}) {
		t.Error("the revision does not count")
	}
}
