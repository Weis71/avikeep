// Package gateway is the server side of AVIkeep AI's chat and agent features: a
// stateless, streaming relay between the browser and an AI provider.
//
// WHAT IT IS AND, MORE IMPORTANTLY, WHAT IT IS NOT
// ────────────────────────────────────────────────
// The agent works for one person, with that person's rights, and part of what it
// works on (Workspace documents) is end-to-end encrypted: this server only has
// ciphertext of it. So the agent does not run here. It runs in the person's
// browser, which has their session and their keys: the browser executes every
// tool, asks for consent before a file's or document's text is shared and for
// approval before anything is changed, and encrypts the documents it writes.
//
// What the browser cannot do is hold a provider's API key. That is this
// package's whole job: take one model turn's worth of conversation from the
// browser, hand it to the chosen provider with the key attached, and stream the
// answer back. It keeps nothing. No conversation is stored here (history is kept
// by the browser, encrypted), no message content is logged, and the tools the
// model asks for are returned to the browser to run, never run here.
//
// One honest consequence follows, and the interface says so to the person using
// it: text that someone chooses to share with a model passes through this
// process, in memory, on its way to the provider. It is not written anywhere.
//
// ONE WIRE FORMAT, MANY PROVIDERS
// ───────────────────────────────
// The browser speaks a single format (the types in this file) whichever model
// is selected. Each provider translates it to and from its own API, so adding a
// provider is one file implementing Provider, and nothing in the browser
// changes.
package gateway

import (
	"context"
	"encoding/json"
	"fmt"
)

// Role is who a message is from. Tool results travel in user messages, the way
// every provider's API expects them to.
type Role string

