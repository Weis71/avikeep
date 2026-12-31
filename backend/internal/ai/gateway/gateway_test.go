package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"google.golang.org/genai"
)

// ── helpers ────────────────────────────────────────────────────────────────────

type recorder struct {
	mu     sync.Mutex
	events []Event
}

func (r *recorder) emit(e Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = append(r.events, e)
}

func (r *recorder) of(kind string) []Event {
	var out []Event
	for _, e := range r.events {
		if e.Type == kind {
			out = append(out, e)
		}
	}
	return out
}

func (r *recorder) text(kind string) string {
	var b strings.Builder
	for _, e := range r.of(kind) {
		b.WriteString(e.Text)
	}
	return b.String()
}

func sse(w http.ResponseWriter, lines ...string) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, l := range lines {
		fmt.Fprint(w, l)
	}
}

func mustJSON(t *testing.T, raw []byte) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("request body is not JSON: %v\n%s", err, raw)
	}
	return m
}

var testTools = []Tool{{
	Name:        "list_files",
	Description: "List the files in a folder.",
	InputSchema: json.RawMessage(`{"type":"object","properties":{"folder":{"type":"string"}},"required":["folder"],"additionalProperties":false}`),
}}

// ── registry ───────────────────────────────────────────────────────────────────

func TestPrettyModelName(t *testing.T) {
	cases := map[string]string{
		"claude-opus-5-5":            "Claude Opus 5.5",
		"claude-sonnet-5-5":          "Claude Sonnet 5.5",
		"claude-haiku-5-5":           "Claude Haiku 5.5",
		"claude-opus-5":              "Claude Opus 5",
		"gemini-2.5-flash":           "Gemini 2.5 Flash",
		"gemini-2.5-pro-latest":      "Gemini 2.5 Pro (latest)",
		"gpt-5":                      "GPT-5",
		"gpt-5-mini":                 "GPT-5 mini",
		"qwen2.5:3b":                 "Qwen2.5 3B",
		"qwen2.5:3b-instruct-q4_K_M": "Qwen2.5 3B",
		"llama3":                     "Llama3",
	}
	for in, want := range cases {
		if got := PrettyModelName(in); got != want {
			t.Errorf("PrettyModelName(%q) = %q, want %q", in, got, want)
		}
	}
}

type fakeProvider struct {
	id     string
	live   []string
	err    error
	stream func(ctx context.Context, req Request, emit func(Event)) (Result, error)
}

func (f *fakeProvider) ID() string { return f.id }
func (f *fakeProvider) ListModels(context.Context) ([]string, error) {
	return f.live, f.err
}
func (f *fakeProvider) Stream(ctx context.Context, req Request, emit func(Event)) (Result, error) {
	return f.stream(ctx, req, emit)
}

func TestRegistryChecksConfiguredModelsAgainstTheLiveList(t *testing.T) {
	r := NewRegistry()
	ctx := context.Background()
	r.Register(ctx, &fakeProvider{id: "openai", live: []string{"gpt-5", "gpt-5-mini"}},
		[]string{"gpt-5-mini", "gpt-9-imaginary", "gpt-5", "gpt-5-mini"}, Capabilities{Vendor: "OpenAI", Tools: true})
	// Listing failed: the configured names are kept, unchecked.
	r.Register(ctx, &fakeProvider{id: "anthropic", err: errors.New("offline")},
		[]string{"claude-opus-5-5"}, Capabilities{Vendor: "Anthropic", Tools: true})
	// Nothing configured exists: the provider is not offered at all.
	r.Register(ctx, &fakeProvider{id: "gemini", live: []string{"gemini-2.5-flash"}},
		[]string{"gemini-0"}, Capabilities{Vendor: "Google"})
	r.Finish([]string{"anthropic", "openai", "gemini", "local"})

	var ids []string
	for _, m := range r.Models() {
		ids = append(ids, m.ID)
	}
	if got, want := strings.Join(ids, ","), "openai/gpt-5-mini,openai/gpt-5,anthropic/claude-opus-5-5"; got != want {
		t.Fatalf("models = %s, want %s", got, want)
	}
	p, m, ok := r.Resolve("anthropic/claude-opus-5-5")
	if !ok || p.ID() != "anthropic" || !m.Default || m.Label != "Claude Opus 5.5" || m.Vendor != "Anthropic" {
		t.Fatalf("Resolve: ok=%v model=%+v", ok, m)
	}
	if _, _, ok := r.Resolve("gemini/gemini-0"); ok {
		t.Fatal("a model the provider does not have must not resolve")
	}
	if _, _, ok := r.Resolve("openai/gpt-9-imaginary"); ok {
		t.Fatal("a configured model missing from the live list must not resolve")
	}
	defaults := 0
	for _, m := range r.Models() {
		if m.Default {
			defaults++
		}
	}
	if defaults != 1 {
		t.Fatalf("exactly one default model expected, got %d", defaults)
	}
}

