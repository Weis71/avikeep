// Package onlyoffice talks to the ONLYOFFICE Document Server, which edits the
// documents their owners moved to Office mode.
//
// It is a program of its own that gets readable text from us. What crosses that
// line is either signed by us (the editor's configuration, commands) or checked
// by us (its callbacks), with one shared secret that opens nothing else. An
// address, a permission or a document key never comes from a browser: those are
// the three things that would make this a way to other servers, to more rights
// and to other people's documents.
package onlyoffice

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// What a callback can say about a document.
const (
	StatusEditing        = 1 // somebody opened or left it
	StatusSaveReady      = 2 // everybody left; this is the last save
	StatusSaveCorrupted  = 3 // the last save failed
	StatusClosedNoChange = 4 // everybody left and nothing was changed
	StatusForceSaveReady = 6 // a save while people go on editing
	StatusForceCorrupted = 7 // that failed
)

// NewDocKey makes the key of an editing session. The Document Server keeps what
// it knows about a document under it: two documents with one key would be the
// same document, and whoever guesses a key could ask for that document.
func NewDocKey() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // it never fails, and stops the program if it does
	return hex.EncodeToString(b)
}

// ── The editor's configuration ──────────────────────────────────────────────

// Permissions are part of what we sign, so a viewer cannot make themselves an
// editor by changing the page.
type Permissions struct {
	Edit     bool `json:"edit"`
	Download bool `json:"download"`
	Print    bool `json:"print"`
	Review   bool `json:"review"`
	Comment  bool `json:"comment"`
	Copy     bool `json:"copy"`
}

// User is who edits: the name for the others, the id for the callback.
type User struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Document is what to open.
type Document struct {
	FileType    string      `json:"fileType"`
	Key         string      `json:"key"`
	Title       string      `json:"title"`
	URL         string      `json:"url"`
	Permissions Permissions `json:"permissions"`
}

// CoEditing says how changes reach the others. It is always written down: left
// out, spreadsheets are "strict", and two people in one cell each keep seeing
// their own value until one of them is silently lost.
type CoEditing struct {
	Mode   string `json:"mode"`   // "fast" or "strict"
	Change bool   `json:"change"` // whether people may switch
}

// Customization of the editor. With Forcesave its Save button stores the
// document with us, and not only in the Document Server. Macros and plugins are
// programs, and what somebody put into a file must not run in the browser of
// whoever opens it: they are always written down, since left out they are on.
type Customization struct {
	Forcesave  bool   `json:"forcesave"`
	Macros     bool   `json:"macros"`
	MacrosMode string `json:"macrosMode"` // "disable", "warn" or "enable"
	Plugins    bool   `json:"plugins"`
}

// EditorConfig is how to open it.
type EditorConfig struct {
	Mode          string        `json:"mode"` // "edit" or "view"
	Lang          string        `json:"lang"`
	CallbackURL   string        `json:"callbackUrl"`
	CoEditing     CoEditing     `json:"coEditing"`
	Customization Customization `json:"customization"`
	User          User          `json:"user"`
}

// Config is what the editor in the browser is started with.
type Config struct {
	Document     Document     `json:"document"`
	DocumentType string       `json:"documentType"` // word, cell or slide
	EditorConfig EditorConfig `json:"editorConfig"`

	jwt.RegisteredClaims
}

// SignConfig signs it, so that the Document Server believes it. It is short
// lived: nobody has a reason to use it again an hour later.
func SignConfig(cfg Config, secret string, ttl time.Duration) (string, error) {
	cfg.RegisteredClaims = claims(ttl)
	return sign(cfg, secret)
}

func claims(ttl time.Duration) jwt.RegisteredClaims {
	now := time.Now()
	return jwt.RegisteredClaims{ExpiresAt: jwt.NewNumericDate(now.Add(ttl)), IssuedAt: jwt.NewNumericDate(now)}
}

var errNoSecret = errors.New("onlyoffice: there is no shared secret")

