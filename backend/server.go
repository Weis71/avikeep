package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"avikeep/internal/ai/gateway"
	"avikeep/internal/api"
	"avikeep/internal/backup"
	"avikeep/internal/blob"
	"avikeep/internal/config"
	"avikeep/internal/db"
	"avikeep/internal/email"
	"avikeep/internal/keyring"
	"avikeep/internal/monitor"
	"avikeep/internal/passkeys"
	"avikeep/internal/security"
	"avikeep/internal/servicestatus"
	"avikeep/internal/setup"
	"avikeep/internal/storage"
	"avikeep/migrations"
)

// base is what the server and its commands both work with.
type base struct {
	cfg     *config.Config
	db      *db.DB
	objects storage.Store
	blobs   *blob.Store
}

// open connects to the database and opens the storage. name is how the
// connections are called in the database. generate allows a missing key file to
// be made (development only).
func open(ctx context.Context, cfg *config.Config, name string, generate bool) (*base, error) {
	ring, src, err := keyring.Load(cfg.ServerKeys, cfg.ServerKeysPath, generate)
	if err != nil {
		return nil, fmt.Errorf("the server's keys: %w", err)
	}
	if src.Generated {
		log.Printf("[keys] made a server key in %s; without that file nothing this server stores can be read", src.Where)
	}
	d, err := db.Connect(ctx, cfg.DBConnString()+"&application_name="+name, ring)
	if err != nil {
		return nil, err
	}
	objects, err := storage.Open(storage.Config(cfg.Storage))
	if err != nil {
		d.Close()
		return nil, fmt.Errorf("the place for files: %w", err)
	}
	return &base{cfg: cfg, db: d, objects: objects, blobs: blob.NewStore(objects, ring)}, nil
}

// place opens the place for backups.
func (b *base) place() (storage.Store, error) { return storage.Open(storage.Config(b.cfg.Backup)) }

// backups makes and reads them. raise tells about what is wrong.
func (b *base) backups(raise func(context.Context, db.AlertEvent)) *backup.Service {
	return backup.New(backup.Options{DB: b.db, Blobs: b.blobs, Place: b.place, Database: b.cfg.DBConnString(), Version: version, Raise: raise})
}

// handler puts together what answers requests.
func (b *base) handler(gate *setup.Gate, where *places) (*api.Handler, error) {
	h := &api.Handler{
		Config: b.cfg, DB: b.db, Blobs: b.blobs, Version: version, Started: time.Now(), Setup: gate,
		Mail:     email.New(b.cfg.Mail, !b.cfg.Production()),
		Guard:    security.NewLoginGuard(b.db),
		Room:     func(size int64) bool { return storage.HasRoom(b.objects, size) },
		Load:     monitor.NewSampler(b.disk()),
		Requests: monitor.NewRequestTracker(),
		Models:   gateway.NewHolder(),
		Where:    where.of, PlacesFile: where.file.Loaded(), SettingsChanged: where.set,
	}
	h.Backups = b.backups(h.Raise)
	h.Status = servicestatus.New(statusChecks(b.cfg, b.db, b.objects), b.recorder(h.Raise), 5*time.Minute, 15*time.Second)
	var err error
	switch h.Passkeys, err = passkeys.New(b.cfg); {
	case errors.Is(err, passkeys.ErrNeedsHostName):
		log.Printf("[server] passkeys are not offered: %v", err)
	case err != nil:
		return nil, fmt.Errorf("passkeys: %w", err)
	}
	return h, nil
}

// patience is how long requests that are under way may still take when the
// server stops.
var patience = 10 * time.Second