// ── OpenAI-compatible ──────────────────────────────────────────────────────────

func TestOpenAIStreamTextReasoningAndToolCalls(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer sk-test" {
			http.Error(w, "wrong request", http.StatusBadRequest)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		body = mustJSON(t, raw)
		sse(w,
			`data: {"choices":[{"delta":{"reasoning_content":"Look at the folder first."}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"content":"Let me "}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"content":"check."}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"list_files","arguments":""}}]}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"folder\":"}}]}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"root\"}"}}]}}]}`+"\n\n",
			`data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_b","function":{"name":"list_files","arguments":"{\"folder\":"}}]}}]}`+"\n\n",
			"data: this line is not JSON and must be skipped\n\n",
			`data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`+"\n\n",
			`data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":30,"prompt_tokens_details":{"cached_tokens":100}}}`+"\n\n",
			"data: [DONE]\n\n",
		)
	}))
	defer srv.Close()

	p := NewOpenAICompatible(OpenAIOptions{ID: "openai", BaseURL: srv.URL + "/v1/", APIKey: "sk-test", MaxTokensField: "max_completion_tokens", MaxTokens: 4000, SendEffort: true})
	rec := &recorder{}
	res, err := p.Stream(context.Background(), Request{
		Model:  "gpt-5",
		System: "You are AVIkeep AI.",
		Messages: []Message{
			{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "What is in my root folder?"}}},
			{Role: RoleAssistant, Content: []Block{
				{Type: BlockThinking, Thinking: "someone else's reasoning", Signature: "x", Meta: map[string]string{"provider": "anthropic"}},
				{Type: BlockToolUse, ID: "call_0", Name: "list_files", Input: json.RawMessage(`{"folder":"root"}`)},
			}},
			{Role: RoleUser, Content: []Block{
				{Type: BlockToolResult, ToolUseID: "call_0", Content: "permission denied", IsError: true},
				{Type: BlockText, Text: "Try again."},
				{Type: BlockDocument, Title: "notes.txt", Text: "line one"},
			}},
		},
		Tools:  testTools,
		Effort: EffortMedium,
	}, rec.emit)
	if err != nil {
		t.Fatalf("Stream: %v", err)
	}

	// The request.
	if body["model"] != "gpt-5" || body["stream"] != true || body["max_completion_tokens"] != float64(4000) || body["reasoning_effort"] != "medium" {
		t.Fatalf("request fields wrong: %v", body)
	}
	msgs := body["messages"].([]any)
	roles := []string{}
	for _, m := range msgs {
		roles = append(roles, m.(map[string]any)["role"].(string))
	}
	if got := strings.Join(roles, ","); got != "system,user,assistant,tool,user" {
		t.Fatalf("message roles = %s", got)
	}
	assistant := msgs[2].(map[string]any)
	if calls := assistant["tool_calls"].([]any); len(calls) != 1 || calls[0].(map[string]any)["function"].(map[string]any)["arguments"] != `{"folder":"root"}` {
		t.Fatalf("assistant tool call not carried: %v", assistant)
	}
	if strings.Contains(fmt.Sprint(assistant), "someone else's reasoning") {
		t.Fatal("another provider's reasoning must not be sent")
	}
	if tool := msgs[3].(map[string]any); tool["tool_call_id"] != "call_0" || tool["content"] != "ERROR: permission denied" {
		t.Fatalf("tool result wrong: %v", tool)
	}
	if user := msgs[4].(map[string]any)["content"].(string); !strings.Contains(user, `<document title="notes.txt">`) || !strings.Contains(user, "Try again.") {
		t.Fatalf("user content wrong: %q", user)
	}

	// The stream.
	if got := rec.text(EventThinking); got != "Look at the folder first." {
		t.Fatalf("thinking = %q", got)
	}
	if got := rec.text(EventText); got != "Let me check." {
		t.Fatalf("text = %q", got)
	}
	starts := rec.of(EventToolStart)
	uses := rec.of(EventToolUse)
	if len(starts) != 2 || len(uses) != 2 {
		t.Fatalf("tool events: %d starts, %d uses", len(starts), len(uses))
	}
	if uses[0].ID != "call_a" || string(uses[0].Input) != `{"folder":"root"}` || uses[0].InvalidJSON != "" {
		t.Fatalf("first call = %+v", uses[0])
	}
	// The second call's arguments were cut off: reported as invalid, never
	// passed off as an empty object.
	if uses[1].ID != "call_b" || uses[1].Input != nil || uses[1].InvalidJSON != `{"folder":` {
		t.Fatalf("second call = %+v", uses[1])
	}
	if uses[0].Index == uses[1].Index || starts[0].Index != uses[0].Index {
		t.Fatalf("block indexes inconsistent: %+v %+v", starts, uses)
	}
	if res.StopReason != StopToolUse || res.Usage.InputTokens != 120 || res.Usage.OutputTokens != 30 || res.Usage.CachedTokens != 100 {
		t.Fatalf("result = %+v", res)
	}
}

