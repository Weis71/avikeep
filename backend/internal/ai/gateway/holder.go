package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

// Holder gives the HTTP layer the current registry. The registry is built in
// the background at startup (each provider's model list is checked over the
// network, which must not delay the server coming up), so until it is ready
// the holder serves an empty one: the model list is briefly empty rather than
// the whole API being late.
type Holder struct {
	reg atomic.Pointer[Registry]
}

func NewHolder() *Holder {
	h := &Holder{}
	h.reg.Store(NewRegistry())
	return h
}

func (h *Holder) Get() *Registry  { return h.reg.Load() }
func (h *Holder) Set(r *Registry) { h.reg.Store(r) }

// BuildOptions is the subset of configuration the gateway needs.
type BuildOptions struct {
	AnthropicKey     string
	AnthropicModels  []string
	AnthropicBaseURL string

	// XWork runs on AnthropicKey with its own model and effort.
	XWorkModel     string
	XWorkEffort    Effort
	XWorkMaxTokens int64

	OpenAIKey     string
	OpenAIBaseURL string
	OpenAIModels  []string

	GeminiKey    string
	GeminiModels []string

	// LocalBaseURL is the Ollama server's base URL (without /v1).
	LocalBaseURL string
	LocalModels  []string
}

// Build constructs every configured provider and returns the registry. A
// provider that cannot be constructed is logged and left out; the others still
// work.
func Build(ctx context.Context, o BuildOptions) *Registry {
	r := NewRegistry()

	if o.AnthropicKey != "" && len(o.AnthropicModels) > 0 {
		r.Register(ctx, NewAnthropic(AnthropicOptions{APIKey: o.AnthropicKey, BaseURL: o.AnthropicBaseURL}), o.AnthropicModels,
			Capabilities{Vendor: "Anthropic", Tools: true, Vision: true, PDF: true})
	}
	// XWork is listed even when it cannot run, with the reason, so the
	// interface can say why instead of the agent silently missing.
	r.SetAgent(NewXWork(ctx, XWorkOptions{
		APIKey: o.AnthropicKey, BaseURL: o.AnthropicBaseURL,
		Model: o.XWorkModel, Effort: o.XWorkEffort, MaxTokens: o.XWorkMaxTokens,
	}))
	if o.OpenAIKey != "" {
		r.Register(ctx, NewOpenAICompatible(OpenAIOptions{
			ID:             "openai",
			BaseURL:        o.OpenAIBaseURL,
			APIKey:         o.OpenAIKey,
			MaxTokensField: "max_completion_tokens",
			SendEffort:     true,
		}), o.OpenAIModels, Capabilities{Vendor: "OpenAI", Tools: true, Vision: true})
	}
	if o.GeminiKey != "" {
		if g, err := NewGemini(ctx, o.GeminiKey); err != nil {
			log.Printf("[ai-gateway] gemini: %v; not offered", err)
		} else {
			r.Register(ctx, g, o.GeminiModels, Capabilities{Vendor: "Google", Tools: true, Vision: true, PDF: true})
		}
	}
	if o.LocalBaseURL != "" && len(o.LocalModels) > 0 {
		// The bundled model is small and its context window short, which makes
		// it a poor agent: it is offered for conversation only, where it does
		// well enough, and its answers never leave AVIkeep's own servers.
		r.Register(ctx, NewOpenAICompatible(OpenAIOptions{
			ID:        "local",
			BaseURL:   strings.TrimRight(o.LocalBaseURL, "/") + "/v1",
			MaxTokens: 2048,
		}), o.LocalModels, Capabilities{Vendor: "AVIkeep", Local: true})
		go warmUp(ctx, strings.TrimRight(o.LocalBaseURL, "/"), o.LocalModels[0])
	}

	r.Finish([]string{"anthropic", "openai", "gemini", "local"})
	if len(r.Models()) == 0 {
		log.Printf("[ai-gateway] no AI provider is available; the AI workspace will say so")
	}
	return r
}

// warmUp has Ollama read the server's own model into memory, which takes up to
// a minute: otherwise the first person to ask would wait for it. A request
// without a prompt does nothing else.
func warmUp(ctx context.Context, base, model string) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	body, _ := json.Marshal(map[string]string{"model": model})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/api/generate", bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	started := time.Now()
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Printf("[ai-gateway] local: %s was not loaded in advance: %v", model, err)
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		log.Printf("[ai-gateway] local: %s was not loaded in advance: http %d", model, res.StatusCode)
		return
	}
	log.Printf("[ai-gateway] local: %s is in memory after %s", model, time.Since(started).Round(time.Second))
}
