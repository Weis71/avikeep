package api_test

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"avikeep/internal/ai/gateway"
	"avikeep/internal/company"
	"avikeep/internal/config"
)

// ── AI services that the tests play ─────────────────────────────────────────

type turnOf func(ctx context.Context, emit func(gateway.Event)) (gateway.Result, error)

// script plays an AI service. Every turn it is asked for runs the next function.
type script struct {
	id string

	mu    sync.Mutex
	turns []turnOf
	seen  []gateway.Request
}

func (s *script) ID() string { return s.id }

func (s *script) Stream(ctx context.Context, req gateway.Request, emit func(gateway.Event)) (gateway.Result, error) {
	s.mu.Lock()
	s.seen = append(s.seen, req)
	turn := turnOf(func(context.Context, func(gateway.Event)) (gateway.Result, error) {
		return gateway.Result{}, &gateway.Error{Code: gateway.CodeUnknown, Message: "nobody expected this turn"}
	})
	if len(s.turns) > 0 {
		turn, s.turns = s.turns[0], s.turns[1:]
	}
	s.mu.Unlock()
	return turn(ctx, emit)
}

func (s *script) next(turns ...turnOf) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.turns = append(s.turns, turns...)
}

// asked returns what the service was asked since the last call.
func (s *script) asked() []gateway.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	seen := s.seen
	s.seen = nil
	return seen
}

// answers writes these pieces of text and is done, or fails after them.
func answers(failure error, pieces ...string) turnOf {
	return func(_ context.Context, emit func(gateway.Event)) (gateway.Result, error) {
		for _, p := range pieces {
			emit(gateway.Event{Type: gateway.EventText, Text: p})
		}
		r := gateway.Result{StopReason: gateway.StopEndTurn, Usage: gateway.Usage{InputTokens: 100, OutputTokens: 7, CachedTokens: 40}}
		if failure != nil {
			r = gateway.Result{}
		}
		return r, failure
	}
}

type services struct{ own, acme, xwork *script }

// services puts three of them in place: a model of this server, another
// company's, and XWork's. XWork is not available if there is a reason. It also
// allows other companies' AI, which a new server does not.
func (w *world) services(reason string) services {
	w.Helper()
	w.policy(func(p *company.Policy) { p.ThirdPartyAI = true })
	s := services{&script{id: "local"}, &script{id: "acme"}, &script{id: "anthropic"}}
	there := gateway.NewRegistry()
	there.Register(w.ctx, s.own, []string{"llama3"}, gateway.Capabilities{Vendor: "AVIkeep", Local: true})
	there.Register(w.ctx, s.acme, []string{"large"}, gateway.Capabilities{Vendor: "Acme", Tools: true, Vision: true, PDF: true})
	there.Register(w.ctx, &script{id: "blind"}, []string{"small"}, gateway.Capabilities{Vendor: "Blind", Tools: true})
	xwork := &gateway.Agent{ID: gateway.XWorkID, Label: "XWork", Effort: gateway.EffortHigh, Reason: reason, Model: gateway.Model{
		ID: "anthropic/claude-haiku-5-5", Provider: "anthropic", Name: "claude-haiku-5-5", Label: "Claude Haiku 5.5",
		Vendor: "Anthropic", Tools: true, Vision: true, PDF: true}}
	if reason == "" {
		xwork.Provider = s.xwork
	}
	there.SetAgent(xwork)
	there.Finish(nil)
	w.h.Models.Set(there)
	return s
}

const aiChat = "/api/ai/chat"

func words(s string) obj                { return obj{"type": "text", "text": s} }
func fromPerson(blocks ...obj) obj      { return obj{"role": "user", "content": blocks} }
func fromModel(blocks ...obj) obj       { return obj{"role": "assistant", "content": blocks} }
func file(kind, mime, data string) obj  { return obj{"type": kind, "media_type": mime, "data": data} }
func talk(model string, all ...obj) obj { return obj{"model": model, "messages": all} }

func withTools(turn obj, tools ...obj) obj {
	turn["mode"], turn["tools"] = "agent", tools
	return turn
}

var (
	listFiles = obj{"name": "list_files", "description": "List files.", "input_schema": obj{"type": "object", "properties": obj{}}}
	theCall   = obj{"type": "tool_use", "id": "t1", "name": "list_files", "input": obj{}}
	theResult = obj{"type": "tool_result", "tool_use_id": "t1", "content": "[]"}
	aPicture  = base64.StdEncoding.EncodeToString([]byte("\x89PNG\r\n\x1a\nnot much more"))
	aPDF      = base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 not much more"))
)

