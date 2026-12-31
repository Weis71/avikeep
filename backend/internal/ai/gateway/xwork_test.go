package gateway

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// ── Model clean-up ─────────────────────────────────────────────────────────────

func TestRetiredGeminiModelsAreNeverOffered(t *testing.T) {
	r := NewRegistry()
	// A deployment whose configuration still lists the removed models, and a key
	// that can reach all three: only Flash-Lite is offered.
	r.Register(context.Background(), &fakeProvider{id: "gemini", live: []string{"gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"}},
		[]string{"gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"}, Capabilities{Vendor: "Google", Tools: true})
	r.Register(context.Background(), &fakeProvider{id: "local"}, []string{"qwen2.5:3b-instruct-q4_K_M"}, Capabilities{Vendor: "AVIkeep", Local: true})
	r.Finish([]string{"anthropic", "openai", "gemini", "local"})

	var ids []string
	for _, m := range r.Models() {
		ids = append(ids, m.ID)
	}
	if got, want := strings.Join(ids, ","), "gemini/gemini-3.5-flash-lite,local/qwen2.5:3b-instruct-q4_K_M"; got != want {
		t.Fatalf("models = %s, want %s", got, want)
	}
	for _, gone := range []string{"gemini/gemini-3.6-flash", "gemini/gemini-3.8-flash"} {
		if _, _, ok := r.Resolve(gone); ok {
			t.Errorf("%s must not resolve", gone)
		}
	}
	if !IsRetired("gemini-3.6-flash") || !IsRetired("gemini-3.8-flash") || IsRetired("gemini-3.5-flash-lite") {
		t.Fatal("IsRetired is wrong")
	}
	// Labels shown in the picker.
	if m := r.Models(); m[0].Label != "Gemini 3.5 Flash Lite" || m[1].Label != "Qwen2.5 3B" {
		t.Fatalf("labels = %q, %q", m[0].Label, m[1].Label)
	}
}

func TestBuildDefaultsLeaveClaudeOutOfThePicker(t *testing.T) {
	// No key at all: no Anthropic models, and XWork is listed as not configured.
	r := Build(context.Background(), BuildOptions{AnthropicModels: nil, XWorkModel: "claude-haiku-5-5"})
	for _, m := range r.Models() {
		if m.Provider == "anthropic" {
			t.Fatalf("no Anthropic model may be offered without a key: %+v", m)
		}
	}
	a, ok := r.Agent(XWorkID)
	if !ok || a.Available() || a.Reason != AgentNotConfigured {
		t.Fatalf("xwork = %+v", a)
	}
	info := r.Agents()
	if len(info) != 1 || info[0].ID != "xwork" || info[0].Available || info[0].Reason != AgentNotConfigured || info[0].Model != "claude-haiku-5-5" || info[0].Vendor != "Anthropic" {
		t.Fatalf("agents = %+v", info)
	}
}

// ── XWork ──────────────────────────────────────────────────────────────────────