func TestOpenAIEffortOnlyForReasoningModels(t *testing.T) {
	p := NewOpenAICompatible(OpenAIOptions{ID: "local", BaseURL: "http://unused", SendEffort: true, MaxTokens: 2048})
	raw, err := p.buildBody(Request{Model: "llama3", Effort: EffortMedium, Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}}})
	if err != nil {
		t.Fatal(err)
	}
	body := mustJSON(t, raw)
	if _, has := body["reasoning_effort"]; has {
		t.Fatal("reasoning_effort must not be sent to a model that does not take it")
	}
	if body["max_tokens"] != float64(2048) {
		t.Fatalf("max_tokens = %v", body["max_tokens"])
	}
}

func TestOpenAIErrorsAreClassifiedWithoutLeakingProviderDetails(t *testing.T) {
	cases := []struct {
		status    int
		header    string
		body      string
		code      string
		retryable bool
		retry     int
		message   string // expected substring of the person-facing message
		hidden    string // must not appear in the person-facing message
	}{
		{429, "7", `{"error":{"message":"Rate limit reached for gpt-5 in organization org-secret"}}`, CodeRateLimited, false, 7, "too many requests", "org-secret"},
		{401, "", `{"error":{"message":"Incorrect API key provided: sk-abc***xyz"}}`, CodeAuth, false, 0, "not available", "sk-abc"},
		{503, "", `upstream connect error`, CodeUnavailable, true, 0, "temporarily unavailable", ""},
		{400, "", `{"error":{"message":"Invalid schema for function 'list_files'"}}`, CodeBadRequest, false, 0, "Invalid schema for function", ""},
	}
	for _, tc := range cases {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if tc.header != "" {
				w.Header().Set("Retry-After", tc.header)
			}
			w.WriteHeader(tc.status)
			fmt.Fprint(w, tc.body)
		}))
		p := NewOpenAICompatible(OpenAIOptions{ID: "openai", BaseURL: srv.URL, APIKey: "k"})
		_, err := p.Stream(context.Background(), Request{Model: "gpt-5", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}}}, func(Event) {})
		srv.Close()
		var gerr *Error
		if !errors.As(err, &gerr) {
			t.Fatalf("%d: error type %T", tc.status, err)
		}
		if gerr.Code != tc.code || gerr.Retryable != tc.retryable || gerr.RetryAfter != tc.retry || !strings.Contains(gerr.Message, tc.message) {
			t.Errorf("%d: got %+v", tc.status, gerr)
		}
		if tc.hidden != "" && strings.Contains(gerr.Message, tc.hidden) {
			t.Errorf("%d: person-facing message leaks %q: %s", tc.status, tc.hidden, gerr.Message)
		}
	}
}