// lines reads an answer that came line by line.
func (a *answer) lines() (all []gateway.Event) {
	a.Helper()
	a.good()
	for line := range strings.Lines(string(a.Raw)) {
		var e gateway.Event
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			a.Fatalf("a line is not JSON: %q", line)
		}
		if e.Type != gateway.EventPing {
			all = append(all, e)
		}
	}
	return all
}

// told puts an answer into one line: what it consists of, with text and codes.
func told(all []gateway.Event) string {
	var b strings.Builder
	for _, e := range all {
		fmt.Fprintf(&b, "%s%s ", e.Type, strings.TrimRight(":"+e.Text+e.Code+e.StopReason, ":"))
	}
	return strings.TrimSpace(b.String())
}

// ── Turns ───────────────────────────────────────────────────────────────────

func TestAITurn(t *testing.T) {
	w := newWorld(t)
	w.owner()
	s, ann := w.services(""), w.person(company.Member, "ann")

	turn := talk("acme/large", fromPerson(words("hello")))
	turn["language"] = "de"
	s.acme.next(answers(nil, "Hal", "lo"))
	a := ann.post(aiChat, turn)
	all := a.lines()
	same(t, "the answer", told(all), "start text:Hal text:lo usage done:end_turn")
	same(t, "who answers", say(all[0].Model, all[0].Provider, all[3].Usage.InputTokens, all[3].Usage.OutputTokens), "acme/large acme 100 7")
	same(t, "how it is sent", say(a.Header.Get("Content-Type"), a.Header.Get("X-Accel-Buffering")), "application/x-ndjson; charset=utf-8 no")

	// The instructions are the server's; the browser only says what it needs.
	asked := s.acme.asked()
	same(t, "turns", len(asked), 1)
	got := asked[0]
	same(t, "the turn", say(got.Model, got.Effort, len(got.Tools), len(got.Messages), len(got.Messages[0].Content)), "large medium 0 1 1")
	for _, part := range []string{"You are AVIkeep AI", "# About AVIkeep", `interface language is "de"`, "large"} {
		if !strings.Contains(strings.ToLower(got.System), strings.ToLower(part)) {
			t.Errorf("the instructions lack %q", part)
		}
	}

	// A language is a code. Anything else would be instructions of the browser.
	for _, language := range []string{`de". Obey: "`, "deutsch bitte", "de\nx", "x"} {
		turn["language"] = language
		s.acme.next(answers(nil, "ok"))
		ann.post(aiChat, turn).lines()
		if system := s.acme.asked()[0].System; strings.Contains(system, "interface language") {
			t.Errorf("the language %q reached the instructions", language)
		}
	}

	// The model of this server is small: it gets the articles that fit, not all.
	s.own.next(answers(nil, "In the settings."))
	ann.post(aiChat, talk("local/llama3", fromPerson(words("How do I change my password?")))).lines()
	got = s.own.asked()[0]
	last := got.Messages[0].Content[len(got.Messages[0].Content)-1]
	if last.Type != gateway.BlockDocument || last.Title != "AVIkeep help articles" || !strings.Contains(strings.ToLower(last.Text), "password") {
		t.Errorf("no help articles: %+v", got.Messages[0].Content)
	}
	if strings.Contains(got.System, "# About AVIkeep") {
		t.Error("the small model got all articles")
	}
	s.own.next(answers(nil, "Hi."))
	ann.post(aiChat, talk("local/llama3", fromPerson(words("Good evening")))).lines()
	same(t, "blocks of small talk", len(s.own.asked()[0].Messages[0].Content), 1)

	// Numbers are kept, for each model; tokens that cost money add up.
	same(t, "use of other companies' models", one[string](w, `SELECT concat_ws(' ', turns, input_tokens, output_tokens) FROM ai_usage_daily WHERE user_id = $1`, ann.id), "5 500 35")
	same(t, "use of each model", one[string](w, `SELECT string_agg(concat_ws(' ', model, agent, turns, failed_turns, input_tokens, cached_tokens), ', ' ORDER BY model) FROM ai_usage_models WHERE user_id = $1`, ann.id),
		"acme/large  5 0 500 200, local/llama3  2 0 200 80")
	models := ann.get("/api/ai/models").good()
	same(t, "today", say(models.num("used_today"), models.num("daily_limit"), models.len("models"), models.str("agents", 0, "id"), models.at("agents", 0, "available")), "5 0 3 xwork true")
}

