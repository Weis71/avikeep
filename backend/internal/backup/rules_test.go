package backup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/storage"
)

func TestKey(t *testing.T) {
	k := NewKey()
	for _, typed := range []string{k.Code(), strings.ToLower(k.Code()), " " + strings.ReplaceAll(k.Code(), "-", " ") + "\n"} {
		same, err := ParseKey(typed)
		if err != nil || same.Code() != k.Code() || same.Mark() != k.Mark() {
			t.Errorf("typed %q: %v", typed, err)
		}
	}
	for _, typed := range []string{"", "BACK", k.Code()[:len(k.Code())-1], k.Code() + "0", "7KQ2M-XR4TD-9HFWN-C3VJP"} {
		if _, err := ParseKey(typed); !errors.Is(err, ErrKeyFormat) {
			t.Errorf("%q passed as a key: %v", typed, err)
		}
	}
	// However it is printed, the key does not show.
	for _, text := range []string{fmt.Sprint(k), fmt.Sprintf("%v %+v %#v %s", k, k, k, k), fmt.Sprintf("%v", struct{ Key Key }{k})} {
		if strings.Contains(text, k.Code()[5:12]) || !strings.Contains(text, k.Mark()) {
			t.Errorf("printed: %s", text)
		}
	}
	if NewKey().Code() == k.Code() || strings.Contains(k.Code(), k.Mark()) {
		t.Error("the mark gives something away, or two keys are the same")
	}
}

