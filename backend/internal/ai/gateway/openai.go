package gateway

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// OpenAICompatible talks to any server that implements OpenAI's Chat
// Completions API with streaming and function calling.
//
// It is written against the wire protocol rather than a vendor SDK on purpose:
// the same code then serves OpenAI itself, the bundled Ollama server (which
// exposes this API under /v1), and any compatible gateway an operator points it
// at. That is also what makes it testable for real without an OpenAI account:
// the local Ollama model exercises exactly this code path.
type OpenAICompatible struct {
	id      string
	baseURL string // ends without a slash, e.g. https://api.openai.com/v1
	apiKey  string
	client  *http.Client
	// maxTokensField is "max_completion_tokens" for OpenAI (its newer models
	// reject the older name) and "max_tokens" for servers that only know that one.
	maxTokensField string
	maxTokens      int
	// sendEffort adds reasoning_effort, which OpenAI's reasoning models accept
	// and most compatible servers do not.
	sendEffort bool
}

// OpenAIOptions configures a provider instance.
type OpenAIOptions struct {
	// ID is the provider id: "openai" for OpenAI itself, "ollama" for the
	// bundled local server.
	ID             string
	BaseURL        string
	APIKey         string
	MaxTokensField string
	MaxTokens      int
	SendEffort     bool
	// HTTPClient is for tests. Nil uses a client suited to long streams.
	HTTPClient *http.Client
}

func NewOpenAICompatible(o OpenAIOptions) *OpenAICompatible {
	client := o.HTTPClient
	if client == nil {
		client = &http.Client{
			// No overall timeout: a response is a stream that legitimately runs
			// for minutes. The request context bounds it instead. What IS
			// bounded is how long a server may sit silent before it starts
			// answering; a local model loading into memory needs most of this.
			Transport: &http.Transport{
				Proxy:                 http.ProxyFromEnvironment,
				DialContext:           (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
				TLSHandshakeTimeout:   10 * time.Second,
				ResponseHeaderTimeout: 180 * time.Second,
				MaxIdleConnsPerHost:   8,
				IdleConnTimeout:       90 * time.Second,
			},
		}
	}
	field := o.MaxTokensField
	if field == "" {
		field = "max_tokens"
	}
	return &OpenAICompatible{
		id:             o.ID,
		baseURL:        strings.TrimRight(o.BaseURL, "/"),
		apiKey:         o.APIKey,
		client:         client,
		maxTokensField: field,
		maxTokens:      o.MaxTokens,
		sendEffort:     o.SendEffort,
	}
}

func (p *OpenAICompatible) ID() string { return p.id }

// ── Request ────────────────────────────────────────────────────────────────────

type oaMessage struct {
	Role       string       `json:"role"`
	Content    any          `json:"content"` // string, []oaPart, or nil
	ToolCalls  []oaToolCall `json:"tool_calls,omitempty"`
	ToolCallID string       `json:"tool_call_id,omitempty"`
}

type oaPart struct {
	Type     string      `json:"type"`
	Text     string      `json:"text,omitempty"`
	ImageURL *oaImageURL `json:"image_url,omitempty"`
}

type oaImageURL struct {
	URL string `json:"url"`
}

type oaToolCall struct {
	ID       string     `json:"id"`
	Type     string     `json:"type"`
	Function oaFunction `json:"function"`
}

type oaFunction struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type oaTool struct {
	Type     string     `json:"type"`
	Function oaToolSpec `json:"function"`
}

type oaToolSpec struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters"`
}

// documentAsText is how an attached file's text reaches a model that has no
// document type of its own. The tag is the one the system prompt names.
func documentAsText(b Block) string {
	title := strings.ReplaceAll(b.Title, `"`, "'")
	return fmt.Sprintf("<document title=\"%s\">\n%s\n</document>", title, b.Text)
}