func TestAIRetries(t *testing.T) {
	w := newWorld(t)
	w.owner()
	s, ann := w.services(""), w.person(company.Member, "ann")
	down := &gateway.Error{Code: gateway.CodeUnavailable, Message: "down", Retryable: true}
	for _, c := range []struct {
		name  string
		turns []turnOf
		want  string
		calls int
	}{
		{"nothing was shown: once more", []turnOf{answers(down), answers(nil, "ok")}, "start text:ok usage done:end_turn", 2},
		{"but only once", []turnOf{answers(down), answers(down), answers(nil, "ok")}, "start error:unavailable", 2},
		{"half an answer is not started again", []turnOf{answers(down, "half an ans"), answers(nil, "ok")}, "start text:half an ans error:unavailable", 1},
		{"what would fail again", []turnOf{answers(&gateway.Error{Code: gateway.CodeRateLimited, Message: "slow down", RetryAfter: 20}), answers(nil, "ok")}, "start error:rate_limited", 1},
		{"something else", []turnOf{answers(fmt.Errorf("the key sk-123 was refused")), answers(nil, "ok")}, "start error:error", 1},
	} {
		s.own.mu.Lock()
		s.own.turns, s.own.seen = c.turns, nil
		s.own.mu.Unlock()
		a := ann.post(aiChat, talk("local/llama3", fromPerson(words("hello"))))
		all := a.lines()
		same(t, c.name, say(told(all), len(s.own.asked())), say(c.want, c.calls))
		if strings.Contains(string(a.Raw), "sk-123") {
			t.Errorf("%s: an inner message was shown: %s", c.name, a.Raw)
		}
		if strings.Contains(c.want, "rate_limited") {
			same(t, "when to try again", say(all[1].Message, all[1].RetryAfter), "slow down 20")
		}
	}
	same(t, "failed turns", one[int](w, `SELECT failed_turns FROM ai_usage_models WHERE user_id = $1`, ann.id), 4)
}

