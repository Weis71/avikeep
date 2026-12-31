package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"avikeep/internal/ai/gateway"
	"avikeep/internal/ai/knowledge"
	"avikeep/internal/db"
	"avikeep/internal/middleware"
)

// ─── AVIkeep AI ─────────────────────────────────────────────────────────────
//
// The conversation and every tool live in the browser (package gateway says
// why). The server checks one turn, adds the key of the AI service and passes
// the answer on as it is written, one JSON value per line. It stores nothing
// and writes no content to the log.
//
// A model is never replaced by another one: people agree to share a document
// with one company, and with nobody else.

const (
	aiTurnMost = 30 * time.Minute
	aiRetry    = 700 * time.Millisecond

	// aiCompany is why an agent is not there when the company keeps its content
	// away from other companies' AI. The others are in package gateway.
	aiCompany = "company_policy"
)

// aiModels — GET /api/ai/models: what can be picked, and today's use.
func (h *Handler) aiModels(c *gin.Context) {
	used, err := h.DB.AITurnsToday(c, middleware.UserID(c))
	if err != nil {
		h.fail(c, "loading today's use of AI", err)
		return
	}
	there := h.Models.Get()
	models, agents := there.Models(), there.Agents()
	if !middleware.Signed(c).Company.Policy.ThirdPartyAI {
		own := models[:0:0]
		for _, m := range models {
			if m.Local {
				own = append(own, m)
			}
		}
		models = own
		for i := range agents {
			agents[i].Available, agents[i].Reason = false, aiCompany
		}
	}
	c.JSON(http.StatusOK, gin.H{"models": list(models), "agents": list(agents), "daily_limit": h.Config.AIDailyTurns, "used_today": used})
}

// ── One turn at a time ──────────────────────────────────────────────────────

// turns counts the answers that are being written for each person.
type turns struct {
	sync.Mutex
	of map[uuid.UUID]int
}

// aiTurn lets a person have only so many answers written at the same time. An
// agent takes one turn after the other, so nobody meets this by using the app;
// it keeps one stuck page from holding many connections, and many large
// requests, at once. It comes before the request is read.
func (h *Handler) aiTurn(c *gin.Context) {
	who := middleware.UserID(c)
	h.turns.Lock()
	if h.turns.of == nil {
		h.turns.of = map[uuid.UUID]int{}
	}
	free := h.turns.of[who] < max(1, h.Config.AIMaxConcurrentTurns)
	if free {
		h.turns.of[who]++
	}
	h.turns.Unlock()
	if !free {
		refuse(c, http.StatusTooManyRequests, "AI_BUSY", "another answer is still being written for you")
		return
	}
	defer func() {
		h.turns.Lock()
		defer h.turns.Unlock()
		if h.turns.of[who]--; h.turns.of[who] <= 0 {
			delete(h.turns.of, who)
		}
	}()
	c.Next()
}

// ── The turn ────────────────────────────────────────────────────────────────