func TestOpenAIErrorInsideTheStream(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sse(w, `data: {"choices":[{"delta":{"content":"par"}}]}`+"\n\n", `data: {"error":{"message":"model overloaded"}}`+"\n\n")
	}))
	defer srv.Close()
	p := NewOpenAICompatible(OpenAIOptions{ID: "local", BaseURL: srv.URL})
	_, err := p.Stream(context.Background(), Request{Model: "m", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}}}, func(Event) {})
	var gerr *Error
	if !errors.As(err, &gerr) || gerr.Code != CodeUnavailable || gerr.Message != "model overloaded" {
		t.Fatalf("err = %v", err)
	}
}

// ── Anthropic ──────────────────────────────────────────────────────────────────

func anthropicEvent(kind, data string) string {
	return "event: " + kind + "\ndata: " + data + "\n\n"
}

func TestAnthropicRequestShapeAndStream(t *testing.T) {
	var (
		body  map[string]any
		betas string
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// SDK v2 sends WithAPIKey as a bearer credential.
		if r.URL.Path != "/v1/messages" || r.Header.Get("Authorization") != "Bearer test-key" {
			t.Errorf("unexpected request: path=%s auth=%q", r.URL.Path, r.Header.Get("Authorization"))
			http.Error(w, "wrong request", http.StatusBadRequest)
			return
		}
		betas = r.Header.Get("Anthropic-Beta")
		raw, _ := io.ReadAll(r.Body)
		body = mustJSON(t, raw)
		sse(w,
			anthropicEvent("message_start", `{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-5","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":20,"output_tokens":1,"cache_read_input_tokens":300,"cache_creation_input_tokens":0}}}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Check the folder."}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-1"}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":0}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Looking now."}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":1}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"list_files","input":{}}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\"folder\":"}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"\"root\"}"}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":2}`),
			anthropicEvent("message_delta", `{"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":42}}`),
			anthropicEvent("message_stop", `{"type":"message_stop"}`),
		)
	}))
	defer srv.Close()

	p := NewAnthropic(AnthropicOptions{APIKey: "test-key", BaseURL: srv.URL})
	rec := &recorder{}
	res, err := p.Stream(context.Background(), Request{
		Model:  "claude-opus-5-5",
		System: "You are AVIkeep AI.",
		Messages: []Message{
			{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "Summarise my notes."}, {Type: BlockDocument, Title: "notes.txt", Text: "alpha"}}},
			{Role: RoleAssistant, Content: []Block{
				{Type: BlockThinking, Thinking: "earlier", Signature: "sig-0", Meta: map[string]string{"provider": "anthropic"}},
				{Type: BlockThinking, Thinking: "gemini's", Meta: map[string]string{"provider": "gemini"}},
				{Type: BlockText, Text: "Reading it."},
				{Type: BlockToolUse, ID: "toolu_0", Name: "list_files", Input: json.RawMessage(`{"folder":"root"}`)},
			}},
			{Role: RoleUser, Content: []Block{{Type: BlockToolResult, ToolUseID: "toolu_0", Content: ""}}},
		},
		Tools: testTools,
	}, rec.emit)
	if err != nil {
		t.Fatalf("Stream: %v", err)
	}

	// The request: everything the integration depends on.
	if !strings.Contains(betas, "thinking-binding-controls-2026-08-01") || !strings.Contains(betas, "server-side-fallback-2026-07-01") {
		t.Fatalf("beta header = %q", betas)
	}
	thinking, _ := body["thinking"].(map[string]any)
	binding, _ := thinking["block_binding"].(map[string]any)
	if thinking["type"] != "adaptive" || thinking["display"] != "summarized" || binding["prefix_mismatch_behavior"] != "drop_block" {
		t.Fatalf("thinking = %v", body["thinking"])
	}
	if oc, _ := body["output_config"].(map[string]any); oc["effort"] != "medium" {
		t.Fatalf("output_config = %v", body["output_config"])
	}
	if body["fallbacks"] != "default" || body["max_tokens"] != float64(64000) || body["stream"] != true {
		t.Fatalf("fallbacks/max_tokens/stream = %v / %v / %v", body["fallbacks"], body["max_tokens"], body["stream"])
	}
	if cc, _ := body["cache_control"].(map[string]any); cc["type"] != "ephemeral" {
		t.Fatalf("cache_control = %v", body["cache_control"])
	}
	if _, forced := body["tool_choice"]; forced {
		t.Fatal("tool_choice must not be sent (forced tool use is rejected by current models)")
	}
	tool := body["tools"].([]any)[0].(map[string]any)
	schema := tool["input_schema"].(map[string]any)
	if tool["eager_input_streaming"] != true || schema["type"] != "object" || schema["additionalProperties"] != false || fmt.Sprint(schema["required"]) != "[folder]" {
		t.Fatalf("tool = %v", tool)
	}
	msgs := body["messages"].([]any)
	assistant := fmt.Sprint(msgs[1])
	if !strings.Contains(assistant, "sig-0") || strings.Contains(assistant, "gemini's") {
		t.Fatalf("thinking blocks: own must be echoed, foreign dropped: %s", assistant)
	}
	if user := fmt.Sprint(msgs[0]); !strings.Contains(user, `<document title="notes.txt">`) {
		t.Fatalf("text document not wrapped: %s", user)
	}
	if result := fmt.Sprint(msgs[2]); !strings.Contains(result, "(no output)") {
		t.Fatalf("empty tool result must still carry content: %s", result)
	}

	// The stream.
	if rec.text(EventThinking) != "Check the folder." || rec.text(EventText) != "Looking now." {
		t.Fatalf("thinking=%q text=%q", rec.text(EventThinking), rec.text(EventText))
	}
	blocks := rec.of(EventBlock)
	if len(blocks) != 1 || blocks[0].Block.Type != BlockThinking || blocks[0].Block.Signature != "sig-1" || blocks[0].Block.Meta["provider"] != "anthropic" {
		t.Fatalf("finished thinking block = %+v", blocks)
	}
	uses := rec.of(EventToolUse)
	if len(uses) != 1 || uses[0].ID != "toolu_1" || string(uses[0].Input) != `{"folder":"root"}` {
		t.Fatalf("tool use = %+v", uses)
	}
	if len(rec.of(EventNotice)) != 0 {
		t.Fatalf("no notices expected: %+v", rec.of(EventNotice))
	}
	if res.StopReason != StopToolUse || res.Usage.InputTokens != 320 || res.Usage.CachedTokens != 300 || res.Usage.OutputTokens != 42 {
		t.Fatalf("result = %+v", res)
	}
}

