package db

import (
	"context"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
)

// accessChannel is where the triggers in 001_init.sql announce everything
// that can end somebody's access.
const accessChannel = "avikeep_access"

// ListenAccessChanges calls fn with each of these messages until ctx ends, so
// a server can close a connection the moment access changes, whichever server
// made the change. It holds a connection of its own. When that breaks, it
// connects again and calls fn("*"): what happened meanwhile was not delivered,
// so everything has to be looked at again.
func (d *DB) ListenAccessChanges(ctx context.Context, fn func(payload string)) {
	wait := time.Second
	for ctx.Err() == nil {
		conn, err := pgx.ConnectConfig(ctx, d.Pool.Config().ConnConfig.Copy())
		if err == nil {
			if _, err = conn.Exec(ctx, "LISTEN "+accessChannel); err != nil {
				_ = conn.Close(context.Background())
			}
		}
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("[realtime] not listening for changes of access: %v (next try in %s)", err, wait)
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			wait = min(wait*2, 30*time.Second)
			continue
		}
		wait = time.Second
		fn("*")
		for {
			n, err := conn.WaitForNotification(ctx)
			if err != nil {
				_ = conn.Close(context.Background())
				if ctx.Err() == nil {
					log.Printf("[realtime] lost the connection that listens for changes of access: %v", err)
				}
				break
			}
			fn(n.Payload)
		}
	}
}