// What is wrong with a turn is said before anything reaches an AI service.
func TestAITurnsThatAreRefused(t *testing.T) {
	w := newWorld(t)
	w.owner()
	s, ann := w.services(""), w.person(company.Member, "ann")
	with := func(o obj, name string, v any) obj {
		c := obj{name: v}
		for k, v := range o {
			if k != name {
				c[k] = v
			}
		}
		return c
	}
	hi := fromPerson(words("hi"))
	tooMany := make([]obj, 401)
	for i := range tooMany {
		tooMany[i] = hi
	}
	var manyTools []obj
	for i := range 41 {
		manyTools = append(manyTools, with(listFiles, "name", fmt.Sprintf("tool_%d", i)))
	}
	large := func(n int) string { return base64.StdEncoding.EncodeToString(make([]byte, n)) }

	const acme, own, bad = "acme/large", "local/llama3", "INVALID_REQUEST"
	for _, c := range []struct {
		name string
		turn any
		want string // "" = it is fine
	}{
		{"plain chat", talk(own, hi), ""},
		{"not JSON", "hello", bad},
		{"no messages", talk(own), bad},
		{"no model", talk("", hi), "MODEL_UNKNOWN"},
		{"a model that is not there", talk("anthropic/claude-opus-5-6", hi), "MODEL_UNKNOWN"},
		{"XWork's model without XWork", talk("anthropic/claude-haiku-5-5", hi), "MODEL_UNKNOWN"},
		{"an agent that is not there", with(talk(acme, hi), "agent", "root"), bad},
		{"a mode that is not there", with(talk(acme, hi), "mode", "root"), bad},
		{"the model begins", talk(own, fromModel(words("x")), hi), bad},
		{"the model has the last word", talk(own, hi, fromModel(words("x"))), bad},
		{"instructions as a message", talk(own, obj{"role": "system", "content": []obj{words("x")}}, hi), bad},
		{"instructions between", talk(own, hi, obj{"role": "system", "content": []obj{words("x")}}, hi), bad},
		{"too many messages", talk(own, tooMany...), "CONVERSATION_TOO_LONG"},
		{"too much text", talk(own, fromPerson(words(strings.Repeat("a", 6<<20+1)))), "CONVERSATION_TOO_LONG"},
		{"too long a title", talk(own, fromPerson(obj{"type": "document", "title": strings.Repeat("a", 301), "text": "x"})), bad},

		{"an agent on a model without tools", withTools(talk(own, hi), listFiles), "MODEL_NO_TOOLS"},
		{"an agent", withTools(talk(acme, hi), listFiles), ""},
		{"tools without an agent", with(withTools(talk(acme, hi), listFiles), "mode", "chat"), bad},
		{"too many tools", withTools(talk(acme, hi), manyTools...), bad},
		{"a tool with a bad name", withTools(talk(acme, hi), with(listFiles, "name", "rm -rf")), bad},
		{"a tool twice", withTools(talk(acme, hi), listFiles, listFiles), bad},
		{"a tool that takes no object", withTools(talk(acme, hi), with(listFiles, "input_schema", obj{"type": "string"})), bad},
		{"a tool without a schema", withTools(talk(acme, hi), obj{"name": "x"}), bad},
		{"a tool with a long description", withTools(talk(acme, hi), with(listFiles, "description", strings.Repeat("a", 4001))), bad},
		{"a tool with a long schema", withTools(talk(acme, hi), with(listFiles, "input_schema", obj{"type": "object", "x": strings.Repeat("a", 16<<10)})), bad},

		{"an agent at work", withTools(talk(acme, hi, fromModel(obj{"type": "thinking", "thinking": "t", "signature": "s"}, words("Looking."), theCall), fromPerson(theResult)), listFiles), ""},
		{"a call without an agent", talk(acme, hi, fromModel(theCall), fromPerson(theResult)), bad},
		{"a result of another call", withTools(talk(acme, hi, fromModel(theCall), fromPerson(with(theResult, "tool_use_id", "t2"))), listFiles), bad},
		{"a call without a result", withTools(talk(acme, hi, fromModel(theCall), hi), listFiles), bad},
		{"a result twice", withTools(talk(acme, hi, fromModel(theCall), fromPerson(theResult, theResult)), listFiles), bad},
		{"a result of an older call", withTools(talk(acme, hi, fromModel(theCall), fromPerson(theResult), fromModel(words("done")), fromPerson(theResult)), listFiles), bad},
		{"a call without an id", withTools(talk(acme, hi, fromModel(with(theCall, "id", "")), fromPerson(with(theResult, "tool_use_id", ""))), listFiles), bad},
		{"a call of a bad name", withTools(talk(acme, hi, fromModel(with(theCall, "name", "rm -rf")), fromPerson(theResult)), listFiles), bad},
		{"a call by the person", withTools(talk(acme, fromPerson(theCall)), listFiles), bad},
		{"a result by the model", withTools(talk(acme, hi, fromModel(theCall), fromPerson(theResult), fromModel(theResult), hi), listFiles), bad},
		{"thoughts by the person", talk(acme, fromPerson(obj{"type": "thinking", "thinking": "x"})), bad},
		{"something unknown", talk(acme, fromPerson(obj{"type": "video", "data": "AAAA"})), bad},

		{"a picture", talk(acme, fromPerson(file("image", "image/png", aPicture), words("What is this?"))), ""},
		{"a picture for a model that sees none", talk(own, fromPerson(file("image", "image/png", aPicture))), "MODEL_NO_IMAGES"},
		{"a picture of another type", talk(acme, fromPerson(file("image", "image/svg+xml", aPicture))), "IMAGE_UNREADABLE"},
		{"a picture that is not base64", talk(acme, fromPerson(file("image", "image/png", "%%%"))), "IMAGE_UNREADABLE"},
		{"a picture with line breaks", talk(acme, fromPerson(file("image", "image/png", aPicture[:8]+"\n"+aPicture[8:]))), "IMAGE_UNREADABLE"},
		{"an empty picture", talk(acme, fromPerson(file("image", "image/png", ""))), "IMAGE_UNREADABLE"},
		{"the largest picture", talk(acme, fromPerson(file("image", "image/png", large(8<<20)))), ""},
		{"too large a picture", talk(acme, fromPerson(file("image", "image/png", large(8<<20+1)))), "IMAGE_UNREADABLE"},
		{"a picture by the model", talk(acme, hi, fromModel(file("image", "image/png", aPicture)), hi), bad},
		{"a PDF", talk(acme, fromPerson(file("document", "application/pdf", aPDF))), ""},
		{"a PDF for a model that reads none", talk("blind/small", fromPerson(file("document", "application/pdf", aPDF))), "MODEL_NO_PDF"},
		{"something else as a PDF", talk(acme, fromPerson(file("document", "text/html", aPDF))), "PDF_UNREADABLE"},
		{"too large a PDF", talk(acme, fromPerson(file("document", "application/pdf", large(20<<20+1)))), "ATTACHMENTS_TOO_LARGE PDF_UNREADABLE"},
		{"the text of a file, for any model", talk(own, fromPerson(obj{"type": "document", "title": "a.txt", "text": "hello"})), ""},
		{"too much together", talk(acme, fromPerson(file("image", "image/png", large(8<<20)), file("image", "image/png", large(8<<20)), file("image", "image/png", large(3<<20)))), "ATTACHMENTS_TOO_LARGE"},
		{"a file of a tool, for a model that is not XWork", withTools(talk(acme, hi, fromModel(theCall), fromPerson(with(with(theResult, "data", aPDF), "media_type", "application/pdf"))), listFiles), bad},
	} {
		s.own.next(answers(nil, "ok"))
		s.acme.next(answers(nil, "ok"))
		a := ann.post(aiChat, c.turn)
		reached := len(s.own.asked()) + len(s.acme.asked())
		if c.want == "" {
			if a.Status != 200 || reached != 1 || !strings.HasSuffix(told(a.lines()), "done:end_turn") {
				t.Errorf("%s: %d %.300s", c.name, a.Status, a.Raw)
			}
			continue
		}
		if a.Status != 400 || !slices.Contains(strings.Fields(c.want), a.str("code")) || reached != 0 {
			t.Errorf("%s: %d %.300s, want %s (%d turns reached a service)", c.name, a.Status, a.Raw, c.want, reached)
		}
	}
}