// A server-side fallback inside one call: what the declined model started
// before the switch (its reasoning and its tool calls) must not be run or
// sent back; the fallback block itself is kept, in place.
func TestAnthropicFallbackDropsWhatTheDeclinedModelStarted(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sse(w,
			anthropicEvent("message_start", `{"type":"message_start","message":{"id":"msg_2","type":"message","role":"assistant","model":"claude-opus-5-5","content":[],"usage":{"input_tokens":5,"output_tokens":1}}}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-declined"}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":0}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_declined","name":"list_files","input":{}}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"folder\":\"root\"}"}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":1}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":2,"content_block":{"type":"fallback","from":{"model":"claude-opus-5-5"},"to":{"model":"claude-opus-5"}}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":2}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":3,"content_block":{"type":"text","text":""}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":3,"delta":{"type":"text_delta","text":"Here you go."}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":3}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":4,"content_block":{"type":"tool_use","id":"toolu_kept","name":"list_files","input":{}}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":4,"delta":{"type":"input_json_delta","partial_json":"{\"folder\":\"Reports\"}"}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":4}`),
			anthropicEvent("message_delta", `{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}`),
			anthropicEvent("message_stop", `{"type":"message_stop"}`),
		)
	}))
	defer srv.Close()

	rec := &recorder{}
	_, err := NewAnthropic(AnthropicOptions{APIKey: "k", BaseURL: srv.URL}).Stream(context.Background(), Request{
		Model:    "claude-opus-5-5",
		Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "go"}}}},
		Tools:    testTools,
	}, rec.emit)
	if err != nil {
		t.Fatalf("Stream: %v", err)
	}
	uses := rec.of(EventToolUse)
	if len(uses) != 1 || uses[0].ID != "toolu_kept" {
		t.Fatalf("only the fallback model's tool call may run, got %+v", uses)
	}
	blocks := rec.of(EventBlock)
	if len(blocks) != 1 || blocks[0].Block.Type != BlockFallback || blocks[0].Block.Meta["from"] != "claude-opus-5-5" || blocks[0].Block.Meta["to"] != "claude-opus-5" {
		t.Fatalf("blocks = %+v", blocks)
	}
	notices := rec.of(EventNotice)
	if len(notices) != 1 || notices[0].Code != "fallback" || notices[0].Model != "claude-opus-5" {
		t.Fatalf("notices = %+v", notices)
	}

	// Echoed back next turn, the fallback block goes back exactly where it was.
	params, err := NewAnthropic(AnthropicOptions{APIKey: "k"}).params(Request{
		Model: "claude-opus-5-5",
		Messages: []Message{
			{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "go"}}},
			{Role: RoleAssistant, Content: []Block{*blocks[0].Block, {Type: BlockText, Text: "Here you go."}}},
			{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "thanks"}}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(params)
	if !strings.Contains(string(raw), `{"from":{"model":"claude-opus-5-5"},"to":{"model":"claude-opus-5"},"type":"fallback"}`) {
		t.Fatalf("fallback block not echoed as sent: %s", raw)
	}
}

