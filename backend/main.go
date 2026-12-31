// AVIkeep is a private cloud for a company. This program is its server
// (server.go), and the commands for whoever runs one (commands.go).
package main

import (
	"context"
	_ "embed"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"avikeep/internal/config"
)

//go:embed VERSION
var versionFile string

var version = strings.TrimSpace(versionFile)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	context.AfterFunc(ctx, stop) // a second signal ends the program at once

	if len(os.Args) > 1 {
		os.Exit(runCommand(ctx, os.Args[1:], console{os.Stdin, os.Stdout, os.Stderr}))
	}
	cfg, err := config.Load()
	if err == nil {
		err = serve(ctx, cfg, nil)
	}
	if err != nil {
		log.Fatalf("[server] %v", err)
	}
}