const (
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

// Block types. A message's content is a list of blocks.
const (
	BlockText             = "text"
	BlockImage            = "image"             // base64 picture the person attached
	BlockDocument         = "document"          // text of an attached file, or a PDF as base64
	BlockThinking         = "thinking"          // a model's reasoning summary, returned so it can be sent back unchanged
	BlockRedactedThinking = "redacted_thinking" // opaque reasoning, likewise only echoed
	BlockToolUse          = "tool_use"          // the model asks the browser to run a tool
	BlockToolResult       = "tool_result"       // the browser's answer
	// BlockFallback marks where another model took over a turn after the
	// requested one declined it. Only the provider that produced it reads it.
	BlockFallback = "fallback"
)

// Block is one piece of a message. Which fields are meaningful depends on Type;
// the rest are empty and omitted on the wire.
type Block struct {
	Type string `json:"type"`

	// text; and document, when the file was turned into text in the browser.
	Text string `json:"text,omitempty"`

	// image, and document when it is a PDF sent as-is.
	MediaType string `json:"media_type,omitempty"`
	Data      string `json:"data,omitempty"`
	// document: the file's name, so the model can refer to it.
	Title string `json:"title,omitempty"`

	// thinking. These are produced by a provider and must come back exactly as
	// they were sent: the signature authenticates the block, and a model may
	// refuse a conversation whose earlier reasoning was altered.
	Thinking  string `json:"thinking,omitempty"`
	Signature string `json:"signature,omitempty"`

	// tool_use.
	ID    string          `json:"id,omitempty"`
	Name  string          `json:"name,omitempty"`
	Input json.RawMessage `json:"input,omitempty"`
	// InvalidJSON carries a tool input the model produced that is not valid
	// JSON. The browser does not run the tool; it tells the model so.
	InvalidJSON string `json:"invalid_json,omitempty"`
	// Meta is provider-owned data that has to accompany this block when it is
	// sent back (for example a reasoning signature attached to a tool call).
	// The browser stores and returns it without looking inside.
	Meta map[string]string `json:"meta,omitempty"`

	// tool_result.
	ToolUseID string `json:"tool_use_id,omitempty"`
	Content   string `json:"content,omitempty"`
	IsError   bool   `json:"is_error,omitempty"`
}

// Message is one turn.
type Message struct {
	Role    Role    `json:"role"`
	Content []Block `json:"content"`
}

// Tool describes something the BROWSER can do for the model. The schema is JSON
// Schema for an object.
type Tool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"input_schema"`
}

// Effort is how hard a model should think, for providers that take the hint.
type Effort string

const (
	EffortLow    Effort = "low"
	EffortMedium Effort = "medium"
	EffortHigh   Effort = "high"
)

// Request is one model turn, already validated by the HTTP layer.
type Request struct {
	// Model is the provider's own id for the model (no "provider/" prefix).
	Model    string
	System   string
	Messages []Message
	Tools    []Tool
	Effort   Effort
}

// Event types, in the order a turn produces them.
const (
	EventStart     = "start"          // which model is answering
	EventText      = "text"           // a piece of visible text for block Index
	EventThinking  = "thinking"       // a piece of the reasoning summary for block Index (display only)
	EventBlock     = "block"          // a finished block the browser must keep verbatim (thinking, with its signature)
	EventToolStart = "tool_use_start" // the model has begun writing a tool call: lets the page show it straight away
	EventToolUse   = "tool_use"       // a complete tool call
	EventNotice    = "notice"         // something the person should know (a fallback model answered, say)
	EventUsage     = "usage"
	EventPing      = "ping" // keeps the connection open while a model thinks
	EventDone      = "done"
	EventError     = "error"
)

// Stop reasons, normalised across providers.
const (
	StopEndTurn   = "end_turn"
	StopToolUse   = "tool_use"
	StopMaxTokens = "max_tokens"
	StopRefusal   = "refusal"
)

// Event is one line of the response stream.
type Event struct {
	Type string `json:"type"`
	// Index is the position, within the assistant message being written, of the
	// block this event belongs to.
	Index int    `json:"index"`
	Text  string `json:"text,omitempty"`

	// tool_use_start and tool_use
	ID          string            `json:"id,omitempty"`
	Name        string            `json:"name,omitempty"`
	Input       json.RawMessage   `json:"input,omitempty"`
	InvalidJSON string            `json:"invalid_json,omitempty"`
	Meta        map[string]string `json:"meta,omitempty"`

	// block
	Block *Block `json:"block,omitempty"`

	// start, done
	Model      string `json:"model,omitempty"`
	Provider   string `json:"provider,omitempty"`
	StopReason string `json:"stop_reason,omitempty"`

	// usage
	Usage *Usage `json:"usage,omitempty"`

	// error, notice
	Code       string `json:"code,omitempty"`
	Message    string `json:"message,omitempty"`
	RetryAfter int    `json:"retry_after,omitempty"`
}

// Usage is what a turn cost, in the provider's own token counts.
type Usage struct {
	InputTokens  int64 `json:"input_tokens"`
	OutputTokens int64 `json:"output_tokens"`
	// CachedTokens is the part of the input served from the provider's prompt
	// cache, when it reports one.
	CachedTokens int64 `json:"cached_tokens,omitempty"`
}

// Result is how a turn ended.
type Result struct {
	StopReason string
	Usage      Usage
}

// Provider is one AI backend.
type Provider interface {
	// ID is the short name used in model ids: "anthropic", "openai", "gemini", ...
	ID() string
	// Stream runs one model turn, calling emit for each event as it happens.
	// emit is never called concurrently. A returned error means the turn could
	// not be completed; whatever was already emitted stays emitted.
	Stream(ctx context.Context, req Request, emit func(Event)) (Result, error)
}

// Error codes the browser can act on.
const (
	CodeRateLimited = "rate_limited" // the provider asked us to slow down
	CodeQuota       = "quota"        // this account's daily allowance is used up
	CodeAuth        = "auth"         // the server's API key was rejected: an operator problem, not the person's
	CodeBadRequest  = "bad_request"  // the provider refused the request as malformed (too long, unsupported input)
	CodeUnavailable = "unavailable"  // the provider is down or timed out
	CodeUnknown     = "error"
)

// Error is a provider failure, classified so the HTTP layer can report it in a
// way a person can act on without seeing a stack trace or a vendor's wording
// they did not ask for.
type Error struct {
	Code       string
	Message    string
	RetryAfter int // seconds, when the provider said
	// Retryable marks a failure worth one more attempt on the same provider
	// before giving up (a dropped connection, a 5xx).
	Retryable bool
	Cause     error
}

func (e *Error) Error() string {
	if e.Cause != nil {
		return fmt.Sprintf("%s: %s: %v", e.Code, e.Message, e.Cause)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *Error) Unwrap() error { return e.Cause }