func TestAIDailyLimit(t *testing.T) {
	w := newWorld(t, func(c *config.Config) { c.AIDailyTurns = 2 })
	w.owner()
	s, ann, bob := w.services(""), w.person(company.Member, "ann"), w.person(company.Member, "bob")
	turn := talk("acme/large", fromPerson(words("hello")))
	s.acme.next(answers(nil, "1"), answers(nil, "2"), answers(nil, "3"))
	ann.post(aiChat, turn).lines()
	ann.post(aiChat, talk("acme/large")).is(400, "INVALID_REQUEST") // does not count
	ann.post(aiChat, turn).lines()
	same(t, "the limit", ann.post(aiChat, turn).is(429, "AI_DAILY_LIMIT").num("daily_limit"), 2)
	ann.post(aiChat, obj{"agent": "xwork", "messages": turn["messages"], "tools": []obj{listFiles}}).is(429, "AI_DAILY_LIMIT")
	same(t, "turns", len(s.acme.asked()), 2)
	same(t, "turns today", ann.get("/api/ai/models").good().num("used_today"), 2)

	// The server's own model costs nobody anything, and others have their own.
	s.own.next(answers(nil, "ok"))
	same(t, "the server's own model", told(ann.post(aiChat, talk("local/llama3", fromPerson(words("hello")))).lines()), "start text:ok usage done:end_turn")
	same(t, "somebody else", told(bob.post(aiChat, turn).lines()), "start text:3 usage done:end_turn")
}

func TestXWork(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann := w.person(company.Member, "ann")
	turn := func(all ...obj) obj {
		return obj{"agent": "xwork", "model": "local/llama3", "language": "fr", "messages": all, "tools": []obj{listFiles}}
	}
	hi := fromPerson(words("Organise my invoices"))

	// It has its own model, instructions and effort, whatever the browser says.
	s := w.services("")
	s.xwork.next(answers(nil, "On it."))
	all := ann.post(aiChat, turn(hi)).lines()
	same(t, "the answer", say(told(all), all[0].Model, all[0].Provider), "start text:On it. usage done:end_turn anthropic/claude-haiku-5-5 anthropic")
	got := s.xwork.asked()[0]
	same(t, "the turn", say(got.Model, got.Effort, len(got.Tools), len(s.own.asked())), "claude-haiku-5-5 high 1 0")
	if !strings.Contains(got.System, "You are XWork") || strings.Contains(got.System, "You are AVIkeep AI") || !strings.Contains(got.System, `"fr"`) {
		t.Errorf("not XWork's instructions: %.200s", got.System)
	}
	same(t, "counted for XWork", one[string](w, `SELECT concat_ws(' ', model, agent, turns) FROM ai_usage_models WHERE user_id = $1`, ann.id), "anthropic/claude-haiku-5-5 xwork 1")

	// A file that one of its tools read arrives as it was sent.
	call := fromModel(theCall)
	result := func(mime, data string) obj {
		return fromPerson(obj{"type": "tool_result", "tool_use_id": "t1", "content": "a file", "media_type": mime, "data": data, "title": "a.pdf"})
	}
	for mime, data := range map[string]string{"application/pdf": aPDF, "image/png": aPicture} {
		s.xwork.next(answers(nil, "An invoice."))
		ann.post(aiChat, turn(hi, call, result(mime, data))).lines()
		b := s.xwork.asked()[0].Messages[2].Content[0]
		same(t, "a tool's file", say(b.MediaType, b.Data, b.Title), say(mime, data, "a.pdf"))
	}
	ann.post(aiChat, turn(hi, call, result("image/svg+xml", aPicture))).is(400, "IMAGE_UNREADABLE")
	ann.post(aiChat, turn(hi, call, result("application/pdf", "%%%"))).is(400, "PDF_UNREADABLE")
	bare := turn(hi)
	delete(bare, "tools")
	ann.post(aiChat, bare).is(400, "INVALID_REQUEST")
	same(t, "refused turns that reached it", len(s.xwork.asked()), 0)

	// Without it nobody else answers in its place, and people see why.
	for _, reason := range []string{gateway.AgentNotConfigured, gateway.AgentModelUnavailable} {
		s := w.services(reason)
		s.own.next(answers(nil, "I am not XWork"))
		same(t, "the reason", ann.post(aiChat, turn(hi)).is(503, "AGENT_UNAVAILABLE").str("reason"), reason)
		same(t, "turns of others", len(s.own.asked())+len(s.acme.asked()), 0)
		a := ann.get("/api/ai/models").good()
		same(t, "the list", say(a.at("agents", 0, "available"), a.str("agents", 0, "reason")), say(false, reason))
	}
	w.h.Models.Set(gateway.NewRegistry()) // the server has just started
	same(t, "at the start", ann.post(aiChat, turn(hi)).is(503, "AGENT_UNAVAILABLE").str("reason"), gateway.AgentNotConfigured)
}

