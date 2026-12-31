package email

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

// smtpWay sends through a mail server.
type smtpWay struct {
	host               string
	port               int
	username, password string
	security           string // "starttls", "tls" or "none"
	tls                *tls.Config
}

func (w *smtpWay) name() string { return "SMTP, " + w.host }

func (w *smtpWay) send(ctx context.Context, from mail.Address, to string, m Message) error {
	raw, err := compose(from, to, m, time.Now())
	if err != nil {
		return err
	}
	conn, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", net.JoinHostPort(w.host, strconv.Itoa(w.port)))
	if err != nil {
		return err
	}
	defer conn.Close()
	if end, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(end)
	}
	secure := &tls.Config{MinVersion: tls.VersionTLS12}
	if w.tls != nil {
		secure = w.tls.Clone()
	}
	secure.ServerName = w.host
	if w.security == "tls" {
		conn = tls.Client(conn, secure)
	}

	c, err := smtp.NewClient(conn, w.host)
	if err != nil {
		return err
	}
	defer c.Close()
	if err := c.Hello(domainOf(from.Address)); err != nil {
		return err
	}
	if w.security == "starttls" {
		// Never without it: somebody on the way could have hidden the offer to
		// read the password and the message.
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return errors.New("the mail server does not offer STARTTLS; use SMTP_SECURITY=tls (usually port 465)")
		}
		if err := c.StartTLS(secure); err != nil {
			return err
		}
	}
	if w.username != "" {
		if err := c.Auth(w.auth(c)); err != nil {
			return fmt.Errorf("the mail server refused the sign-in: %w", err)
		}
	}
	if err := c.Mail(from.Address); err != nil {
		return err
	}
	if err := c.Rcpt(to); err != nil {
		return err
	}
	body, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := body.Write(raw); err != nil {
		return err
	}
	if err := body.Close(); err != nil {
		return err
	}
	// It has the message now; an error while saying goodbye changes nothing.
	_ = c.Quit()
	return nil
}

// auth is PLAIN, or LOGIN for servers that know only that.
func (w *smtpWay) auth(c *smtp.Client) smtp.Auth {
	if _, offered := c.Extension("AUTH"); strings.Contains(" "+strings.ToUpper(offered)+" ", " LOGIN ") &&
		!strings.Contains(" "+strings.ToUpper(offered)+" ", " PLAIN ") {
		return &loginAuth{username: w.username, password: w.password}
	}
	return smtp.PlainAuth("", w.username, w.password, w.host)
}

type loginAuth struct{ username, password string }

func (a *loginAuth) Start(server *smtp.ServerInfo) (string, []byte, error) {
	if !server.TLS {
		return "", nil, errors.New("the connection is not encrypted")
	}
	return "LOGIN", nil, nil
}

func (a *loginAuth) Next(asked []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	switch strings.ToLower(strings.TrimSpace(string(asked))) {
	case "username:":
		return []byte(a.username), nil
	case "password:":
		return []byte(a.password), nil
	}
	return nil, errors.New("the mail server asked for something unknown")
}

// compose writes the message with its headers.
func compose(from mail.Address, to string, m Message, now time.Time) ([]byte, error) {
	var b bytes.Buffer
	id := make([]byte, 16)
	_, _ = rand.Read(id)
	for _, h := range [][2]string{
		{"From", from.String()},
		{"To", (&mail.Address{Address: to}).String()},
		{"Subject", mime.QEncoding.Encode("utf-8", m.Subject)},
		{"Date", now.Format(time.RFC1123Z)},
		{"Message-ID", "<" + hex.EncodeToString(id) + "@" + domainOf(from.Address) + ">"},
		{"MIME-Version", "1.0"},
		{"Content-Type", "text/plain; charset=utf-8"},
		{"Content-Transfer-Encoding", "quoted-printable"},
		{"Auto-Submitted", "auto-generated"}, // no out-of-office answers
	} {
		if strings.ContainsAny(h[1], "\r\n") {
			return nil, fmt.Errorf("the %s has a line break", h[0])
		}
		fmt.Fprintf(&b, "%s: %s\r\n", h[0], h[1])
	}
	b.WriteString("\r\n")
	q := quotedprintable.NewWriter(&b)
	if _, err := q.Write([]byte(m.Text)); err != nil {
		return nil, err
	}
	if err := q.Close(); err != nil {
		return nil, err
	}
	b.WriteString("\r\n")
	return b.Bytes(), nil
}

func domainOf(address string) string {
	if _, domain, ok := strings.Cut(address, "@"); ok && domain != "" {
		return domain
	}
	return "localhost"
}
