package email

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"strings"
	"sync"
	"testing"
	"time"

	"avikeep/internal/config"
)

// mailServer is a small SMTP server. It writes down what it is told.
type mailServer struct {
	addr  *net.TCPAddr
	roots *x509.CertPool

	mu    sync.Mutex
	heard []string // commands, "TLS " in front of those over TLS
	mail  string
}

func newMailServer(t *testing.T, implicit bool, offers ...string) *mailServer {
	t.Helper()
	// The certificate is for example.com and 127.0.0.1.
	https := httptest.NewTLSServer(http.NotFoundHandler())
	t.Cleanup(https.Close)
	s := &mailServer{roots: x509.NewCertPool()}
	s.roots.AddCert(https.Certificate())
	cfg := &tls.Config{Certificates: https.TLS.Certificates}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	s.addr = l.Addr().(*net.TCPAddr)
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			go s.talk(conn, cfg, implicit, offers)
		}
	}()
	return s
}

func (s *mailServer) talk(conn net.Conn, cfg *tls.Config, secure bool, offers []string) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	if secure {
		conn = tls.Server(conn, cfg)
	}
	r := bufio.NewReader(conn)
	say := func(text string) { fmt.Fprint(conn, text+"\r\n") }
	say("220 ready")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		s.mu.Lock()
		if secure {
			s.heard = append(s.heard, "TLS "+line)
		} else {
			s.heard = append(s.heard, line)
		}
		s.mu.Unlock()
		switch verb, _, _ := strings.Cut(line, " "); verb {
		case "EHLO":
			say("250-mail.example.com")
			for _, o := range offers {
				if o != "STARTTLS" || !secure {
					say("250-" + o)
				}
			}
			say("250 OK")
		case "STARTTLS":
			say("220 go on")
			conn, secure = tls.Server(conn, cfg), true
			r = bufio.NewReader(conn)
		case "AUTH":
			if line == "AUTH LOGIN" {
				say("334 " + base64.StdEncoding.EncodeToString([]byte("Username:")))
				user, _ := r.ReadString('\n')
				say("334 " + base64.StdEncoding.EncodeToString([]byte("Password:")))
				pass, _ := r.ReadString('\n')
				s.mu.Lock()
				s.heard = append(s.heard, strings.TrimSpace(user)+"/"+strings.TrimSpace(pass))
				s.mu.Unlock()
			}
			say("235 welcome")
		case "DATA":
			say("354 go on")
			var body strings.Builder
			for {
				l, err := r.ReadString('\n')
				if err != nil || l == ".\r\n" {
					break
				}
				body.WriteString(strings.TrimPrefix(l, "."))
			}
			s.mu.Lock()
			s.mail = body.String()
			s.mu.Unlock()
			say("250 taken")
		case "QUIT":
			say("221 bye")
			return
		default:
			say("250 OK")
		}
	}
}

func (s *mailServer) said() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return strings.Join(s.heard, "\n")
}

// sender uses the server under the name its certificate is for.
func (s *mailServer) sender(security string, trusted bool) *Sender {
	e := New(config.Mail{FromAddress: "cloud@example.org", FromName: "Ärger & Söhne", SMTPHost: "127.0.0.1", SMTPPort: s.addr.Port,
		SMTPUsername: "cloud", SMTPPassword: "p4ss w0rd", SMTPSecurity: security}, false)
	if trusted {
		e.way.(*smtpWay).tls = &tls.Config{RootCAs: s.roots}
	}
	return e
}

var example = AccountChange("mia@example.com", "Mía", "Your password was changed.",
	Device{IP: "203.0.113.9", Location: "Málaga, Spain", UserAgent: "Firefox"}, time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC))