func TestAnthropicRefusal(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sse(w,
			anthropicEvent("message_start", `{"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"claude-haiku-5-5","content":[],"usage":{"input_tokens":5,"output_tokens":0}}}`),
			anthropicEvent("message_delta", `{"type":"message_delta","delta":{"stop_reason":"refusal","stop_details":{"type":"refusal","category":"cyber","explanation":"x"}},"usage":{"output_tokens":0}}`),
			anthropicEvent("message_stop", `{"type":"message_stop"}`),
		)
	}))
	defer srv.Close()
	rec := &recorder{}
	res, err := NewAnthropic(AnthropicOptions{APIKey: "k", BaseURL: srv.URL}).Stream(context.Background(), Request{
		Model: "claude-haiku-5-5", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}},
	}, rec.emit)
	if err != nil {
		t.Fatal(err)
	}
	notices := rec.of(EventNotice)
	if res.StopReason != StopRefusal || len(notices) != 1 || notices[0].Code != "refusal" || notices[0].Message != "cyber" {
		t.Fatalf("res=%+v notices=%+v", res, notices)
	}
}

func TestAnthropicModelsWithoutFallbackOrAdaptiveThinking(t *testing.T) {
	p := NewAnthropic(AnthropicOptions{APIKey: "k"})
	for _, model := range []string{"claude-haiku-5-5", "claude-haiku-4-5"} {
		params, err := p.params(Request{Model: model, Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}}})
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(params)
		if strings.Contains(string(raw), `"fallbacks"`) {
			t.Errorf("%s: fallbacks must not be sent (no server-side fallback for this model)", model)
		}
		hasThinking := strings.Contains(string(raw), `"adaptive"`)
		if want := model == "claude-haiku-5-5"; hasThinking != want {
			t.Errorf("%s: adaptive thinking = %v, want %v", model, hasThinking, want)
		}
	}
}

