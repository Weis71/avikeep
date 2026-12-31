package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// AIConversation is a saved AVIkeep AI conversation. TitleEnc and BodyEnc are
// sealed in the browser; nothing here can read them.
type AIConversation struct {
	ID        uuid.UUID `json:"id"`
	TitleEnc  string    `json:"title_enc"`
	BodyEnc   string    `json:"body_enc,omitempty"`
	SizeBytes int64     `json:"size_bytes"`
	Revision  int       `json:"revision"`
	Pinned    bool      `json:"pinned"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ListAIConversations returns the account's conversations, newest first,
// without their bodies (those are fetched one at a time when opened).
func (d *DB) ListAIConversations(ctx context.Context, user uuid.UUID, limit int) ([]AIConversation, error) {
	return many[AIConversation](ctx, d.Pool, `
		SELECT id, title_enc, '', size_bytes, revision, pinned, created_at, updated_at FROM ai_conversations
		 WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2`, user, limit)
}

// GetAIConversation returns one conversation of the account.
func (d *DB) GetAIConversation(ctx context.Context, id, user uuid.UUID) (*AIConversation, error) {
	return single[AIConversation](ctx, d.Pool, `
		SELECT id, title_enc, body_enc, size_bytes, revision, pinned, created_at, updated_at FROM ai_conversations
		 WHERE id = $1 AND user_id = $2`, id, user)
}

// SaveAIConversation creates (expected == 0) or replaces a conversation and
// returns its new revision.
//
// It is replaced only when the stored revision is still the expected one, so a
// tab with an older copy gets ErrRevisionConflict, with the revision now, and
// does not overwrite newer messages. Conversations count to the person's space
// (ErrQuota). ErrTooMany: the person has most of them.
func (d *DB) SaveAIConversation(ctx context.Context, id, user uuid.UUID, titleEnc, bodyEnc string, expected, most int) (revision int, err error) {
	err = d.tx(ctx, func(tx pgx.Tx) error {
		return withinQuota(ctx, tx, user, func() error {
			var owner uuid.UUID
			err := tx.QueryRow(ctx, `SELECT user_id, revision FROM ai_conversations WHERE id = $1`, id).Scan(&owner, &revision)
			switch {
			case errors.Is(err, pgx.ErrNoRows) && expected == 0:
				var have int
				if err := tx.QueryRow(ctx, `SELECT count(*) FROM ai_conversations WHERE user_id = $1`, user).Scan(&have); err != nil {
					return err
				}
				if have >= most {
					return ErrTooMany
				}
				return tx.QueryRow(ctx, `INSERT INTO ai_conversations (id, user_id, title_enc, body_enc) VALUES ($1, $2, $3, $4) RETURNING revision`,
					id, user, titleEnc, bodyEnc).Scan(&revision)
			case err != nil:
				return notFound(err)
			case owner != user: // not "taken": that would confirm somebody else's id
				return ErrNotFound
			case revision != expected:
				return ErrRevisionConflict
			}
			return tx.QueryRow(ctx, `UPDATE ai_conversations SET title_enc = $2, body_enc = $3, revision = revision + 1, updated_at = now() WHERE id = $1 RETURNING revision`,
				id, titleEnc, bodyEnc).Scan(&revision)
		})
	})
	return revision, err
}

// PatchAIConversation renames or pins without touching the body. A rename
// does not bump the revision: it cannot conflict with a body save, and bumping
// it would make every other open tab's next save fail for no reason.
func (d *DB) PatchAIConversation(ctx context.Context, id, user uuid.UUID, titleEnc *string, pinned *bool) error {
	return one(d.Pool.Exec(ctx, `
		UPDATE ai_conversations SET title_enc = COALESCE($3, title_enc), pinned = COALESCE($4, pinned)
		 WHERE id = $1 AND user_id = $2`, id, user, titleEnc, pinned))
}

// DeleteAIConversation deletes one conversation of the account.
func (d *DB) DeleteAIConversation(ctx context.Context, id, user uuid.UUID) error {
	return one(d.Pool.Exec(ctx, `DELETE FROM ai_conversations WHERE id = $1 AND user_id = $2`, id, user))
}

// TryIncrementAITurns counts one model turn against today's cap, atomically:
// the increment only happens while the count is below limit.
func (d *DB) TryIncrementAITurns(ctx context.Context, userID uuid.UUID, limit int) (used int, allowed bool, err error) {
	err = d.Pool.QueryRow(ctx, `
		INSERT INTO ai_usage_daily (user_id, usage_date, turns)
		VALUES ($1, CURRENT_DATE, 1)
		ON CONFLICT (user_id, usage_date)
		DO UPDATE SET turns = ai_usage_daily.turns + 1
		 WHERE ai_usage_daily.turns < $2
		RETURNING turns`, userID, limit,
	).Scan(&used)
	if errors.Is(err, pgx.ErrNoRows) {
		return limit, false, nil
	}
	if err != nil {
		return 0, false, fmt.Errorf("increment ai turns: %w", err)
	}
	return used, true, nil
}

// AddAITokens records what a turn used. Best effort: a failure here must not
// fail the turn the person already received.
func (d *DB) AddAITokens(ctx context.Context, userID uuid.UUID, input, output int64) error {
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO ai_usage_daily (user_id, usage_date, input_tokens, output_tokens)
		VALUES ($1, CURRENT_DATE, $2, $3)
		ON CONFLICT (user_id, usage_date)
		DO UPDATE SET input_tokens = ai_usage_daily.input_tokens + $2,
		              output_tokens = ai_usage_daily.output_tokens + $3`, userID, input, output)
	return err
}

