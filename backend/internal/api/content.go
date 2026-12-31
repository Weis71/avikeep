package api

import (
	"archive/zip"
	"compress/flate"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/time/rate"

	"avikeep/internal/blob"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── Sending content ────────────────────────────────────────────────────────
//
// Anybody may have written a file, so it could be anything: a web page that
// calls itself a picture, for example. Three things keep it from acting in the
// name of the person who opens it: the browser is told not to guess types, only
// types on a short list are shown at all, and the page they are shown on may
// not run anything (Content-Security-Policy).
//
// A transfer can take hours. Whether it may go on is asked again while it runs,
// so taking access away ends it within seconds.

var recheckEvery = 5 * time.Second

const (
	recheckGrace = 30 * time.Second // how long the question itself may fail
	stalledAfter = 2 * time.Minute  // a browser that takes nothing for so long is gone
)

// shown are the types a browser may show by itself.
var shown = map[string]bool{
	"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true, "image/avif": true, "image/bmp": true,
	"image/x-icon": true, "image/vnd.microsoft.icon": true,
	"video/mp4": true, "video/webm": true, "video/ogg": true, "video/quicktime": true,
	"audio/mpeg": true, "audio/mp4": true, "audio/x-m4a": true, "audio/aac": true, "audio/ogg": true, "audio/wav": true, "audio/x-wav": true,
	"audio/webm": true, "audio/flac": true, "audio/x-flac": true, "application/pdf": true,
}

// asText are types that are text without saying so.
var asText = map[string]bool{
	"application/json": true, "application/xml": true, "application/javascript": true, "application/x-javascript": true, "application/x-sh": true,
	"application/x-yaml": true, "application/yaml": true, "application/toml": true, "application/sql": true, "application/x-httpd-php": true,
}

// contentType returns the type to send, whether a browser can show it, and
// whether it may be opened by itself. Every kind of text, web pages included, is
// shown as the text it is. A drawing (SVG) is a page of its own when it is
// opened, with links and words that seem to come from this server: it is shown
// inside the app's pages only.
func contentType(raw string) (kind string, show, alone bool) {
	base, _, _ := strings.Cut(strings.ToLower(raw), ";")
	switch base = strings.TrimSpace(base); {
	case shown[base]:
		return base, true, true
	case base == "image/svg+xml":
		return base, true, false
	case strings.HasPrefix(base, "text/"), asText[base]:
		return "text/plain; charset=utf-8", true, true
	}
	return "application/octet-stream", false, false
}

// cleanMime is what is stored of the type a browser sent with a file. It only
// decides which icon and which viewer the app offers.
func cleanMime(raw string) string {
	base, _, err := mime.ParseMediaType(raw)
	if err != nil || len(base) > 127 || strings.Count(base, "/") != 1 {
		return "application/octet-stream"
	}
	return base
}

// disposition writes the header that names a file.
func disposition(how, name string) string {
	if s := mime.FormatMediaType(how, map[string]string{"filename": name}); s != "" {
		return s
	}
	return how
}

// contentHeaders replaces the headers for data (middleware.SecurityHeaders)
// with those for somebody's file.
func contentHeaders(c *gin.Context, kind, name string, save bool) {
	h := c.Writer.Header()
	how, policy := "inline", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; frame-ancestors 'self'; sandbox"
	if kind == "application/pdf" {
		// The browser's own PDF viewer does not work inside a sandbox. It runs
		// apart from the page, and nothing else may.
		policy = "default-src 'none'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'"
	}
	if save {
		how = "attachment"
	}
	h.Set("Content-Type", kind)
	h.Set("Content-Disposition", disposition(how, name))
	h.Set("Content-Security-Policy", policy)
	h.Set("X-Frame-Options", "SAMEORIGIN")
	// It may be kept, but has to be asked for each time, so that access is
	// checked each time.
	h.Set("Cache-Control", "private, no-cache")
	// A proxy in front that takes the whole file and hands it on at leisure
	// would go on after access was taken away.
	h.Set("X-Accel-Buffering", "no")
}

// ── A transfer ──────────────────────────────────────────────────────────────

var errNoLonger = errors.New("the right to read this ended")

// transfer watches over one answer that can take long.
type transfer struct {
	ctx   context.Context
	conn  *http.ResponseController
	pace  *rate.Limiter // nil: as fast as it goes
	still func(context.Context) (bool, error)
	asked time.Time // when still was asked last
	known time.Time // when it last said yes
	err   error     // why it ended early
}

func newTransfer(c *gin.Context, pace *rate.Limiter, still func(context.Context) (bool, error)) *transfer {
	now := time.Now()
	t := &transfer{ctx: c.Request.Context(), conn: http.NewResponseController(c.Writer), pace: pace, still: still, asked: now, known: now}
	t.extend(now)
	return t
}

// extend gives the browser more time. The server's own limit for a whole answer
// would cut every long download off.
func (t *transfer) extend(now time.Time) { _ = t.conn.SetWriteDeadline(now.Add(stalledAfter)) }

// goOn is called before each piece.
func (t *transfer) goOn() error {
	if t.err != nil {
		return t.err
	}
	now := time.Now()
	if now.Sub(t.asked) < recheckEvery {
		return nil
	}
	t.asked = now
	yes, err := t.still(t.ctx)
	switch {
	case yes && err == nil:
		t.known = now
	case err == nil:
		t.err = errNoLonger
	case now.Sub(t.known) > recheckGrace:
		t.err = fmt.Errorf("could not check the right to read this: %w", err)
	}
	t.extend(now)
	return t.err
}

// piece reads content under the watch of a transfer.
type piece struct {
	*blob.Reader
	t *transfer
}

func (p piece) Read(b []byte) (int, error) {
	if err := p.t.goOn(); err != nil {
		return 0, err
	}
	if p.t.pace != nil { // no more at once than a quarter of a second allows
		b = b[:min(len(b), max(p.t.pace.Burst()/4, 1<<10))]
	}
	n, err := p.Reader.Read(b)
	if err != nil && err != io.EOF {
		p.t.err = err
	}
	if n > 0 && p.t.pace != nil {
		if wait := p.t.pace.WaitN(p.t.ctx, n); wait != nil {
			p.t.err = wait
			return 0, wait
		}
	}
	return n, err
}

// ended closes the connection when an answer could not be finished. Damaged
// content is something the administrators have to know.
func (h *Handler) ended(t *transfer, what string, b uuid.UUID) {
	if t.err == nil {
		return
	}
	if errors.Is(t.err, blob.ErrDamaged) {
		h.damaged(what, b)
	}
	if t.ctx.Err() == nil {
		log.Printf("[content] stopped sending %s: %v", what, t.err)
	}
	panic(http.ErrAbortHandler)
}

// damaged: the storage did not give what was stored. A backup may have it.
func (h *Handler) damaged(what string, b uuid.UUID) {
	log.Printf("[content] %s is damaged in the storage (blob %s)", what, b)
	if h.once.Allow("damaged " + b.String()) {
		h.Backups.Heal(b)
	}
}

// delivery is one file on its way to somebody.
type delivery struct {
	what     string // for the log: "item <id>"
	name     string
	mime     string
	modified time.Time
	content  blob.Info
	save     bool
	once     bool // no browser keeps a copy
	pace     *rate.Limiter
	still    func(context.Context) (bool, error)
}

// deliver sends a file, or the part of it the browser asked for.
func (h *Handler) deliver(c *gin.Context, d delivery) {
	content, err := h.Blobs.Open(c.Request.Context(), d.content)
	if err != nil {
		h.fail(c, "opening "+d.what, err)
		return
	}
	defer content.Close()
	if c.GetHeader("Range") == "" && d.content.Size > 0 {
		// The first piece is checked before anything is promised, so that a
		// missing or damaged file is an error message and not a broken download.
		_, err := content.Read(make([]byte, 1))
		if err == nil {
			_, err = content.Seek(0, io.SeekStart)
		}
		if err != nil {
			if errors.Is(err, blob.ErrDamaged) {
				h.damaged(d.what, d.content.ID)
			}
			h.fail(c, "reading "+d.what, err)
			return
		}
	}
	kind, _, alone := contentType(d.mime)
	contentHeaders(c, kind, d.name, d.save || !alone)
	if d.once {
		c.Writer.Header().Set("Cache-Control", "no-store")
	}
	c.Writer.Header().Set("ETag", `"`+d.content.ID.String()+`"`) // content never changes under one id
	t := newTransfer(c, d.pace, d.still)
	http.ServeContent(c.Writer, c.Request, "", d.modified, piece{content, t})
	h.ended(t, d.what, d.content.ID)
}

// stillIn asks whether the session behind an answer still counts, and then what
// else the answer depends on. An answer that is being sent counts as using the
// app, so being idle does not end it.
func (h *Handler) stillIn(c *gin.Context, also func(context.Context, *db.Signed) (bool, error)) func(context.Context) (bool, error) {
	session, ip := middleware.Signed(c).SessionID, c.ClientIP()
	return func(ctx context.Context) (bool, error) {
		all, err := h.DB.SignedSessions(ctx, []uuid.UUID{session})
		if err != nil {
			return false, err
		}
		s, now := all[session], time.Now()
		if s == nil {
			return false, nil
		}
		s.LastActivity = now
		if middleware.Refuse(s, ip, now, middleware.Ready) != nil {
			return false, nil
		}
		return also(ctx, s)
	}
}

// stillMine asks whether a signed-in person may go on reading items.
func (h *Handler) stillMine(c *gin.Context, items ...uuid.UUID) func(context.Context) (bool, error) {
	who := h.access.Actor(c)
	return h.stillIn(c, func(ctx context.Context, _ *db.Signed) (bool, error) {
		for _, id := range items {
			if _, err := h.DB.GetItem(ctx, who, id); errors.Is(err, db.ErrNotFound) {
				return false, nil
			} else if err != nil {
				return false, err
			}
		}
		return true, nil
	})
}

// ── A person's download speed ───────────────────────────────────────────────

// speeds holds one limit for each person who has one. All their downloads
// share it, those that run at the same time and those that follow each other: a
// new budget for every download would leave many small files without a limit.
type speeds struct {
	sync.Mutex
	of map[uuid.UUID]*speed
}

type speed struct {
	limit *rate.Limiter
	used  time.Time
}

const speedKept = time.Minute // by then its budget is full again

// pace returns the person's limit, nil for none.
func (h *Handler) pace(c *gin.Context) *rate.Limiter {
	s := middleware.Signed(c)
	if s.DownloadLimit == nil || *s.DownloadLimit <= 0 {
		return nil
	}
	perSecond, now := *s.DownloadLimit, time.Now()
	burst := int(min(max(perSecond, 4<<10), 1<<20))
	h.speeds.Lock()
	defer h.speeds.Unlock()
	for id, other := range h.speeds.of {
		if now.Sub(other.used) > speedKept && other.limit.Tokens() >= float64(other.limit.Burst()) {
			delete(h.speeds.of, id)
		}
	}
	mine := h.speeds.of[s.UserID]
	if mine == nil {
		mine = &speed{limit: rate.NewLimiter(rate.Limit(perSecond), burst)}
		if h.speeds.of == nil {
			h.speeds.of = map[uuid.UUID]*speed{}
		}
		h.speeds.of[s.UserID] = mine
	}
	mine.used = now
	if mine.limit.Limit() != rate.Limit(perSecond) { // it was changed
		mine.limit.SetLimit(rate.Limit(perSecond))
		mine.limit.SetBurst(burst)
	}
	return mine.limit
}

// ── Several things as one archive ───────────────────────────────────────────

const maxArchived = 20_000 // files and folders in one archive

// packed is one entry of an archive.
type packed struct {
	path    string
	folder  bool
	updated time.Time
	content blob.Info
}

// pack turns what is in a folder into entries below the folder's own name.
func pack(top string, folder uuid.UUID, updated time.Time, below []db.BelowItem) []packed {
	paths := map[uuid.UUID]string{folder: top + "/"}
	out := []packed{{path: top + "/", folder: true, updated: updated}}
	for _, b := range below { // parents come before what is in them
		path := paths[b.ParentID] + b.Name
		if b.Kind == db.Folder {
			path += "/"
			paths[b.ID] = path
		}
		out = append(out, packed{path: path, folder: b.Kind == db.Folder, updated: b.Updated, content: b.Blob})
	}
	return out
}

// distinct gives each name once: two things from different folders can have the
// same.
type distinct map[string]bool

func (d distinct) name(name string) string {
	stem, ext := name, ""
	if i := strings.LastIndexByte(name, '.'); i > 0 {
		stem, ext = name[:i], name[i:]
	}
	for n := 1; ; n++ {
		try := name
		if n > 1 {
			try = fmt.Sprintf("%s (%d)%s", stem, n, ext)
		}
		if key := strings.ToLower(try); !d[key] {
			d[key] = true
			return try
		}
	}
}

// sendArchive writes a ZIP file while it is being made. Its size is not known
// before, so an archive that cannot be finished ends in a closed connection.
func (h *Handler) sendArchive(c *gin.Context, name string, entries []packed, pace *rate.Limiter, still func(context.Context) (bool, error)) {
	contentHeaders(c, "application/zip", name+".zip", true)
	c.Writer.Header().Set("Cache-Control", "no-store")
	t := newTransfer(c, pace, still)
	z := zip.NewWriter(c.Writer)
	z.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, flate.BestSpeed) })
	last := uuid.Nil
	add := func(e packed) error {
		if err := t.goOn(); err != nil {
			return err
		}
		head := &zip.FileHeader{Name: e.path, Method: zip.Deflate, Modified: e.updated}
		if e.folder {
			head.Method = zip.Store
		}
		w, err := z.CreateHeader(head)
		if err != nil || e.folder {
			return err
		}
		last = e.content.ID
		content, err := h.Blobs.Open(t.ctx, e.content)
		if err != nil {
			return err
		}
		defer content.Close()
		_, err = io.Copy(w, piece{content, t})
		return err
	}
	for _, e := range entries {
		if err := add(e); err != nil {
			t.err = err
			h.ended(t, "an archive", last)
		}
	}
	t.err = z.Close()
	h.ended(t, "an archive", last)
}