// serve runs the server until ctx ends. ready, if given, hears where it
// listens.
func serve(ctx context.Context, cfg *config.Config, ready func(net.Addr)) error {
	started := time.Now()
	if cfg.Production() {
		gin.SetMode(gin.ReleaseMode)
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()

	b, err := open(ctx, cfg, db.AppName, cfg.GenerateServerKeys)
	if err != nil {
		return err
	}
	defer b.db.Close()
	if err := b.prepare(ctx); err != nil {
		return err
	}
	gate, err := b.setUp(ctx)
	if err != nil {
		return err
	}
	where := newPlaces(cfg.GeoIPDBPath)
	defer where.close()
	h, err := b.handler(gate, where)
	if err != nil {
		return err
	}
	routes, err := h.Routes()
	if err != nil {
		return err
	}
	l, err := net.Listen("tcp", ":"+cfg.Port)
	if err != nil {
		return err
	}

	var background sync.WaitGroup
	background.Go(func() { h.WatchAccess(ctx) })
	background.Go(func() { h.Status.Loop(ctx, 30*time.Second, 95*24*time.Hour) })
	background.Go(func() { h.Load.Run(2*time.Second, ctx.Done()) })
	background.Go(func() { b.offerModels(ctx, h.Models) })
	for _, j := range b.jobs(h, where) {
		background.Go(func() { j.repeat(ctx) })
	}

	srv := &http.Server{
		Handler:           routes,
		ReadHeaderTimeout: 10 * time.Second,
		// The body and the answer have times of their own (middleware/bodies.go).
		WriteTimeout:   10 * time.Minute,
		IdleTimeout:    2 * time.Minute,
		MaxHeaderBytes: 64 << 10,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(l) }()
	log.Printf("[server] AVIkeep %s is ready after %s, on %s; mail: %s", version, time.Since(started).Round(time.Millisecond), l.Addr(), h.Mail.How())
	if ready != nil {
		ready(l.Addr())
	}

	select {
	case err = <-failed:
		stop()
	case <-ctx.Done():
		log.Print("[server] stopping")
	}
	// All of this together has to fit into the 30 seconds that Docker gives it
	// (stop_grace_period in the compose files).
	ending, cancel := context.WithTimeout(context.Background(), patience)
	defer cancel()
	if srv.Shutdown(ending) != nil {
		log.Print("[server] requests that took longer were cut off")
		_ = srv.Close()
	}
	h.Backups.Close()
	background.Wait()
	h.Mail.Close(5 * time.Second)
	log.Print("[server] stopped")
	return err
}

// prepare makes the database and the storage fit this version, or says why the
// server must not run.
func (b *base) prepare(ctx context.Context) error {
	mode, err := db.ParseMigrateMode(b.cfg.DBMigrate)
	if err != nil {
		return err
	}
	bringing, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()
	applied, err := db.Migrate(bringing, b.db.Pool, migrations.FS, mode)
	if err != nil {
		return err
	}
	if len(applied) > 0 {
		log.Printf("[migrate] the database was brought to %s", applied[len(applied)-1])
	} else {
		log.Print("[migrate] the database is up to date")
	}
	name, err := b.db.UnfinishedRestore(ctx)
	if err != nil {
		return err
	}
	if name != "" {
		return fmt.Errorf("the backup %s has not been restored completely; finish it with: avikeep restore", name)
	}
	if err := b.db.AdoptServerKeys(ctx); err != nil {
		return err
	}
	looking, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := b.objects.Check(looking); err != nil {
		return fmt.Errorf("the place for files (%s) does not work: %w", b.objects.Name(), err)
	}
	// Whatever counts as running was interrupted.
	return b.db.EndInterruptedBackups(ctx)
}

// setUp prints the code that opens the setup page of a server without accounts.
// It is kept in memory only, and there is no other way to make the first
// account; the ones after it are made by an administrator.
func (b *base) setUp(ctx context.Context) (*setup.Gate, error) {
	gate := &setup.Gate{}
	used, err := b.db.HasAnyUser(ctx)
	if err != nil {
		return nil, err // a server that does not know must not offer its setup page
	}
	if used {
		log.Print("[setup] this server is set up (it has accounts); the setup page is closed")
		return gate, nil
	}
	code := setup.NewCode()
	gate.Open(code)
	rule := strings.Repeat("═", 66)
	for _, line := range []string{
		rule,
		" This server has no owner yet.",
		" Open " + b.cfg.FrontendOrigin + "/setup and enter this one-time code:",
		"",
		"     Setup code: " + code, // scripts/install.sh looks for this line
		"",
		" It works until that account exists. Every restart",
		" makes a new one, until then.",
		"",
		" To restore a backup instead, stop the server and run",
		" avikeep restore (SELF-HOSTING.md).",
		rule,
	} {
		log.Printf("[setup] %s", line)
	}
	return gate, nil
}

// disk is a path on the disk that Administration shows the room of.
func (b *base) disk() string {
	if b.cfg.Storage.Path != "" {
		return b.cfg.Storage.Path
	}
	return "/"
}

// offerModels asks every configured AI service for its models. That goes over
// the network, so it does not hold up the start; until then the list is empty.
func (b *base) offerModels(ctx context.Context, models *gateway.Holder) {
	c := b.cfg
	r := gateway.Build(ctx, gateway.BuildOptions{
		AnthropicKey: c.AnthropicAPIKey, AnthropicModels: gateway.SplitList(c.AnthropicModels), AnthropicBaseURL: c.AnthropicBaseURL,
		XWorkModel: c.XWorkModel, XWorkEffort: gateway.Effort(c.XWorkEffort), XWorkMaxTokens: c.XWorkMaxTokens,
		OpenAIKey: c.OpenAIAPIKey, OpenAIBaseURL: c.OpenAIBaseURL, OpenAIModels: gateway.SplitList(c.OpenAIModels),
		GeminiKey: c.GeminiAPIKey, GeminiModels: gateway.SplitList(c.GeminiModels),
		LocalBaseURL: c.OllamaBaseURL, LocalModels: gateway.SplitList(c.AILocalModels),
	})
	models.Set(r)
	names := []string{}
	for _, m := range r.Models() {
		names = append(names, m.ID)
	}
	log.Printf("[ai-gateway] ready: %d model(s) %v", len(names), names)
}
