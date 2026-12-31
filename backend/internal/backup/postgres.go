package backup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"time"
)

// PostgreSQL's own programs read and write the database: nothing else knows
// its format as well as they do. They have to be of the server's version or a
// newer one; the image has the one that fits (Dockerfile).

// command prepares one of them. It gets the address of the database through
// its environment, because everybody on the machine can see arguments, and it
// gets nothing else the server knows.
func command(ctx context.Context, address, program string, args ...string) (*exec.Cmd, *tail, error) {
	env, err := connection(address)
	if err != nil {
		return nil, nil, err
	}
	cmd, said := prepare(ctx, program, args...)
	cmd.Env = append(cmd.Env, env...)
	return cmd, said, nil
}

// prepare is command without a database.
func prepare(ctx context.Context, program string, args ...string) (*exec.Cmd, *tail) {
	cmd := exec.CommandContext(ctx, program, args...)
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "LC_ALL=C", "PGAPPNAME=avikeep-" + program}
	cmd.WaitDelay = 10 * time.Second
	said := &tail{}
	cmd.Stderr = said
	return cmd, said
}

// connection puts the address of a database into the variables these programs
// read.
func connection(address string) ([]string, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "postgres" && u.Scheme != "postgresql" {
		return nil, errors.New("the address of the database cannot be read") // without the address: it has the password
	}
	password, _ := u.User.Password()
	out := []string{"PGHOST=" + u.Hostname(), "PGPORT=" + u.Port(), "PGUSER=" + u.User.Username(), "PGPASSWORD=" + password,
		"PGDATABASE=" + strings.TrimPrefix(u.Path, "/")}
	for name, key := range map[string]string{"sslmode": "PGSSLMODE", "sslrootcert": "PGSSLROOTCERT", "sslcert": "PGSSLCERT", "sslkey": "PGSSLKEY"} {
		if v := u.Query().Get(name); v != "" {
			out = append(out, key+"="+v)
		}
	}
	return out, nil
}

// tail keeps the end of what a program says about its problems.
type tail struct{ said []byte }

func (t *tail) Write(p []byte) (int, error) {
	t.said = append(t.said, p...)
	if len(t.said) > 4096 {
		t.said = append(t.said[:0], t.said[len(t.said)-2048:]...)
	}
	return len(p), nil
}

// explain adds to an error what the program said.
func (t *tail) explain(program string, err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, exec.ErrNotFound) {
		return fmt.Errorf("the program %s is not installed", program)
	}
	if said := strings.Join(strings.Fields(string(t.said)), " "); said != "" {
		return fmt.Errorf("%s: %w: %s", program, err, said)
	}
	return fmt.Errorf("%s: %w", program, err)
}

// dump writes the database as it is in the exported snapshot to w.
func dump(ctx context.Context, address, snapshot string, w io.Writer) error {
	cmd, said, err := command(ctx, address, "pg_dump", "--format=custom", "--compress=zstd:3", "--no-owner", "--no-privileges",
		"--lock-wait-timeout=60s", "--snapshot="+snapshot)
	if err != nil {
		return err
	}
	cmd.Stdout = w
	return said.explain("pg_dump", cmd.Run())
}

// check lets pg_restore read a whole dump: every table's data has to be there
// and to unpack. Nothing is written anywhere.
func check(ctx context.Context, r *reader) error {
	cmd, said := prepare(ctx, "pg_restore", "--file=/dev/null")
	cmd.Stdin = r
	err := cmd.Run()
	if r.err != nil && !errors.Is(r.err, io.EOF) {
		return r.err // the cause; what pg_restore says about it is a consequence
	}
	if err != nil {
		return said.explain("pg_restore", err)
	}
	return r.drain()
}

// load replaces the database with what a dump contains, and runs after in the
// same transaction: all of it happens, or nothing.
func load(ctx context.Context, address string, r *reader, after string) error {
	unpack, unpackSaid, err := command(ctx, address, "pg_restore", "--no-owner", "--no-privileges", "--file=-")
	if err != nil {
		return err
	}
	run, runSaid, err := command(ctx, address, "psql", "--no-psqlrc", "--quiet", "--set=ON_ERROR_STOP=1", "--output=/dev/null")
	if err != nil {
		return err
	}
	unpack.Stdin = r
	script, err := unpack.StdoutPipe()
	if err != nil {
		return err
	}
	in, err := run.StdinPipe()
	if err != nil {
		return err
	}
	if err := unpack.Start(); err != nil {
		return unpackSaid.explain("pg_restore", err)
	}
	if err := run.Start(); err != nil {
		_ = unpack.Process.Kill()
		_ = unpack.Wait()
		return runSaid.explain("psql", err)
	}
	// Until COMMIT is sent, everything that goes wrong leaves the database as
	// it was: a session that ends takes its transaction with it.
	copied := func() error {
		if _, err := io.WriteString(in, "BEGIN;\nDROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public AUTHORIZATION pg_database_owner;\n"); err != nil {
			return err
		}
		_, err := io.Copy(in, script)
		return err
	}()
	if copied != nil {
		_ = unpack.Process.Kill() // psql is gone, nobody reads what it unpacks
	}
	unpacked := unpack.Wait()
	switch {
	case r.err != nil && !errors.Is(r.err, io.EOF):
		err = r.err
	case copied == nil && unpacked != nil:
		err = unpackSaid.explain("pg_restore", unpacked)
	case copied == nil:
		err = r.drain()
	}
	if err != nil {
		_ = run.Process.Kill()
		_ = run.Wait()
		return err
	}
	if copied == nil {
		_, copied = io.Copy(in, bytes.NewReader([]byte("\n;\n"+after+"\nCOMMIT;\n")))
	}
	_ = in.Close()
	if err := run.Wait(); err != nil {
		return runSaid.explain("psql", err)
	}
	if copied != nil {
		return fmt.Errorf("psql: %w", copied)
	}
	return nil
}