func sign(c jwt.Claims, secret string) (string, error) {
	if secret == "" {
		return "", errNoSecret
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString([]byte(secret))
}

// ── Callbacks ───────────────────────────────────────────────────────────────

// Callback is what the Document Server says when something happened.
type Callback struct {
	Key    string   `json:"key"`
	Status int      `json:"status"`
	URL    string   `json:"url"`
	Users  []string `json:"users"`
	Token  string   `json:"token"`
}

type callbackClaims struct {
	Key    string   `json:"key"`
	Status int      `json:"status"`
	URL    string   `json:"url"`
	Users  []string `json:"users"`
	jwt.RegisteredClaims
}

// VerifyCallback returns what the signed token says. The JSON around it says
// the same and is worth nothing: anybody can write that. A callback replaces a
// document's content, so one without a valid token is refused.
func VerifyCallback(token, secret string) (*Callback, error) {
	if secret == "" {
		return nil, errNoSecret
	}
	var c callbackClaims
	if _, err := jwt.ParseWithClaims(token, &c, func(*jwt.Token) (any, error) { return []byte(secret), nil },
		jwt.WithValidMethods([]string{"HS256", "HS384", "HS512"})); err != nil {
		return nil, fmt.Errorf("onlyoffice: the callback is not signed: %w", err)
	}
	return &Callback{Key: c.Key, Status: c.Status, URL: c.URL, Users: c.Users}, nil
}

// ── Commands ────────────────────────────────────────────────────────────────

// Client reaches the Document Server from here.
type Client struct {
	// InternalURL is its address on the private network. It comes from the
	// settings and never from a request.
	InternalURL string
	secret      string
	http        *http.Client
}

// NewClient returns a client for the Document Server at internalURL.
func NewClient(internalURL, secret string) *Client {
	return &Client{
		InternalURL: strings.TrimRight(internalURL, "/"),
		secret:      secret,
		http: &http.Client{
			// It is a neighbour: no proxy in between, and what it says is
			// taken at its word, not followed somewhere else. Its web server
			// compresses some kinds of documents when it may, and then does not
			// say how large they are (see Fetch).
			Transport:     &http.Transport{MaxIdleConnsPerHost: 4, IdleConnTimeout: time.Minute, DisableCompression: true},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

type command struct {
	C     string   `json:"c"`
	Key   string   `json:"key"`
	Users []string `json:"users,omitempty"`
	Token string   `json:"token,omitempty"`
}

type commandClaims struct {
	C     string   `json:"c"`
	Key   string   `json:"key"`
	Users []string `json:"users,omitempty"`
	jwt.RegisteredClaims
}

// CommandError is the Document Server's own answer to a command.
type CommandError struct {
	Command string
	Code    int
}

func (e *CommandError) Error() string {
	return fmt.Sprintf("onlyoffice: command %q refused with error %d", e.Command, e.Code)
}

const (
	unknownKey = 1
	noChanges  = 4
)

func isCommandError(err error, codes ...int) bool {
	var refused *CommandError
	if !errors.As(err, &refused) {
		return false
	}
	for _, code := range codes {
		if refused.Code == code {
			return true
		}
	}
	return false
}

// NotOpen reports whether a command was refused because nobody has the document
// open.
func NotOpen(err error) bool { return isCommandError(err, unknownKey) }

// NothingToSave reports whether a forced save was refused because we have
// everything already.
func NothingToSave(err error) bool { return isCommandError(err, unknownKey, noChanges) }

func (c *Client) command(ctx context.Context, cmd command) error {
	token, err := sign(commandClaims{cmd.C, cmd.Key, cmd.Users, claims(time.Minute)}, c.secret)
	if err != nil {
		return err
	}
	cmd.Token = token
	body, err := json.Marshal(cmd)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.InternalURL+"/coauthoring/CommandService.ashx", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("onlyoffice: command %q: %w", cmd.C, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("onlyoffice: command %q was answered with %d", cmd.C, resp.StatusCode)
	}
	// It answers 200 to everything; what happened is in the body.
	var out struct {
		Error int `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&out); err != nil {
		return fmt.Errorf("onlyoffice: command %q: unreadable answer: %w", cmd.C, err)
	}
	if out.Error != 0 {
		return &CommandError{Command: cmd.C, Code: out.Error}
	}
	return nil
}

// Drop asks the pages of these people to leave an editing session. That is all
// it does: a page can ignore it. Only a new key for the document shuts them out.
func (c *Client) Drop(ctx context.Context, docKey string, users []string) error {
	return c.command(ctx, command{C: "drop", Key: docKey, Users: users})
}

// ForceSave asks for a save right now. The document arrives as a callback.
func (c *Client) ForceSave(ctx context.Context, docKey string) error {
	return c.command(ctx, command{C: "forcesave", Key: docKey})
}

// Report asks how an editing session is. The answer is a callback with who can
// write in it (StatusEditing) or that nobody does and nothing was changed
// (StatusClosedNoChange); it comes before this returns.
func (c *Client) Report(ctx context.Context, docKey string) error {
	return c.command(ctx, command{C: "info", Key: docKey})
}

// ── Fetching what was saved ─────────────────────────────────────────────────

const (
	// ProxyPrefix is where our web server shows the Document Server to
	// browsers (frontend/nginx.conf). Its addresses carry it, because it builds
	// them from the headers of requests that came that way.
	ProxyPrefix = "/onlyoffice"
	// saves is the only part of the Document Server a saved document can be in.
	// Without this an address of "/" once put its welcome page in the place of
	// somebody's document.
	saves = "/cache/"
)

// FetchURL turns the address in a callback into the one to ask. Only the path
// and the query are taken from it; where to connect is up to our settings, so a
// callback cannot send us to another server.
func (c *Client) FetchURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", fmt.Errorf("onlyoffice: unreadable address: %w", err)
	}
	if (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", errors.New("onlyoffice: not a web address")
	}
	base, err := url.Parse(c.InternalURL)
	if err != nil || base.Host == "" {
		return "", errors.New("onlyoffice: the internal address is not set")
	}
	// The path is checked as it is meant and sent as it was written: it carries
	// a signature of the Document Server's.
	meant, written := strings.TrimPrefix(u.Path, ProxyPrefix), strings.TrimPrefix(u.EscapedPath(), ProxyPrefix)
	if !strings.HasPrefix(meant, saves) || path.Clean(meant) != meant {
		return "", fmt.Errorf("onlyoffice: %q is no saved document", u.Path)
	}
	to := base.Scheme + "://" + base.Host + written
	if u.RawQuery != "" {
		to += "?" + u.RawQuery
	}
	return to, nil
}

// Fetch opens the document a callback speaks of, if it is not empty and no
// larger than most bytes. size is how much there is to read: when the connection
// breaks before, reading ends with an error.
func (c *Client) Fetch(ctx context.Context, raw string, most int64) (content io.ReadCloser, size int64, err error) {
	address, err := c.FetchURL(raw)
	if err != nil {
		return nil, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, 0, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, 0, fmt.Errorf("onlyoffice: fetching a saved document: %w", err)
	}
	size = resp.ContentLength
	switch {
	case resp.StatusCode != http.StatusOK:
		err = fmt.Errorf("onlyoffice: a saved document was answered with %d", resp.StatusCode)
	case size <= 0:
		err = errors.New("onlyoffice: a saved document is empty or does not say how large it is")
	case size > most:
		err = errors.New("onlyoffice: a saved document is too large")
	}
	if err != nil {
		resp.Body.Close()
		return nil, 0, err
	}
	return resp.Body, size, nil
}