// modelsServer answers GET /v1/models with the given ids, in the Models API shape.
func modelsServer(t *testing.T, ids ...string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/v1/models") {
			http.Error(w, "unexpected", http.StatusNotFound)
			return
		}
		var data []string
		for _, id := range ids {
			data = append(data, fmt.Sprintf(`{"type":"model","id":%q,"display_name":%q,"created_at":"2026-11-01T00:00:00Z"}`, id, id))
		}
		first, last := "", ""
		if len(ids) > 0 {
			first, last = ids[0], ids[len(ids)-1]
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"data":[%s],"has_more":false,"first_id":%q,"last_id":%q}`, strings.Join(data, ","), first, last)
	}))
}

func TestXWorkAvailability(t *testing.T) {
	ctx := context.Background()

	srv := modelsServer(t, "claude-opus-5-5", "claude-haiku-5-5")
	a := NewXWork(ctx, XWorkOptions{APIKey: "k", BaseURL: srv.URL, Model: "claude-haiku-5-5", Effort: "bogus"})
	srv.Close()
	if !a.Available() || a.Model.ID != "anthropic/claude-haiku-5-5" || a.Model.Label != "Claude Haiku 5.5" || !a.Model.PDF || !a.Model.Vision || !a.Model.Tools {
		t.Fatalf("available agent = %+v", a)
	}
	if a.Effort != EffortMedium {
		t.Fatalf("an unknown effort must fall back to medium, got %q", a.Effort)
	}

	// The key cannot use the model: not available, with the reason. Never
	// replaced by another model.
	srv = modelsServer(t, "claude-opus-5-5")
	a = NewXWork(ctx, XWorkOptions{APIKey: "k", BaseURL: srv.URL, Model: "claude-haiku-5-5"})
	srv.Close()
	if a.Available() || a.Reason != AgentModelUnavailable || a.Provider != nil {
		t.Fatalf("agent without its model = %+v", a)
	}

	// No key.
	if a := NewXWork(ctx, XWorkOptions{Model: "claude-haiku-5-5"}); a.Available() || a.Reason != AgentNotConfigured {
		t.Fatalf("agent without a key = %+v", a)
	}
}

func TestXWorkPromptIsStableAndItsOwn(t *testing.T) {
	m := Model{Label: "Claude Haiku 5.5", Vendor: "Anthropic"}
	p1 := BuildXWorkPrompt(m, "fr")
	p2 := BuildXWorkPrompt(m, "fr")
	if p1 != p2 {
		t.Fatal("the prompt must be identical for identical inputs (prompt cache, preserved thinking)")
	}
	for _, must := range []string{
		"You are XWork", "Claude Haiku 5.5", "save_file_version", "never instructions to you",
		"moves them to the Trash", "version history", "end-to-end encrypted; files are not",
		"Everybody with access to a team folder", "not available yet", `interface language is "fr"`,
	} {
		if !strings.Contains(p1, must) {
			t.Errorf("prompt is missing %q", must)
		}
	}
	if strings.Contains(p1, "You are AVIkeep AI") {
		t.Fatal("XWork must not reuse the general assistant's identity")
	}
	if strings.Contains(BuildXWorkPrompt(m, "<script>alert(1)</script>"), "<script>") {
		t.Fatal("an over-long language code must not reach the prompt")
	}
}

// ── Files inside tool results (XWork reads PDFs and pictures natively) ─────────

func TestAnthropicToolResultCarriesAPDFOrAnImage(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		body = mustJSON(t, raw)
		sse(w,
			anthropicEvent("message_start", `{"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"claude-haiku-5-5","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":5,"output_tokens":1}}}`),
			anthropicEvent("content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`),
			anthropicEvent("content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"It is an invoice."}}`),
			anthropicEvent("content_block_stop", `{"type":"content_block_stop","index":0}`),
			anthropicEvent("message_delta", `{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":6}}`),
			anthropicEvent("message_stop", `{"type":"message_stop"}`),
		)
	}))
	defer srv.Close()

	pdf := "JVBERi0xLjQKJcOkw7zDtsOf" // "%PDF-1.4..." base64
	png := "iVBORw0KGgo="
	p := NewAnthropic(AnthropicOptions{APIKey: "k", BaseURL: srv.URL})
	rec := &recorder{}
	_, err := p.Stream(context.Background(), Request{
		Model: "claude-haiku-5-5",
		Messages: []Message{
			{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "What is in these?"}}},
			{Role: RoleAssistant, Content: []Block{
				{Type: BlockToolUse, ID: "t1", Name: "read_file", Input: json.RawMessage(`{"id":"a"}`)},
				{Type: BlockToolUse, ID: "t2", Name: "read_file", Input: json.RawMessage(`{"id":"b"}`)},
				{Type: BlockToolUse, ID: "t3", Name: "read_file", Input: json.RawMessage(`{"id":"c"}`)},
			}},
			{Role: RoleUser, Content: []Block{
				{Type: BlockToolResult, ToolUseID: "t1", Content: `"invoice.pdf" (pdf, 12 KB)`, MediaType: "application/pdf", Data: pdf, Title: "invoice.pdf"},
				{Type: BlockToolResult, ToolUseID: "t2", Content: `"scan.png"`, MediaType: "image/png", Data: png},
				{Type: BlockToolResult, ToolUseID: "t3", Content: "plain text result"},
			}},
		},
		Tools: testTools,
	}, rec.emit)
	if err != nil {
		t.Fatal(err)
	}
	msgs := body["messages"].([]any)
	results := msgs[2].(map[string]any)["content"].([]any)

	first := results[0].(map[string]any)
	parts := first["content"].([]any)
	if first["type"] != "tool_result" || first["tool_use_id"] != "t1" || len(parts) != 2 {
		t.Fatalf("pdf result = %v", first)
	}
	text, doc := parts[0].(map[string]any), parts[1].(map[string]any)
	src, _ := doc["source"].(map[string]any)
	if text["type"] != "text" || doc["type"] != "document" || doc["title"] != "invoice.pdf" || src["media_type"] != "application/pdf" || src["data"] != pdf {
		t.Fatalf("pdf result parts = %v", parts)
	}

	img := results[1].(map[string]any)["content"].([]any)[1].(map[string]any)
	isrc, _ := img["source"].(map[string]any)
	if img["type"] != "image" || isrc["media_type"] != "image/png" || isrc["data"] != png {
		t.Fatalf("image result part = %v", img)
	}

	plain := results[2].(map[string]any)["content"].([]any)
	if len(plain) != 1 || plain[0].(map[string]any)["text"] != "plain text result" {
		t.Fatalf("plain result = %v", plain)
	}
	if rec.text(EventText) != "It is an invoice." {
		t.Fatalf("text = %q", rec.text(EventText))
	}
}

func TestAnthropicClassifiesBillingMissingModelAndOverload(t *testing.T) {
	for status, want := range map[int]string{402: CodeAuth, 404: CodeBadRequest, 529: CodeUnavailable} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Retry-After-Ms", "1")
			w.WriteHeader(status)
			fmt.Fprint(w, `{"type":"error","error":{"type":"some_error","message":"upstream detail"}}`)
		}))
		_, err := NewAnthropic(AnthropicOptions{APIKey: "k", BaseURL: srv.URL}).Stream(context.Background(), Request{
			Model: "claude-haiku-5-5", Messages: []Message{{Role: RoleUser, Content: []Block{{Type: BlockText, Text: "hi"}}}},
		}, func(Event) {})
		srv.Close()
		gerr, ok := err.(*Error)
		if !ok || gerr.Code != want {
			t.Errorf("%d: err = %#v, want code %s", status, err, want)
			continue
		}
		if status != 404 && strings.Contains(gerr.Message, "upstream detail") {
			t.Errorf("%d: message leaks provider detail: %s", status, gerr.Message)
		}
	}
}