func openPlace(t *testing.T) *storage.Disk {
	t.Helper()
	d, err := storage.OpenDisk(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func TestParts(t *testing.T) {
	ctx := context.Background()
	k, server := NewKey(), uuid.New()
	b := k.box(server, "one")
	text := bytes.Repeat([]byte("0123456789abcdef"), (2*pieceSize+160)/16)
	for _, size := range []int{0, 1, pieceSize - 1, pieceSize, pieceSize + 1, 2 * pieceSize, 2*pieceSize + 5} {
		home := openPlace(t)
		w := newWriter(ctx, home, b, "part", nil)
		for rest := text[:size]; len(rest) > 0; { // in uneven steps
			n := min(len(rest), 1_000_003)
			if _, err := w.Write(rest[:n]); err != nil {
				t.Fatal(err)
			}
			rest = rest[n:]
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		if want := max(1, (size+pieceSize-1)/pieceSize); w.done.Pieces != want || w.done.Bytes != int64(size) {
			t.Errorf("%d bytes: %+v, want %d pieces", size, w.done, want)
		}
		got, err := io.ReadAll(newReader(ctx, home, b, "part", w.done))
		if err != nil || !bytes.Equal(got, text[:size]) {
			t.Errorf("%d bytes: read %d, %v", size, len(got), err)
		}
	}
}

// A piece that was changed, swapped, cut off or taken from somewhere else is
// noticed, and nothing of it is handed out.
func TestPartsBelongWhereTheyAre(t *testing.T) {
	ctx := context.Background()
	k, server := NewKey(), uuid.New()
	text := bytes.Repeat([]byte("x"), 2*pieceSize+5)
	home := openPlace(t)
	put := func(b *box, part string) Part {
		w := newWriter(ctx, home, b, part, nil)
		if _, err := w.Write(text); err != nil {
			t.Fatal(err)
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		return w.done
	}
	b := k.box(server, "one")
	done := put(b, "part")
	load := func(n int) []byte {
		raw, err := fetch(ctx, home, pieceName("part", n))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	save := func(n int, raw []byte) {
		if err := home.Put(ctx, pieceName("part", n), bytes.NewReader(raw), int64(len(raw))); err != nil {
			t.Fatal(err)
		}
	}
	first, second, last := load(0), load(1), load(2)
	read := func(b *box, part string, want Part) error {
		r := newReader(ctx, home, b, part, want)
		return r.drain()
	}
	if err := read(b, "part", done); err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(){
		"a changed bit":     func() { raw := bytes.Clone(second); raw[5000] ^= 1; save(1, raw) },
		"two swapped":       func() { save(0, second); save(1, first) },
		"one twice":         func() { save(1, first) },
		"a missing one":     func() { _ = home.Delete(ctx, pieceName("part", 1)) },
		"a short one":       func() { save(1, second[:len(second)-1]) },
		"an empty one":      func() { save(2, nil) },
		"too large":         func() { save(1, append(bytes.Clone(second), 0)) },
		"an unknown format": func() { raw := bytes.Clone(first); raw[0] = 0; save(0, raw) },
	} {
		change()
		if err := read(b, "part", done); !errors.Is(err, ErrChanged) {
			t.Errorf("%s: %v", name, err)
		}
		save(0, first)
		save(1, second)
		save(2, last)
	}
	raw := bytes.Clone(first)
	raw[0] = version + 1
	save(0, raw)
	if err := read(b, "part", done); err == nil || !strings.Contains(err.Error(), "newer version") {
		t.Errorf("a piece of a newer version: %v", err)
	}
	save(0, first)

	cut := done
	cut.Pieces, cut.Bytes = 2, 2*pieceSize
	if err := read(b, "part", cut); !errors.Is(err, ErrChanged) {
		t.Errorf("without its last piece: %v", err)
	}
	other := done
	other.SHA256 = strings.Repeat("0", 64)
	if err := read(b, "part", other); !errors.Is(err, ErrChanged) {
		t.Errorf("another content than announced: %v", err)
	}
	if err := read(NewKey().box(server, "one"), "part", done); !errors.Is(err, ErrWrongKey) {
		t.Errorf("another key: %v", err)
	}
	for name, elsewhere := range map[string]*box{"another server": k.box(uuid.New(), "one"), "another backup": k.box(server, "two")} {
		if err := read(elsewhere, "part", done); !errors.Is(err, ErrChanged) {
			t.Errorf("%s: %v", name, err)
		}
	}
	for n := range 3 {
		sealed, _ := fetch(ctx, home, pieceName("part", n))
		if err := home.Put(ctx, pieceName("other", n), bytes.NewReader(sealed), int64(len(sealed))); err != nil {
			t.Fatal(err)
		}
	}
	if err := read(b, "other", done); !errors.Is(err, ErrChanged) {
		t.Errorf("another part: %v", err)
	}
	// Nothing readable is stored.
	if bytes.Contains(first, []byte("xxxxxxxx")) {
		t.Error("the content shows")
	}
}

func day(s string) time.Time {
	t, err := time.Parse("2006-01-02 15:04", s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestWhatIsKept(t *testing.T) {
	// One backup a day for two years.
	var all []time.Time
	for d := day("2026-12-24 02:00"); len(all) < 730; d = d.AddDate(0, 0, -1) {
		all = append(all, d)
	}
	names := func(times []time.Time, stays []bool) string {
		var out []string
		for i, s := range stays {
			if s {
				out = append(out, times[i].Format("060102"))
			}
		}
		return strings.Join(out, " ")
	}
	// The last three days; the last days of the last three weeks (Sundays);
	// the last days of the last four months.
	if got := names(all, keep(all, 3, 3, 4)); got != "261224 261223 261222 261220 261213 261130 261031 260930" {
		t.Errorf("a long history: %s", got)
	}
	if got := names(all, keep(all, 1, 0, 0)); got != "261224" {
		t.Errorf("only the last day: %s", got)
	}
	// The usual rule. Thursday is the 24th: the seven days include the Sunday of
	// the week before, so the weeks add two and the months eleven.
	if got := names(all, keep(all, 7, 4, 12)); got != "261224 261223 261222 261221 261220 261219 261218 "+"261213 261206 "+
		"261130 261031 260930 260831 260731 260630 260531 260430 260331 260228 260131" {
		t.Errorf("the usual rule: %s", got)
	}
	// Several on one day: all of the last 24 hours stay, and of the days before
	// the last one.
	busy := []time.Time{day("2026-12-24 16:00"), day("2026-12-24 02:00"), day("2026-12-23 16:01"), day("2026-12-23 16:00"), day("2026-12-22 23:59"), day("2026-12-22 02:00")}
	if got := fmt.Sprint(keep(busy, 7, 4, 12)); got != "[true true true false true false]" {
		t.Errorf("several on one day: %s", got)
	}
	// Off for months: what was there before stays.
	gap := []time.Time{day("2026-12-24 02:00"), day("2026-06-02 02:00"), day("2026-06-01 02:00"), day("2026-05-31 02:00")}
	if got := fmt.Sprint(keep(gap, 7, 4, 12)); got != "[true true true true]" {
		t.Errorf("after a long break: %s", got)
	}
	if got := keep(nil, 7, 4, 12); len(got) != 0 {
		t.Errorf("no backups: %v", got)
	}
}

func TestWhenABackupIsDue(t *testing.T) {
	failed := func(at string) run { return run{started: day(at), ended: day(at).Add(time.Minute), failed: true} }
	done := func(at string) run { return run{started: day(at), ended: day(at).Add(time.Minute)} }
	for name, c := range map[string]struct {
		now  string
		hour int
		runs []run
		want bool
	}{
		"the first one starts at once":      {"2026-12-24 15:00", 2, nil, true},
		"on the hour":                       {"2026-12-24 02:00", 2, []run{done("2026-12-23 02:00")}, true},
		"a minute before":                   {"2026-12-24 01:59", 2, []run{done("2026-12-23 02:00")}, false},
		"done today":                        {"2026-12-24 02:10", 2, []run{done("2026-12-24 02:00")}, false},
		"made by hand after the turn":       {"2026-12-24 23:00", 2, []run{done("2026-12-24 14:00"), done("2026-12-23 02:00")}, false},
		"made by hand before the turn":      {"2026-12-24 02:00", 2, []run{done("2026-12-24 01:00")}, true},
		"being made":                        {"2026-12-24 05:00", 2, []run{{started: day("2026-12-24 02:00")}}, false},
		"yesterday's turn, after midnight":  {"2026-12-24 01:00", 23, []run{done("2026-12-23 23:00")}, false},
		"missed because the server was off": {"2026-12-24 09:00", 2, []run{done("2026-12-22 02:00")}, true},
		"failed a moment ago":               {"2026-12-24 02:10", 2, []run{failed("2026-12-24 02:00")}, false},
		"the first try again":               {"2026-12-24 02:16", 2, []run{failed("2026-12-24 02:00")}, true},
		"the second failed":                 {"2026-12-24 03:10", 2, []run{failed("2026-12-24 02:16"), failed("2026-12-24 02:00")}, false},
		"the second try again":              {"2026-12-24 03:20", 2, []run{failed("2026-12-24 02:16"), failed("2026-12-24 02:00")}, true},
		"the third try again":               {"2026-12-24 07:30", 2, []run{failed("2026-12-24 03:20"), failed("2026-12-24 02:16"), failed("2026-12-24 02:00")}, true},
		"enough for today":                  {"2026-12-24 23:00", 2, []run{failed("2026-12-24 07:30"), failed("2026-12-24 03:20"), failed("2026-12-24 02:16"), failed("2026-12-24 02:00")}, false},
		"a new day":                         {"2026-12-25 02:00", 2, []run{failed("2026-12-24 07:30"), failed("2026-12-24 03:20"), failed("2026-12-24 02:16"), failed("2026-12-24 02:00")}, true},
		"failed, then done":                 {"2026-12-24 12:00", 2, []run{done("2026-12-24 02:16"), failed("2026-12-24 02:00")}, false},
	} {
		if got := due(day(c.now), c.hour, c.runs); got != c.want {
			t.Errorf("%s: %v", name, got)
		}
	}
	for age, want := range map[time.Duration]string{time.Hour: "", 49 * time.Hour: "", 51 * time.Hour: "high", 8 * 24 * time.Hour: "critical"} {
		if got := overdue(day("2026-12-24 02:00"), day("2026-12-24 02:00").Add(-age)); got != want {
			t.Errorf("the last one %s ago: %q, want %q", age, got, want)
		}
	}
}

func TestNames(t *testing.T) {
	at := day("2026-12-24 02:00").Add(3 * time.Second)
	name := newName(at)
	if got, ok := timeOf(name); !ok || !got.Equal(at) || newName(at) == name {
		t.Errorf("%q is %v, %v", name, got, ok)
	}
	for _, bad := range []string{"", "20261224T020003Z", "20261324T020003Z-7KQ2", name + "x", "../" + name, name + "/..", "'; DROP TABLE x; --"} {
		if _, ok := timeOf(bad); ok {
			t.Errorf("%q passed as the name of a backup", bad)
		}
	}
}

func TestDatabaseAddress(t *testing.T) {
	env, err := connection("postgres://us%40er:p%2Fa%3Ass%20word@db.example:5433/avi%20keep?sslmode=verify-full&sslrootcert=%2Fetc%2Fca.pem")
	got := strings.Join(env[:5], "|")
	if err != nil || got != "PGHOST=db.example|PGPORT=5433|PGUSER=us@er|PGPASSWORD=p/a:ss word|PGDATABASE=avi keep" ||
		!strings.Contains(strings.Join(env, "|"), "PGSSLMODE=verify-full") || !strings.Contains(strings.Join(env, "|"), "PGSSLROOTCERT=/etc/ca.pem") {
		t.Errorf("%v, %v", env, err)
	}
	for _, bad := range []string{"", "host=x password=secret", "postgres://user:secret@ho st/x"} {
		if _, err := connection(bad); err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("%q: %v", bad, err)
		}
	}
	// The password is no argument, and the server's own secrets stay here.
	t.Setenv("SERVER_KEYS", "k1:something")
	cmd, _, err := command(context.Background(), "postgres://user:secret@host:5432/db", "pg_dump", "--format=custom")
	if err != nil || strings.Contains(strings.Join(cmd.Args, " "), "secret") || strings.Contains(strings.Join(cmd.Env, " "), "SERVER_KEYS") {
		t.Errorf("%v: %v", cmd.Args, err)
	}
	if _, _, err := command(context.Background(), "nonsense", "pg_dump"); err == nil {
		t.Error("an address that cannot be read was accepted")
	}
}