func TestSMTP(t *testing.T) {
	for _, c := range []struct {
		security string
		implicit bool
		offers   []string
		login    string
	}{
		{"starttls", false, []string{"STARTTLS", "AUTH PLAIN LOGIN"}, "TLS AUTH PLAIN"},
		{"starttls", false, []string{"STARTTLS", "AUTH LOGIN"}, base64.StdEncoding.EncodeToString([]byte("cloud")) + "/" + base64.StdEncoding.EncodeToString([]byte("p4ss w0rd"))},
		{"tls", true, []string{"AUTH PLAIN"}, "TLS AUTH PLAIN"},
	} {
		s := newMailServer(t, c.implicit, c.offers...)
		if err := s.sender(c.security, true).Send(context.Background(), example); err != nil {
			t.Fatalf("%s: %v", c.security, err)
		}
		heard := s.said()
		if !strings.Contains(heard, c.login) || !strings.Contains(heard, "TLS MAIL FROM:<cloud@example.org>") || !strings.Contains(heard, "TLS RCPT TO:<mia@example.com>") {
			t.Fatalf("%s: the server heard\n%s", c.security, heard)
		}
		got, err := mail.ReadMessage(strings.NewReader(s.mail))
		if err != nil {
			t.Fatalf("%v in\n%s", err, s.mail)
		}
		from, err := mail.ParseAddress(got.Header.Get("From"))
		if err != nil || from.Name != "Ärger & Söhne" || from.Address != "cloud@example.org" {
			t.Errorf("From %v, %v", from, err)
		}
		if subject, err := new(mime.WordDecoder).DecodeHeader(got.Header.Get("Subject")); err != nil || subject != example.Subject {
			t.Errorf("Subject %q, %v", subject, err)
		}
		if when, err := got.Header.Date(); err != nil || time.Since(when) > time.Minute {
			t.Errorf("Date %v, %v", when, err)
		}
		if !strings.HasSuffix(got.Header.Get("Message-ID"), "@example.org>") {
			t.Errorf("Message-ID %q", got.Header.Get("Message-ID"))
		}
		body, err := io.ReadAll(quotedprintable.NewReader(got.Body))
		if err != nil || strings.TrimSpace(strings.ReplaceAll(string(body), "\r\n", "\n")) != strings.TrimSpace(example.Text) {
			t.Errorf("the text changed on the way (%v):\n%s", err, body)
		}
	}
}

// Whoever sits between the two servers must not get the password or the
// message, whatever they do to the connection.
func TestSMTPNeverFallsBackToPlainText(t *testing.T) {
	// The offer of STARTTLS was taken out on the way.
	s := newMailServer(t, false, "AUTH PLAIN")
	if err := s.sender("starttls", true).Send(context.Background(), example); err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Fatalf("sent without encryption: %v", err)
	}
	// Somebody else's certificate.
	other := newMailServer(t, false, "STARTTLS", "AUTH PLAIN")
	if err := other.sender("starttls", false).Send(context.Background(), example); err == nil {
		t.Fatal("sent to a server with an unknown certificate")
	}
	for _, heard := range []string{s.said(), other.said()} {
		if strings.Contains(heard, "AUTH") || strings.Contains(heard, "MAIL") {
			t.Fatalf("said too much:\n%s", heard)
		}
	}
}

func TestAddressesCannotAddHeaders(t *testing.T) {
	s := newMailServer(t, true, "AUTH PLAIN")
	for _, to := range []string{"mia@example.com\r\nBcc: all@example.com", "mia@example.com>\r\nRCPT TO:<x@example.com", "", "mia"} {
		m := example
		m.To = to
		if err := s.sender("tls", true).Send(context.Background(), m); err == nil {
			t.Errorf("%q was accepted", to)
		}
	}
	m := example
	m.Subject = "Hello\r\nBcc: all@example.com"
	raw, err := compose(mail.Address{Address: "a@example.org"}, "mia@example.com", m, time.Now())
	if err == nil && strings.Contains(string(raw), "\nBcc:") {
		t.Error("a subject added a header")
	}
}