// aiChat — POST /api/ai/chat.
func (h *Handler) aiChat(c *gin.Context) {
	var req aiRequest
	if !read(c, &req) {
		return
	}
	provider, model, agent, ok := h.answers(c, &req)
	if !ok {
		return
	}
	if problem := req.check(model, agent != nil); problem != nil {
		refuseWith(c, http.StatusBadRequest, problem.code, problem.text, problem.more())
		return
	}
	if !model.Local && !h.mayAsk(c, model) {
		return
	}

	who, doing := middleware.UserID(c), "general"
	turn := gateway.Request{Model: model.Name, Messages: req.Messages, Tools: req.Tools, Effort: gateway.EffortMedium}
	if agent != nil {
		doing = agent.ID
		turn.System, turn.Effort = gateway.BuildXWorkPrompt(model, req.Language), agent.Effort
	} else {
		turn.System = gateway.BuildSystemPrompt(req.Mode, model, req.Language)
	}
	if model.Local {
		addArticles(turn.Messages)
	}

	out := h.startLines(c, model.Local)
	defer out.end()
	out.say(gateway.Event{Type: gateway.EventStart, Model: model.ID, Provider: model.Provider})
	started, said := time.Now(), false
	emit := func(e gateway.Event) {
		said = said || e.Type != gateway.EventPing
		out.say(e)
	}
	result, err := provider.Stream(out.ctx, turn, emit)
	var failed *gateway.Error
	if errors.As(err, &failed) && failed.Retryable && !said && out.ctx.Err() == nil {
		// Once more, as long as nothing was shown: after that the answer would
		// appear twice.
		select {
		case <-time.After(aiRetry):
			result, err = provider.Stream(out.ctx, turn, emit)
		case <-out.ctx.Done():
		}
	}
	stopped := out.ctx.Err() != nil
	h.countTurn(who, model, agent, result.Usage, err != nil && !stopped)

	log.Printf("[ai] turn of %s with %s (%s, %d messages): %s after %s, %d in, %d out", who, model.ID, doing, len(req.Messages),
		outcome(result, err, stopped), time.Since(started).Round(10*time.Millisecond), result.Usage.InputTokens, result.Usage.OutputTokens)
	switch {
	case out.over(): // it said why
	case err == nil:
		out.say(gateway.Event{Type: gateway.EventUsage, Usage: &result.Usage})
		out.say(gateway.Event{Type: gateway.EventDone, StopReason: result.StopReason})
	default:
		e := gateway.Event{Type: gateway.EventError, Code: gateway.CodeUnknown, Message: "The model could not complete this turn. Try again."}
		switch {
		case stopped: // too long
			e.Code, e.Message = gateway.CodeUnavailable, "The answer took too long and was stopped."
		case errors.As(err, &failed):
			e.Code, e.Message, e.RetryAfter = failed.Code, failed.Message, failed.RetryAfter
		}
		out.say(e)
	}
}

// outcome is how a turn went, for the log. An AI service's own words may be in
// it, never the conversation.
func outcome(r gateway.Result, err error, stopped bool) string {
	switch {
	case err == nil:
		return "ok (" + r.StopReason + ")"
	case stopped:
		return "stopped"
	}
	text := err.Error()
	if len(text) > 500 {
		text = text[:500] + "…"
	}
	return "failed: " + text
}

// answers finds who answers this turn, or says why nobody does.
func (h *Handler) answers(c *gin.Context, req *aiRequest) (gateway.Provider, gateway.Model, *gateway.Agent, bool) {
	there := h.Models.Get()
	switch req.Agent {
	case "":
		if p, m, ok := there.Resolve(req.Model); ok {
			return p, m, nil, true
		}
		refuse(c, http.StatusBadRequest, "MODEL_UNKNOWN", "this model is not available, pick another one")
	case gateway.XWorkID:
		a, ok := there.Agent(gateway.XWorkID)
		if ok && a.Available() {
			req.Mode = gateway.ModeAgent
			return a.Provider, a.Model, a, true
		}
		reason := gateway.AgentNotConfigured
		if ok {
			reason = a.Reason
		}
		refuseWith(c, http.StatusServiceUnavailable, "AGENT_UNAVAILABLE", "XWork is not available on this server", gin.H{"reason": reason})
	default:
		invalid(c, "there is no such agent")
	}
	return nil, gateway.Model{}, nil, false
}

// mayAsk reports whether a turn may go to another company's AI: the company
// allows it, and the person has turns left today. It answers if not.
func (h *Handler) mayAsk(c *gin.Context, m gateway.Model) bool {
	who := h.access.Actor(c)
	if !middleware.Signed(c).Company.Policy.ThirdPartyAI {
		if h.once.Allow("ai " + who.ID.String()) {
			h.record(c, who, db.Event{Action: "ai.blocked", Result: db.Denied, TargetType: "model", TargetID: m.ID, TargetLabel: m.Vendor})
		}
		refuse(c, http.StatusForbidden, "THIRD_PARTY_AI_OFF", "this company does not send content to other companies' AI")
		return false
	}
	most := h.Config.AIDailyTurns
	if most <= 0 {
		most = math.MaxInt32
	}
	_, left, err := h.DB.TryIncrementAITurns(c, who.ID, most)
	if err != nil {
		h.fail(c, "counting a turn", err)
		return false
	}
	if !left {
		refuseWith(c, http.StatusTooManyRequests, "AI_DAILY_LIMIT", "today's turns are used up", gin.H{"daily_limit": most})
	}
	return left
}