// toOpenAIMessages translates the gateway's messages into Chat Completions
// messages. The differences that matter:
//   - a tool result is its own message with role "tool", and all of a turn's
//     tool results must directly follow the assistant message that asked for
//     them, before any other user content;
//   - an assistant message carries its tool calls beside its text, with the
//     arguments as a JSON string;
//   - reasoning blocks are another provider's and are left out.
func toOpenAIMessages(system string, messages []Message) []oaMessage {
	out := make([]oaMessage, 0, len(messages)+1)
	if strings.TrimSpace(system) != "" {
		out = append(out, oaMessage{Role: "system", Content: system})
	}
	for _, m := range messages {
		switch m.Role {
		case RoleAssistant:
			var text strings.Builder
			var calls []oaToolCall
			for _, b := range m.Content {
				switch b.Type {
				case BlockText:
					text.WriteString(b.Text)
				case BlockToolUse:
					args := string(b.Input)
					if strings.TrimSpace(args) == "" {
						args = "{}"
					}
					calls = append(calls, oaToolCall{ID: b.ID, Type: "function", Function: oaFunction{Name: b.Name, Arguments: args}})
				}
			}
			msg := oaMessage{Role: "assistant", ToolCalls: calls}
			if text.Len() > 0 {
				msg.Content = text.String()
			} else if len(calls) == 0 {
				msg.Content = ""
			}
			out = append(out, msg)

		case RoleUser:
			var parts []oaPart
			for _, b := range m.Content {
				switch b.Type {
				case BlockToolResult:
					content := b.Content
					if b.IsError {
						content = "ERROR: " + content
					}
					out = append(out, oaMessage{Role: "tool", ToolCallID: b.ToolUseID, Content: content})
				case BlockText:
					parts = append(parts, oaPart{Type: "text", Text: b.Text})
				case BlockDocument:
					if b.Data != "" {
						parts = append(parts, oaPart{Type: "text", Text: fmt.Sprintf("[The attached file %q is a PDF, which this model cannot read directly.]", b.Title)})
					} else {
						parts = append(parts, oaPart{Type: "text", Text: documentAsText(b)})
					}
				case BlockImage:
					parts = append(parts, oaPart{Type: "image_url", ImageURL: &oaImageURL{URL: "data:" + b.MediaType + ";base64," + b.Data}})
				}
			}
			if len(parts) == 0 {
				continue
			}
			// Plain text is sent as a string: every compatible server accepts
			// that, while not all of them accept the array form.
			allText := true
			for _, p := range parts {
				if p.Type != "text" {
					allText = false
					break
				}
			}
			if allText {
				texts := make([]string, len(parts))
				for i, p := range parts {
					texts[i] = p.Text
				}
				out = append(out, oaMessage{Role: "user", Content: strings.Join(texts, "\n\n")})
			} else {
				out = append(out, oaMessage{Role: "user", Content: parts})
			}
		}
	}
	return out
}

func (p *OpenAICompatible) buildBody(req Request) ([]byte, error) {
	body := map[string]any{
		"model":          req.Model,
		"messages":       toOpenAIMessages(req.System, req.Messages),
		"stream":         true,
		"stream_options": map[string]any{"include_usage": true},
	}
	if p.maxTokens > 0 {
		body[p.maxTokensField] = p.maxTokens
	}
	if len(req.Tools) > 0 {
		tools := make([]oaTool, len(req.Tools))
		for i, t := range req.Tools {
			tools[i] = oaTool{Type: "function", Function: oaToolSpec{Name: t.Name, Description: t.Description, Parameters: t.InputSchema}}
		}
		body["tools"] = tools
	}
	if p.sendEffort && req.Effort != "" && reasoningModel(req.Model) {
		body["reasoning_effort"] = string(req.Effort)
	}
	return json.Marshal(body)
}

// reasoningModel: OpenAI models that accept reasoning_effort. Sending it to
// any other model is a 400, so the list is narrow on purpose.
func reasoningModel(model string) bool {
	m := strings.ToLower(model)
	return strings.HasPrefix(m, "gpt-5") || strings.HasPrefix(m, "o1") || strings.HasPrefix(m, "o3") || strings.HasPrefix(m, "o4")
}