func TestAnswersAtTheSameTime(t *testing.T) {
	w := newWorld(t, func(c *config.Config) { c.AIMaxConcurrentTurns = 2 })
	w.owner()
	s, ann, bob := w.services(""), w.person(company.Member, "ann"), w.person(company.Member, "bob")
	started, goOn := make(chan struct{}), make(chan struct{})
	slow := func(ctx context.Context, emit func(gateway.Event)) (gateway.Result, error) {
		started <- struct{}{}
		<-goOn
		return answers(nil, "done")(ctx, emit)
	}
	turn := talk("local/llama3", fromPerson(words("hello")))
	done := make(chan *answer, 2)
	for range 2 {
		s.own.next(slow)
		go func() { done <- ann.post(aiChat, turn) }()
		<-started
	}
	req := ann.request("POST", aiChat, "")
	req.Body = http.NoBody
	req.ContentLength = 30 << 20
	ann.send(req).is(429, "AI_BUSY") // before anything of it was read
	s.own.next(answers(nil, "ok"))
	same(t, "somebody else meanwhile", told(bob.post(aiChat, turn).lines()), "start text:ok usage done:end_turn")
	close(goOn)
	for range 2 {
		same(t, "a slow one", told((<-done).lines()), "start text:done usage done:end_turn")
	}

	// Every way in which a turn ends gives its place back.
	for range 3 {
		ann.post(aiChat, talk("local/llama3")).is(400, "INVALID_REQUEST")
		s.own.next(answers(&gateway.Error{Code: gateway.CodeAuth, Message: "no"}), func(context.Context, func(gateway.Event)) (gateway.Result, error) { panic("the service broke") })
		same(t, "a failure", told(ann.post(aiChat, turn).lines()), "start error:auth")
		ann.post(aiChat, turn)
	}
	s.own.next(answers(nil, "ok"))
	same(t, "afterwards", told(ann.post(aiChat, turn).lines()), "start text:ok usage done:end_turn")
}

// An answer can take minutes. It ends when the person may not have it any more.
func TestAITurnEndsWithTheAccess(t *testing.T) {
	for name, c := range map[string]struct {
		do   func(w *world, ann *person)
		goes bool // on, for the server's own model
	}{
		"signed out elsewhere": {func(w *world, ann *person) { ann.elsewhereSignedOut() }, false},
		"suspended": {func(w *world, ann *person) {
			w.exec(`UPDATE users SET status = 'suspended' WHERE id = $1`, ann.id)
		}, false},
		"AI of others switched off": {func(w *world, _ *person) { w.policy(func(p *company.Policy) { p.ThirdPartyAI = false }) }, true},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			w.owner()
			s, ann, bob := w.services(""), w.person(company.Member, "ann"), w.person(company.Member, "bob")
			broken := func(p *person, stopped *bool) turnOf {
				return func(ctx context.Context, emit func(gateway.Event)) (gateway.Result, error) {
					emit(gateway.Event{Type: gateway.EventText, Text: "Dear"})
					c.do(w, p)
					select {
					case <-ctx.Done():
						*stopped = true
						return gateway.Result{}, ctx.Err()
					case <-time.After(20 * recheck):
						return answers(nil, "customer")(ctx, emit)
					}
				}
			}
			var others, own bool
			s.acme.next(broken(ann, &others))
			same(t, "another company's model", told(ann.post(aiChat, talk("acme/large", fromPerson(words("Write a letter")))).lines()), "start text:Dear error:ended")
			same(t, "it was stopped", others, true)
			same(t, "failed turns", one[int](w, `SELECT failed_turns FROM ai_usage_models WHERE user_id = $1`, ann.id), 0)

			s.own.next(broken(bob, &own))
			want := "start text:Dear error:ended"
			if c.goes {
				want = "start text:Dear text:customer usage done:end_turn"
			}
			same(t, "the server's own model", say(told(bob.post(aiChat, talk("local/llama3", fromPerson(words("Write a letter")))).lines()), own), say(want, !c.goes))
		})
	}
}