// countTurn adds up what turns cost: numbers for each model, never content.
func (h *Handler) countTurn(who uuid.UUID, m gateway.Model, agent *gateway.Agent, u gateway.Usage, failed bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	id := ""
	if agent != nil {
		id = agent.ID
	}
	err := h.DB.RecordAIModelUsage(ctx, who, m.ID, id, u.InputTokens, u.OutputTokens, u.CachedTokens, failed)
	if err == nil && !m.Local {
		err = h.DB.AddAITokens(ctx, who, u.InputTokens, u.OutputTokens)
	}
	if err != nil {
		log.Printf("[ai] could not count a turn of %s: %v", who, err)
	}
}

// addArticles gives a model of this server the help articles that fit the
// question, for this turn only.
func addArticles(messages []gateway.Message) {
	last := &messages[len(messages)-1]
	question := ""
	for _, b := range last.Content {
		if b.Type == gateway.BlockText {
			question += b.Text + " "
		}
	}
	if articles := knowledge.Relevant(question); articles != "" {
		last.Content = append(last.Content, gateway.Block{Type: gateway.BlockDocument, Title: "AVIkeep help articles", Text: articles})
	}
}

// ── An answer that is written over time ─────────────────────────────────────

// lines sends one JSON value per line. While it lasts it asks again whether the
// person may still use this, as a download does: an answer can take minutes.
type lines struct {
	ctx context.Context // ends with the turn, whoever ends it

	mu    sync.Mutex
	c     *gin.Context
	t     *transfer
	stop  context.CancelFunc
	ended bool
}

func (h *Handler) startLines(c *gin.Context, local bool) *lines {
	still := h.stillIn(c, func(_ context.Context, s *db.Signed) (bool, error) {
		return local || s.Company.Policy.ThirdPartyAI, nil
	})
	l := &lines{c: c, t: newTransfer(c, nil, still)}
	l.ctx, l.stop = context.WithTimeout(c.Request.Context(), aiTurnMost)
	head := c.Writer.Header()
	head.Set("Content-Type", "application/x-ndjson; charset=utf-8")
	head.Set("X-Accel-Buffering", "no") // nginx passes each line on at once
	c.Status(http.StatusOK)
	go func() { // a model may think for minutes: a quiet connection looks dead to proxies
		tick := time.NewTicker(recheckEvery)
		defer tick.Stop()
		for {
			select {
			case <-l.ctx.Done():
				return
			case <-tick.C:
				l.say(gateway.Event{Type: gateway.EventPing})
			}
		}
	}()
	return l
}

func (l *lines) say(e gateway.Event) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.ended {
		return
	}
	if err := l.t.goOn(); err != nil {
		l.ended = true
		l.stop()
		e = gateway.Event{Type: gateway.EventError, Code: gateway.CodeUnavailable, Message: "The server could not go on with this answer."}
		if errors.Is(err, errNoLonger) {
			e.Code, e.Message = "ended", "You were signed out, or AI was switched off."
		}
	}
	line, err := json.Marshal(e)
	if err != nil {
		log.Printf("[ai] an event could not be written: %v", err)
		return
	}
	if _, err := l.c.Writer.Write(append(line, '\n')); err != nil {
		l.ended = true
		l.stop()
		return
	}
	l.c.Writer.Flush()
}

// over reports whether nothing more may be said.
func (l *lines) over() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.ended || l.c.Request.Context().Err() != nil
}

// end stops everything that belongs to the answer. Nothing writes after it.
func (l *lines) end() {
	l.stop()
	l.mu.Lock()
	l.ended = true
	l.mu.Unlock()
}