func TestAnthropicErrors(t *testing.T) {
	cases := []struct {
		status int
		body   string
		code   string
		retry  int
	}{
		{429, `{"type":"error","error":{"type":"rate_limit_error","message":"Number of request tokens has exceeded your per-minute rate limit"}}`, CodeRateLimited, 3},
		{401, `{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}`, CodeAuth, 0},
		{400, `{"type":"error","error":{"type":"invalid_request_error","message":"messages.1: tool_use ids must be unique"}}`, CodeBadRequest, 0},
	}
	for _, tc := range cases {
		calls := 0
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls++
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Retry-After", "3")
			w.Header().Set("Retry-After-Ms", "1") // keeps the SDK's own retries fast in this test
			w.WriteHeader(tc.status)
			fmt.Fprint(w, tc.body)
		}))
		_, err := NewAnthropic(AnthropicOptions{APIKey: "k", BaseURL: srv.URL}).Stream(context.Background(), Request{
			Model: "claude-opus-5-5", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}},
		}, func(Event) {})
		srv.Close()
		var gerr *Error
		if !errors.As(err, &gerr) || gerr.Code != tc.code || gerr.RetryAfter != tc.retry {
			t.Errorf("%d: err = %#v", tc.status, err)
			continue
		}
		if tc.status == 401 && strings.Contains(gerr.Message, "x-api-key") {
			t.Errorf("401 message leaks provider detail: %s", gerr.Message)
		}
		if tc.status == 400 && !strings.Contains(gerr.Message, "tool_use ids must be unique") {
			t.Errorf("400 should pass the API's explanation through: %s", gerr.Message)
		}
		if tc.status == 429 && calls != 3 {
			t.Errorf("429: the SDK should have retried twice, saw %d requests", calls)
		}
	}
}

// ── Gemini ─────────────────────────────────────────────────────────────────────

func TestGeminiTranslation(t *testing.T) {
	msgs := []Message{
		{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "Find my report"}}},
		{Role: RoleAssistant, Content: []Block{
			{Type: BlockToolUse, ID: "gemini_abc_1", Name: "list_files", Input: json.RawMessage(`{"folder":"root"}`),
				Meta: map[string]string{"provider": "gemini", "gemini_signature": "c2lnLTE="}},
			{Type: BlockToolUse, ID: "toolu_foreign", Name: "list_files", Input: json.RawMessage(`{"folder":"Reports"}`),
				Meta: map[string]string{"provider": "anthropic"}},
		}},
		{Role: RoleUser, Content: []Block{
			{Type: BlockToolResult, ToolUseID: "gemini_abc_1", Content: "[]"},
			{Type: BlockToolResult, ToolUseID: "toolu_foreign", Content: "denied", IsError: true},
		}},
	}
	out := toGeminiContents("gemini-3-pro", msgs)
	if len(out) != 3 || out[1].Role != "model" {
		t.Fatalf("contents = %d, roles wrong", len(out))
	}
	own, foreign := out[1].Parts[0], out[1].Parts[1]
	if string(own.ThoughtSignature) != "sig-1" || own.FunctionCall.ID != "" {
		t.Fatalf("own call: signature %q id %q", own.ThoughtSignature, own.FunctionCall.ID)
	}
	if string(foreign.ThoughtSignature) != geminiForeignSignature {
		t.Fatalf("a call from another provider needs the documented placeholder on gemini-3: %q", foreign.ThoughtSignature)
	}
	r1, r2 := out[2].Parts[0].FunctionResponse, out[2].Parts[1].FunctionResponse
	if r1.Name != "list_files" || r1.Response["output"] != "[]" || r2.Response["error"] != "denied" {
		t.Fatalf("responses = %+v %+v", r1, r2)
	}
	// Older models do not take the placeholder.
	if sig := toGeminiContents("gemini-2.5-flash", msgs)[1].Parts[1].ThoughtSignature; len(sig) != 0 {
		t.Fatalf("gemini-2.5 must not get a placeholder signature: %q", sig)
	}
}

