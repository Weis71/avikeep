package backup

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/secalert"
)

// The whole of a backup is read, with nothing but the place and the key.
func TestVerify(t *testing.T) {
	w := newServer(t)
	report := w.upload("report.txt", "Wages of the year")
	film := w.upload("film.bin", noise(9<<20))
	w.upload("empty.txt", "")
	// A long row, and one that looks like the beginning of a table.
	w.exec(`INSERT INTO notifications (user_id, kind, data) VALUES ($1, 'long', jsonb_build_object('x', repeat('x', 300000))),
		($1, 'odd', jsonb_build_object('x', E'\n\\.\nCOPY public.blobs (id) FROM stdin;\nnothing\n'))`, w.owner.ID)
	w.run()
	place, b := w.find()
	reported, info := w.blobOf(report), w.at(film, 1)
	w.purge(report) // the backup still has it

	verify := func(damaged ...uuid.UUID) {
		t.Helper()
		v, err := Verify(w.ctx, place, b, t.Logf)
		if err != nil || v.Blobs != 3 || v.Bytes != 17+9<<20 || !slices.Equal(v.Damaged, damaged) {
			t.Errorf("%+v, %v; want %v to be damaged", v, err, damaged)
		}
	}
	verify()
	damageFile(t, info)
	verify(w.blobOf(film))
	damageFile(t, info) // the same bit again: as it was
	verify()
	id, err := w.d.ServerID(w.ctx)
	w.ok(err)
	copied := filepath.Join(w.place, id.String(), "blobs", reported.String()[:2], reported.String(), "0")
	hidden := copied + ".hidden"
	w.ok(os.Rename(copied, hidden))
	verify(reported)
	w.ok(os.Rename(hidden, copied))
	verify()

	for _, part := range []string{"database", "content"} {
		piece := filepath.Join(w.place, id.String(), "snapshots", b.Name, part, "0")
		damageFile(t, piece)
		if v, err := Verify(w.ctx, place, b, t.Logf); !errors.Is(err, ErrChanged) {
			t.Errorf("with a damaged %s: %+v, %v", part, v, err)
		}
		damageFile(t, piece)
	}
	found, err := Find(w.ctx, place, NewKey())
	w.ok(err)
	if _, err := Verify(w.ctx, place, found[0], t.Logf); !errors.Is(err, ErrWrongKey) {
		t.Errorf("with another key: %v", err)
	}
	verify()
}

func TestBlobRows(t *testing.T) {
	id := uuid.New()
	for script, want := range map[string]string{
		"": "missing",
		"COPY public.items (id) FROM stdin;\n" + id.String() + "\n\\.\n":                                                                "missing",
		"COPY public.blobs (id, key) FROM stdin;\n\\.\n":                                                                                "other columns",
		"COPY public.blobs (id, key_sealed, size_bytes) FROM stdin;\n" + id.String() + "\ts1.x\n\\.\n":                                  "too short",
		"COPY public.blobs (id, key_sealed, size_bytes) FROM stdin;\nx\ts1.x\t5\n\\.\n":                                                 "a row",
		"COPY public.blobs (id, key_sealed, size_bytes) FROM stdin;\n" + id.String() + "\ts1.x\tfive\n\\.\n":                            "a row",
		"SELECT 1;\n\nCOPY public.blobs (size_bytes, id, created_at, key_sealed) FROM stdin;\n5\t" + id.String() + "\t\\N\ts1.x\n\\.\n": "",
		"COPY public.blobs (id, key_sealed, size_bytes) FROM stdin;\n\\.\n":                                                             "",
	} {
		rows, err := blobRows(strings.NewReader(script))
		if want == "" && err != nil || want != "" && (err == nil || !strings.Contains(err.Error(), want) || !errors.Is(err, ErrChanged)) {
			t.Errorf("%q: %v, want %q", script, err, want)
		}
		if strings.Contains(script, "SELECT 1") && (len(rows) != 1 || rows[id].ID != id || rows[id].Size != 5 || rows[id].KeySealed != "s1.x") {
			t.Errorf("read %+v", rows)
		}
	}
}

// A disk that loses what it had: the server still has the files, so the backups
// are made right, and somebody is told about the disk.
func TestDamagedBackups(t *testing.T) {
	w := newServer(t)
	report := w.upload("report.txt", "Wages of the year")
	film := w.upload("film.bin", noise(9<<20))
	w.run()
	damageFile(t, w.at(film, 0))
	w.ok(os.Remove(w.at(film, 1)))
	w.now = w.now.Add(time.Hour)
	if row := w.run(); row.Blobs != 2 || row.Damaged != 0 {
		t.Errorf("a missing piece is seen without reading: %+v", row)
	}
	if len(w.alerts) != 0 {
		t.Errorf("told: %+v", w.alerts)
	}
	good := func() {
		t.Helper()
		place, b := w.find()
		if v, err := Verify(w.ctx, place, b, t.Logf); err != nil || v.Blobs != 2 || len(v.Damaged) != 0 {
			t.Errorf("the backup: %+v, %v", v, err)
		}
	}
	good()

	damageFile(t, w.at(film, 1))
	w.now = w.now.Add(time.Hour)
	w.run()
	if len(w.alerts) != 1 || w.alerts[0].Category != secalert.BackupDamaged || w.alerts[0].Severity != "high" ||
		fmt.Sprint(w.alerts[0].Metadata) != "map[files:[file film.bin (owner@example.com)] number:1]" {
		t.Errorf("told: %+v", w.alerts)
	}
	good()

	// Nobody has to be lucky: within a month every file is read.
	damageFile(t, w.at(report, 0))
	w.alerts, w.s.samples = nil, 0
	for range 30 {
		w.now = w.now.AddDate(0, 0, 1)
		w.run()
	}
	if len(w.alerts) != 1 || fmt.Sprint(w.alerts[0].Metadata["files"]) != "[file report.txt (owner@example.com)]" {
		t.Errorf("told within a month: %+v", w.alerts)
	}
	good()

	// Damaged here and there: nothing can bring it back, and that is said.
	w.s.samples = samples
	damageFile(t, w.at(report, 0))
	damageFile(t, filepath.Join(w.files.Path(), "blobs", w.blobOf(report).String()[:2], w.blobOf(report).String(), "0"))
	w.now, w.alerts = w.now.Add(time.Hour), nil
	w.fails("check")
	w.now = w.now.Add(time.Hour)
	if row := w.run(); row.Blobs != 1 || row.Damaged != 1 || len(w.alerts) != 1 || w.alerts[0].Severity != "critical" {
		t.Errorf("after losing a file twice: %+v, told %+v", row, w.alerts)
	}
}

func TestEverythingHasItsTurn(t *testing.T) {
	day := time.Date(2026, 12, 24, 2, 0, 0, 0, time.UTC)
	for range 200 {
		id, times := uuid.New(), 0
		for n := range 30 {
			if itsTurn(id, day.AddDate(0, 0, n)) {
				times++
			}
		}
		if times != 1 {
			t.Errorf("%s is read %d times in 30 days", id, times)
		}
	}
}