// ── Response ───────────────────────────────────────────────────────────────────

type oaChunk struct {
	Choices []struct {
		Delta struct {
			Content          string `json:"content"`
			ReasoningContent string `json:"reasoning_content"`
			Reasoning        string `json:"reasoning"`
			ToolCalls        []struct {
				Index    int    `json:"index"`
				ID       string `json:"id"`
				Function struct {
					Name      string `json:"name"`
					Arguments string `json:"arguments"`
				} `json:"function"`
			} `json:"tool_calls"`
		} `json:"delta"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Usage *struct {
		PromptTokens        int64 `json:"prompt_tokens"`
		CompletionTokens    int64 `json:"completion_tokens"`
		PromptTokensDetails *struct {
			CachedTokens int64 `json:"cached_tokens"`
		} `json:"prompt_tokens_details"`
	} `json:"usage"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type pendingCall struct {
	index int // block index in the assistant message
	id    string
	name  string
	args  strings.Builder
}

func (p *OpenAICompatible) Stream(ctx context.Context, req Request, emit func(Event)) (Result, error) {
	body, err := p.buildBody(req)
	if err != nil {
		return Result{}, &Error{Code: CodeBadRequest, Message: "The request could not be prepared.", Cause: err}
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return Result{}, &Error{Code: CodeUnknown, Message: "The request could not be prepared.", Cause: err}
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream")
	if p.apiKey != "" {
		httpReq.Header.Set("Authorization", "Bearer "+p.apiKey)
	}

	resp, err := p.client.Do(httpReq)
	if err != nil {
		if ctx.Err() != nil {
			return Result{}, ctx.Err()
		}
		return Result{}, &Error{Code: CodeUnavailable, Message: "The model could not be reached.", Retryable: true, Cause: err}
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return Result{}, classifyHTTPError(resp)
	}

	var (
		result    = Result{StopReason: StopEndTurn}
		nextIndex = 0
		textIndex = -1
		thinkIdx  = -1
		calls     = map[int]*pendingCall{} // keyed by the provider's own tool-call index
		order     []int
		finish    string
	)

	reader := bufio.NewReaderSize(resp.Body, 64*1024)
	for {
		line, readErr := reader.ReadString('\n')
		if trimmed := strings.TrimSpace(line); strings.HasPrefix(trimmed, "data:") {
			data := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
			if data == "[DONE]" {
				break
			}
			var chunk oaChunk
			// One unreadable line must not end an otherwise good answer, so a
			// line that does not parse is skipped rather than treated as fatal.
			if json.Unmarshal([]byte(data), &chunk) != nil {
				chunk = oaChunk{}
			}
			if chunk.Error != nil {
				return result, &Error{Code: CodeUnavailable, Message: chunk.Error.Message}
			}
			if chunk.Usage != nil {
				result.Usage.InputTokens = chunk.Usage.PromptTokens
				result.Usage.OutputTokens = chunk.Usage.CompletionTokens
				if chunk.Usage.PromptTokensDetails != nil {
					result.Usage.CachedTokens = chunk.Usage.PromptTokensDetails.CachedTokens
				}
			}
			for _, choice := range chunk.Choices {
				if r := choice.Delta.ReasoningContent + choice.Delta.Reasoning; r != "" {
					if thinkIdx < 0 {
						thinkIdx = nextIndex
						nextIndex++
					}
					emit(Event{Type: EventThinking, Index: thinkIdx, Text: r})
				}
				if choice.Delta.Content != "" {
					if textIndex < 0 {
						textIndex = nextIndex
						nextIndex++
					}
					emit(Event{Type: EventText, Index: textIndex, Text: choice.Delta.Content})
				}
				for _, tc := range choice.Delta.ToolCalls {
					call, seen := calls[tc.Index]
					if !seen {
						call = &pendingCall{index: nextIndex}
						nextIndex++
						calls[tc.Index] = call
						order = append(order, tc.Index)
					}
					if tc.ID != "" {
						call.id = tc.ID
					}
					if tc.Function.Name != "" {
						call.name += tc.Function.Name
					}
					call.args.WriteString(tc.Function.Arguments)
					if !seen && call.name != "" {
						emit(Event{Type: EventToolStart, Index: call.index, ID: call.id, Name: call.name})
					}
				}
				if choice.FinishReason != "" {
					finish = choice.FinishReason
				}
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			if ctx.Err() != nil {
				return result, ctx.Err()
			}
			return result, &Error{Code: CodeUnavailable, Message: "The connection to the model was interrupted.", Cause: readErr}
		}
	}

	for n, key := range order {
		call := calls[key]
		ev := Event{Type: EventToolUse, Index: call.index, ID: call.id, Name: call.name}
		if ev.ID == "" {
			// Some servers omit ids. The id only has to match the result we send
			// back within this conversation, so a locally unique one is enough.
			ev.ID = fmt.Sprintf("call_%d_%d", time.Now().UnixNano(), n)
		}
		args := strings.TrimSpace(call.args.String())
		if args == "" {
			args = "{}"
		}
		if json.Valid([]byte(args)) {
			ev.Input = json.RawMessage(args)
		} else {
			ev.InvalidJSON = args
		}
		emit(ev)
	}

	switch {
	case len(order) > 0:
		// Decided by what arrived, not by finish_reason: some servers report
		// "stop" on a turn that contains tool calls.
		result.StopReason = StopToolUse
	case finish == "length":
		result.StopReason = StopMaxTokens
	case finish == "content_filter":
		result.StopReason = StopRefusal
	}
	return result, nil
}

// classifyHTTPError turns a failed response into something the browser can act
// on. The provider's own message is passed along for request errors (it names
// what was wrong) and replaced for auth errors (it is about the operator's key,
// which is not the person's business or problem).
func classifyHTTPError(resp *http.Response) *Error {
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 16*1024))
	var parsed struct {
		Error json.RawMessage `json:"error"`
	}
	message := ""
	if json.Unmarshal(raw, &parsed) == nil && len(parsed.Error) > 0 {
		var obj struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(parsed.Error, &obj) == nil && obj.Message != "" {
			message = obj.Message
		} else {
			var s string
			if json.Unmarshal(parsed.Error, &s) == nil {
				message = s
			}
		}
	}
	if message == "" {
		message = strings.TrimSpace(string(raw))
	}
	if len(message) > 400 {
		message = message[:400]
	}
	cause := fmt.Errorf("http %d: %s", resp.StatusCode, message)

	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return &Error{Code: CodeAuth, Message: "This model is not available right now. The server's access to it was refused.", Cause: cause}
	case resp.StatusCode == http.StatusTooManyRequests:
		retry := 0
		if v, err := strconv.Atoi(resp.Header.Get("Retry-After")); err == nil && v > 0 {
			retry = v
		}
		return &Error{Code: CodeRateLimited, Message: "The model is receiving too many requests. Try again in a moment.", RetryAfter: retry, Cause: cause}
	case resp.StatusCode >= 500:
		return &Error{Code: CodeUnavailable, Message: "The model is temporarily unavailable.", Retryable: true, Cause: cause}
	default:
		if message == "" {
			message = "The model rejected the request."
		}
		return &Error{Code: CodeBadRequest, Message: message, Cause: cause}
	}
}

// ListModels reports the model ids this key can use.
func (p *OpenAICompatible) ListModels(ctx context.Context) ([]string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.baseURL+"/models", nil)
	if err != nil {
		return nil, err
	}
	if p.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+p.apiKey)
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("list models: http %d", resp.StatusCode)
	}
	var out struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4*1024*1024)).Decode(&out); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(out.Data))
	for _, m := range out.Data {
		ids = append(ids, m.ID)
	}
	return ids, nil
}