func TestGeminiStream(t *testing.T) {
	var body map[string]any
	var path string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path + "?" + r.URL.RawQuery
		raw, _ := io.ReadAll(r.Body)
		body = mustJSON(t, raw)
		sse(w,
			`data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Plan: list the root.","thought":true}]}}]}`+"\n\n",
			`data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Checking."}]}}]}`+"\n\n",
			`data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"list_files","args":{"folder":"root"}},"thoughtSignature":"c2lnLTI="}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":11,"candidatesTokenCount":7,"thoughtsTokenCount":5}}`+"\n\n",
		)
	}))
	defer srv.Close()

	g, err := newGemini(context.Background(), "test-key", srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	rec := &recorder{}
	res, err := g.Stream(context.Background(), Request{
		Model:    "gemini-2.5-flash",
		System:   "You are AVIkeep AI.",
		Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "What's in root?"}}}},
		Tools:    testTools,
	}, rec.emit)
	if err != nil {
		t.Fatalf("Stream: %v", err)
	}
	if !strings.Contains(path, "gemini-2.5-flash:streamGenerateContent") {
		t.Fatalf("path = %s", path)
	}
	decl := fmt.Sprint(body["tools"])
	if !strings.Contains(decl, "list_files") || !strings.Contains(decl, "parametersJsonSchema") {
		t.Fatalf("tools = %s", decl)
	}
	if !strings.Contains(fmt.Sprint(body["systemInstruction"]), "You are AVIkeep AI.") || !strings.Contains(fmt.Sprint(body["generationConfig"]), "includeThoughts:true") {
		t.Fatalf("config = %v / %v", body["systemInstruction"], body["generationConfig"])
	}
	if rec.text(EventThinking) != "Plan: list the root." || rec.text(EventText) != "Checking." {
		t.Fatalf("thinking=%q text=%q", rec.text(EventThinking), rec.text(EventText))
	}
	uses := rec.of(EventToolUse)
	if len(uses) != 1 || string(uses[0].Input) != `{"folder":"root"}` || uses[0].Meta["gemini_signature"] != "c2lnLTI=" || !strings.HasPrefix(uses[0].ID, "gemini_") {
		t.Fatalf("tool use = %+v", uses)
	}
	if res.StopReason != StopToolUse || res.Usage.InputTokens != 11 || res.Usage.OutputTokens != 12 {
		t.Fatalf("result = %+v", res)
	}

	// Ids for unnumbered calls must not repeat across turns.
	rec2 := &recorder{}
	if _, err := g.Stream(context.Background(), Request{Model: "gemini-2.5-flash", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "again"}}}}, Tools: testTools}, rec2.emit); err != nil {
		t.Fatal(err)
	}
	if again := rec2.of(EventToolUse); len(again) != 1 || again[0].ID == uses[0].ID {
		t.Fatalf("generated call ids repeat across turns: %q", uses[0].ID)
	}
}

func TestGeminiRateLimitCarriesTheRetryDelay(t *testing.T) {
	err := classifyGeminiError(genai.APIError{Code: 429, Message: "quota", Details: []map[string]any{
		{"@type": "type.googleapis.com/google.rpc.QuotaFailure"},
		{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "31.4s"},
	}})
	var gerr *Error
	if !errors.As(err, &gerr) || gerr.Code != CodeRateLimited || gerr.RetryAfter != 31 {
		t.Fatalf("err = %#v", err)
	}
	other := classifyGeminiError(genai.APIError{Code: 503, Message: "busy", Details: []map[string]any{{"@type": "x.RetryInfo", "retryDelay": "5s"}}})
	if !errors.As(other, &gerr) || gerr.RetryAfter != 0 {
		t.Fatalf("only rate limits carry a delay: %#v", other)
	}
}