func TestResend(t *testing.T) {
	var got struct {
		From, Subject, Text string
		To                  []string
	}
	status := http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer re_key" {
			t.Errorf("Authorization %q", r.Header.Get("Authorization"))
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"message":"domain not verified"}`))
	}))
	defer srv.Close()
	s := New(config.Mail{FromAddress: "cloud@example.org", FromName: "AVIkeep", ResendAPIKey: "re_key"}, false)
	s.way.(*resendWay).url = srv.URL
	if err := s.Send(context.Background(), example); err != nil {
		t.Fatal(err)
	}
	if got.From != `"AVIkeep" <cloud@example.org>` || len(got.To) != 1 || got.To[0] != "mia@example.com" || got.Subject != example.Subject || got.Text != example.Text {
		t.Errorf("sent %+v", got)
	}
	status = http.StatusForbidden
	if err := s.Send(context.Background(), example); err == nil || !strings.Contains(err.Error(), "domain not verified") {
		t.Errorf("a refusal was hidden: %v", err)
	}
}

func TestWithoutMail(t *testing.T) {
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(io.Discard)
	m := AddressCode("mia@example.com", "493027")
	s := New(config.Mail{}, false)
	if err := s.Send(context.Background(), m); err != nil || s.Delivers() {
		t.Fatalf("%v, delivers %v", err, s.Delivers())
	}
	if strings.Contains(out.String(), "493027") || !strings.Contains(out.String(), "not sent") {
		t.Errorf("a real server's log: %s", out.String())
	}
	out.Reset()
	if err := New(config.Mail{}, true).Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "[EMAIL-DEV] To: mia@example.com") || !strings.Contains(out.String(), "493027") {
		t.Errorf("a developer's log: %s", out.String())
	}
}

// flaky fails a number of times before it works.
type flaky struct {
	mu    sync.Mutex
	fails int
	tries int
	done  chan struct{}
}

func (f *flaky) tried() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.tries
}

func (f *flaky) name() string { return "flaky" }
func (f *flaky) send(context.Context, mail.Address, string, Message) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.tries++
	if f.tries <= f.fails {
		return fmt.Errorf("try %d failed", f.tries)
	}
	close(f.done)
	return nil
}

func TestNoticesAreTriedAgain(t *testing.T) {
	w := &flaky{fails: 2, done: make(chan struct{})}
	s := New(config.Mail{}, false)
	s.way, s.pauses = w, []time.Duration{0, time.Millisecond, time.Millisecond}
	s.Queue(example)
	select {
	case <-w.done:
	case <-time.After(5 * time.Second):
		t.Fatalf("not delivered after %d tries", w.tries)
	}
}

// A notice that is waiting for its next try does not get lost when the server
// stops: it is tried once more, at once.
func TestTheServerStops(t *testing.T) {
	const most = 5 * time.Second
	waiting := func(fails int) (*Sender, *flaky) {
		w := &flaky{fails: fails, done: make(chan struct{})}
		s := New(config.Mail{}, false)
		s.way, s.pauses = w, []time.Duration{0, time.Hour, time.Hour}
		s.Queue(example)
		for start := time.Now(); time.Since(start) < most; time.Sleep(time.Millisecond) {
			if w.tried() == 1 {
				return s, w
			}
		}
		t.Fatal("the first try did not happen")
		return nil, nil
	}
	s, w := waiting(1)
	start := time.Now()
	s.Close(most)
	select {
	case <-w.done:
	default:
		t.Error("the message was not sent")
	}
	s.Queue(example) // too late: nobody would wait for it
	s.Close(most)
	if n := w.tried(); n != 2 {
		t.Errorf("%d tries, want 2", n)
	}

	s, w = waiting(100)
	s.Close(most)
	if n := w.tried(); n != 2 {
		t.Errorf("with mail that does not work: %d tries, want 2", n)
	}
	if took := time.Since(start); took > most {
		t.Errorf("stopping took %s", took)
	}

	// Something that hangs does not keep the server from stopping.
	s = To(func(Message) { time.Sleep(time.Second) })
	s.Queue(example)
	start = time.Now()
	s.Close(50 * time.Millisecond)
	if took := time.Since(start); took > 700*time.Millisecond {
		t.Errorf("a message that hangs kept the server for %s", took)
	}
}