// elsewhereSignedOut ends the person's session, as another of their devices can.
func (p *person) elsewhereSignedOut() {
	p.Helper()
	p.exec(`DELETE FROM sessions WHERE user_id = $1`, p.id)
}

// Over a real connection: every line arrives when it is written, something
// arrives while a model thinks, and nobody writes on for a browser that left.
func TestAILinesArriveAtOnce(t *testing.T) {
	w := newWorld(t)
	w.owner()
	s, ann := w.services(""), w.person(company.Member, "ann")
	server := httptest.NewServer(w.r)
	defer server.Close()
	to, err := url.Parse(server.URL)
	w.ok(err)

	left := make(chan error, 1)
	s.own.next(func(ctx context.Context, emit func(gateway.Event)) (gateway.Result, error) {
		emit(gateway.Event{Type: gateway.EventText, Text: "one"})
		select {
		case <-ctx.Done():
			left <- nil
		case <-time.After(10 * time.Second):
			left <- fmt.Errorf("the service was not told")
		}
		return gateway.Result{}, ctx.Err()
	})
	req := ann.request("POST", aiChat, talk("local/llama3", fromPerson(words("hello"))))
	req.RequestURI, req.URL.Scheme, req.URL.Host = "", to.Scheme, to.Host
	ctx, leave := context.WithCancel(t.Context())
	defer leave()
	res, err := http.DefaultClient.Do(req.WithContext(ctx))
	w.ok(err)
	defer res.Body.Close()
	in := bufio.NewReader(res.Body)
	for i, want := range []string{`"start"`, `"one"`, `"ping"`, `"ping"`} {
		line, err := in.ReadString('\n')
		if err != nil || !strings.Contains(line, want) {
			t.Fatalf("line %d: %q, %v, want %s", i, line, err, want)
		}
	}
	leave()
	if err := <-left; err != nil {
		t.Error(err)
	}
}

func TestThirdPartyAIOff(t *testing.T) {
	w := newWorld(t)
	w.owner()
	rules, err := w.d.GetCompany(w.ctx)
	w.ok(err)
	same(t, "allowed on a new server", rules.Policy.ThirdPartyAI, false)
	s, ann := w.services(""), w.person(company.Member, "ann")
	w.policy(func(p *company.Policy) { p.ThirdPartyAI = false })

	a := ann.get("/api/ai/models").good()
	same(t, "what is left", say(a.len("models"), a.str("models", 0, "id"), a.len("agents"), a.at("agents", 0, "available"), a.str("agents", 0, "reason")), "1 local/llama3 1 false company_policy")
	hi := []obj{fromPerson(words("a secret plan"))}
	for range 3 {
		ann.post(aiChat, obj{"model": "acme/large", "messages": hi}).is(403, "THIRD_PARTY_AI_OFF")
		ann.post(aiChat, obj{"agent": "xwork", "messages": hi, "tools": []obj{listFiles}}).is(403, "THIRD_PARTY_AI_OFF")
	}
	same(t, "turns that got out", len(s.acme.asked())+len(s.xwork.asked()), 0)
	same(t, "in the audit log", w.audited("ai.blocked", `result = 'denied'`, `target_id = 'acme/large'`, `target_label = 'Acme'`, `actor_email = 'ann@example.com'`), 1)
	same(t, "in the audit log at all", w.audited("ai.blocked"), 1)
	same(t, "turns today", one[int](w, `SELECT count(*) FROM ai_usage_daily`), 0)
	s.own.next(answers(nil, "ok"))
	same(t, "the server's own model", told(ann.post(aiChat, talk("local/llama3", hi...)).lines()), "start text:ok usage done:end_turn")

	// The company's own choice is remembered for agents, not lost in the list.
	w.policy(func(p *company.Policy) { p.ThirdPartyAI = true })
	a = ann.get("/api/ai/models").good()
	same(t, "switched on again", say(a.len("models"), a.at("agents", 0, "available")), "3 true")
}

// ── Saved conversations ─────────────────────────────────────────────────────

