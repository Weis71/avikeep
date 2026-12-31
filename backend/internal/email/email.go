// Package email sends the few messages the server has for people: a code for a
// new address, and notices when something about an account changed.
//
// Mail goes through any SMTP server or through Resend (config.Mail). Without
// either nothing is sent; the app shows every notice as well, and an
// administrator can change an address without a code.
package email

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"sync"
	"time"

	"avikeep/internal/config"
)

// Message is one message as plain text.
type Message struct {
	To      string
	Subject string
	Text    string
}

// Sender delivers messages.
type Sender struct {
	from    mail.Address
	way     way // nil: mail is not set up
	verbose bool
	slots   chan struct{}
	pauses  []time.Duration

	closing chan struct{}
	mu      sync.Mutex
	closed  bool
	open    sync.WaitGroup // messages that are not delivered yet
}

// way is one way for a message to leave the server.
type way interface {
	send(ctx context.Context, from mail.Address, to string, m Message) error
	name() string
}

// New returns a sender for the settings. In development without mail, whole
// messages are written to the log, so that codes can be tried out. In
// production the log says only that a message was not sent: it is not a place
// for codes.
func New(cfg config.Mail, development bool) *Sender {
	s := &Sender{
		from:    mail.Address{Name: cfg.FromName, Address: cfg.FromAddress},
		verbose: development,
		slots:   make(chan struct{}, 4),
		pauses:  []time.Duration{0, time.Minute, 10 * time.Minute},
		closing: make(chan struct{}),
	}
	switch {
	case cfg.SMTPHost != "":
		s.way = &smtpWay{host: cfg.SMTPHost, port: cfg.SMTPPort, username: cfg.SMTPUsername, password: cfg.SMTPPassword, security: cfg.SMTPSecurity}
	case cfg.ResendAPIKey != "":
		s.way = &resendWay{key: cfg.ResendAPIKey, url: resendURL, client: &http.Client{Timeout: 15 * time.Second}}
	}
	return s
}

// To returns a sender that hands every message to f, for tests.
func To(f func(Message)) *Sender {
	return &Sender{way: funcWay(f), slots: make(chan struct{}, 4), pauses: []time.Duration{0}, closing: make(chan struct{})}
}

type funcWay func(Message)

func (funcWay) name() string { return "a function" }
func (f funcWay) send(_ context.Context, _ mail.Address, _ string, m Message) error {
	f(m)
	return nil
}

// Delivers reports whether messages reach people.
func (s *Sender) Delivers() bool { return s.way != nil }

// How says where mail goes, for the log and for Administration.
func (s *Sender) How() string {
	if s.way == nil {
		return "not set up"
	}
	return s.way.name()
}

// Send delivers one message now, or says why not.
func (s *Sender) Send(ctx context.Context, m Message) error {
	to, err := mail.ParseAddress(m.To)
	if err != nil || strings.ContainsAny(m.To, "\r\n") {
		return errors.New("email: not an address")
	}
	if s.way == nil {
		if s.verbose {
			log.Printf("[EMAIL-DEV] To: %s | Subject: %s\n%s", to.Address, m.Subject, m.Text)
		} else {
			log.Printf("[email] Mail is not set up; not sent to %s: %s", to.Address, m.Subject)
		}
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := s.way.send(ctx, s.from, to.Address, m); err != nil {
		return fmt.Errorf("email: %w", err)
	}
	return nil
}

// Queue delivers a notice in the background and tries again when that fails.
// Nobody waits for it, and nothing depends on it arriving.
func (s *Sender) Queue(m Message) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		log.Printf("[email] Not sent, the server is stopping: %q", m.Subject)
		return
	}
	s.open.Go(func() {
		var err error
		last := false
		for _, pause := range s.pauses {
			select {
			case <-time.After(pause):
			case <-s.closing:
				last = true
			}
			s.slots <- struct{}{} // a few at a time
			err = s.Send(context.Background(), m)
			<-s.slots
			if err == nil {
				return
			}
			if last {
				break
			}
		}
		log.Printf("[email] Gave up on %q: %v", m.Subject, err)
	})
}

// Close tries what is still waiting one last time. It returns when everything
// is sent or given up, or when the time is over.
func (s *Sender) Close(wait time.Duration) {
	s.mu.Lock()
	if !s.closed {
		s.closed = true
		close(s.closing)
	}
	s.mu.Unlock()
	done := make(chan struct{})
	go func() { s.open.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(wait):
		log.Print("[email] The server is stopping; some messages were not sent")
	}
}

const resendURL = "https://api.resend.com/emails"

// resendWay sends through Resend's HTTP API (https://resend.com/docs).
type resendWay struct {
	key    string
	url    string
	client *http.Client
}

func (w *resendWay) name() string { return "Resend" }

func (w *resendWay) send(ctx context.Context, from mail.Address, to string, m Message) error {
	body, err := json.Marshal(map[string]any{"from": from.String(), "to": []string{to}, "subject": m.Subject, "text": m.Text})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, w.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+w.key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := w.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	answer, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("Resend answered %d: %s", resp.StatusCode, bytes.TrimSpace(answer))
	}
	return nil
}