// RecordAIModelUsage adds one turn to the per-model breakdown. Best effort,
// like AddAITokens. Model and agent are bounded strings from the registry,
// never from the request body.
func (d *DB) RecordAIModelUsage(ctx context.Context, userID uuid.UUID, model, agent string, input, output, cached int64, failed bool) error {
	failedTurns := 0
	if failed {
		failedTurns = 1
	}
	_, err := d.Pool.Exec(ctx, `
		INSERT INTO ai_usage_models (user_id, usage_date, model, agent, turns, failed_turns, input_tokens, output_tokens, cached_tokens)
		VALUES ($1, CURRENT_DATE, $2, $3, 1, $4, $5, $6, $7)
		ON CONFLICT (user_id, usage_date, model, agent)
		DO UPDATE SET turns = ai_usage_models.turns + 1,
		              failed_turns = ai_usage_models.failed_turns + $4,
		              input_tokens = ai_usage_models.input_tokens + $5,
		              output_tokens = ai_usage_models.output_tokens + $6,
		              cached_tokens = ai_usage_models.cached_tokens + $7`,
		userID, model, agent, failedTurns, input, output, cached)
	return err
}

// AIModelUsage is one row of the per-model breakdown.
type AIModelUsage struct {
	Model        string `json:"model"`
	Agent        string `json:"agent"`
	Turns        int    `json:"turns"`
	FailedTurns  int    `json:"failed_turns"`
	InputTokens  int64  `json:"input_tokens"`
	OutputTokens int64  `json:"output_tokens"`
	CachedTokens int64  `json:"cached_tokens"`
}

// AIModelUsageSince sums everybody's usage per model and agent from a day on.
func (d *DB) AIModelUsageSince(ctx context.Context, since time.Time) ([]AIModelUsage, error) {
	return many[AIModelUsage](ctx, d.Pool, `
		SELECT model, agent, sum(turns)::bigint, sum(failed_turns)::bigint, sum(input_tokens)::bigint, sum(output_tokens)::bigint, sum(cached_tokens)::bigint
		  FROM ai_usage_models WHERE usage_date >= $1::date GROUP BY model, agent ORDER BY sum(turns) DESC`, since)
}

// AITurnsToday returns how many turns the account used today.
func (d *DB) AITurnsToday(ctx context.Context, userID uuid.UUID) (int, error) {
	var turns int
	err := d.Pool.QueryRow(ctx,
		`SELECT turns FROM ai_usage_daily WHERE user_id = $1 AND usage_date = CURRENT_DATE`, userID,
	).Scan(&turns)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return turns, err
}