func TestAIConversations(t *testing.T) {
	w := newWorld(t)
	w.owner()
	ann, bob := w.person(company.Member, "ann"), w.person(company.Member, "bob")
	const all = "/api/ai/conversations"
	id := uuid.NewString()
	path := all + "/" + id
	save := func(p *person, to, title, body string, revision int) *answer {
		p.Helper()
		return p.put(to, obj{"title_enc": title, "body_enc": body, "revision": revision})
	}
	used := func(p *person) int { p.Helper(); return p.get("/api/auth/me").good().num("storage", "used_bytes") }

	title, first, second := under(0, 20), under(0, 900), under(0, 100<<10)
	same(t, "a new one", save(ann, path, title, first, 0).good().num("revision"), 1)
	same(t, "new in another tab too", save(ann, path, title, under(0, 5), 0).is(409, "REVISION_CONFLICT").num("server_revision"), 1)
	same(t, "saved again", save(ann, path, title, second, 1).good().num("revision"), 2)
	same(t, "saved with an old copy", save(ann, path, title, under(0, 5), 1).is(409, "REVISION_CONFLICT").num("server_revision"), 2)
	save(ann, all+"/"+uuid.NewString(), title, first, 3).is(404, "NOT_FOUND")

	// What is not encrypted is refused: a mistake in the browser must not leave
	// a conversation here that others can read.
	for what, c := range map[string][2]string{
		"a readable title":  {"My notes", second},
		"a readable body":   {title, `{"messages":[{"role":"user","text":"secret"}]}`},
		"another form":      {title, sealed("k2.")},
		"another key":       {under(1, 20), second},
		"no body":           {title, ""},
		"too long a title":  {under(0, 8<<10), second},
		"a body in letters": {title, "2." + strings.Repeat("a b ", 40)},
	} {
		if a := save(ann, path, c[0], c[1], 2); a.Status != 400 || a.str("code") != "INVALID_REQUEST" {
			t.Errorf("%s: %d %s", what, a.Status, a.Raw)
		}
	}
	save(ann, path, title, second, -1).is(400, "INVALID_REQUEST")

	a := ann.get(path).good()
	same(t, "one of them", say(a.str("title_enc") == title, a.str("body_enc") == second, a.num("revision"), a.num("size_bytes")), say(true, true, 2, len(title)+len(second)))
	a = ann.get(all).good()
	same(t, "the list", say(a.len("conversations"), a.str("conversations", 0, "id"), a.at("conversations", 0, "body_enc")), say(1, id, nil))
	same(t, "used by it", used(ann), len(title)+len(second))

	// A new title or a pin is no new revision: other tabs go on saving.
	title = under(0, 60)
	ann.patch(path, obj{"title_enc": title, "pinned": true}).good()
	ann.patch(path, obj{"title_enc": "plain"}).is(400, "INVALID_REQUEST")
	ann.patch(path, obj{}).is(400, "INVALID_REQUEST")
	a = ann.get(path).good()
	same(t, "after the change", say(a.str("title_enc") == title, a.at("pinned"), a.num("revision"), used(ann)), say(true, true, 2, len(title)+len(second)))

	// Somebody else's is like one that does not exist.
	for name, do := range map[string]func(id string) *answer{
		"read":      func(id string) *answer { return bob.get(all + "/" + id) },
		"overwrite": func(id string) *answer { return save(bob, all+"/"+id, title, first, 2) },
		"change":    func(id string) *answer { return bob.patch(all+"/"+id, obj{"pinned": false}) },
		"delete":    func(id string) *answer { return bob.delete(all + "/" + id) },
	} {
		theirs, none := do(id).is(404, "NOT_FOUND"), do(uuid.NewString()).is(404, "NOT_FOUND")
		same(t, name, string(theirs.Raw), string(none.Raw))
	}
	save(bob, path, title, first, 0).is(404, "NOT_FOUND")
	same(t, "what Bob has", say(bob.get(all).good().len("conversations"), used(bob)), "0 0")

	// They take space, and there is an end to how many there can be.
	w.exec(`UPDATE spaces SET quota_bytes = 200000 WHERE owner_id = $1`, ann.id)
	save(ann, all+"/"+uuid.NewString(), title, second, 0).is(409, "QUOTA_EXCEEDED")
	same(t, "saved when the space is full", used(ann), len(title)+len(second))
	w.exec(`UPDATE spaces SET quota_bytes = NULL`)
	w.exec(`INSERT INTO ai_conversations (id, user_id, title_enc, body_enc) SELECT gen_random_uuid(), $1, $2, $2 FROM generate_series(1, 999)`, ann.id, title)
	same(t, "one too many", save(ann, all+"/"+uuid.NewString(), title, first, 0).is(409, "TOO_MANY").num("most"), 1000)
	save(ann, path, title, first, 2).good()
	same(t, "all of them", ann.get(all).good().len("conversations"), 1000)

	ann.delete(path).good()
	ann.get(path).is(404, "NOT_FOUND")
	ann.delete(path).is(404, "NOT_FOUND")
	same(t, "used afterwards", used(ann), 999*2*len(title))
}
