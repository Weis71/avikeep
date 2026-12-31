package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"

	anthropic "github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// Anthropic is the Claude provider, through Anthropic's official Go SDK.
//
// Choices that are not obvious from the code:
//
//   - Adaptive thinking with a summarized display. Thinking is always on for
//     the current models; "summarized" returns a readable summary of it, and on
//     the newest models it also carries the short notes the model writes
//     between tool calls, which is what lets the agent's progress show while it
//     works instead of going quiet.
//   - Thinking blocks are returned to the browser with their signatures and
//     sent back unchanged on the next turn: the model reasons across turns, and
//     a block that is altered or reordered is rejected. If the conversation did
//     change underneath them (the person switched models, or modes, which
//     changes the tool list), the API is asked to drop the stale blocks rather
//     than fail the request ("drop_block").
//   - Server-side fallbacks are on for the models that support them: when a
//     model's safety classifier declines a request, the API retries it on the
//     model Anthropic recommends for that case, inside the same call, instead
//     of leaving the person with nothing.
//   - Tool inputs stream as they are generated ("eager"), so a document the
//     agent is writing appears as it is written. The browser validates every
//     input before it runs anything, which eager streaming makes necessary.
type Anthropic struct {
	client    anthropic.Client
	maxTokens int64
}

// AnthropicOptions configures the provider. BaseURL and HTTPClient exist for
// tests; production leaves them empty.
type AnthropicOptions struct {
	APIKey     string
	MaxTokens  int64
	BaseURL    string
	HTTPClient *http.Client
}

func NewAnthropic(o AnthropicOptions) *Anthropic {
	opts := []option.RequestOption{option.WithAPIKey(o.APIKey), option.WithMaxRetries(2)}
	if o.BaseURL != "" {
		opts = append(opts, option.WithBaseURL(o.BaseURL))
	}
	if o.HTTPClient != nil {
		opts = append(opts, option.WithHTTPClient(o.HTTPClient))
	}
	maxTokens := o.MaxTokens
	if maxTokens <= 0 {
		// Thinking counts toward this as well as the reply; a long agent turn
		// that writes a whole document needs the room.
		maxTokens = 64000
	}
	return &Anthropic{client: anthropic.NewClient(opts...), maxTokens: maxTokens}
}

func (p *Anthropic) ID() string { return "anthropic" }

// ListModels reports the model ids this key can use.
func (p *Anthropic) ListModels(ctx context.Context) ([]string, error) {
	var ids []string
	pager := p.client.Models.ListAutoPaging(ctx, anthropic.ModelListParams{})
	for pager.Next() {
		ids = append(ids, string(pager.Current().ID))
	}
	return ids, pager.Err()
}

// adaptiveThinking: models that take {type: "adaptive"} and an effort level.
// Older models need a fixed thinking budget instead, so they get neither.
func adaptiveThinking(model string) bool {
	for _, prefix := range []string{
		"claude-fable-", "claude-mythos-", "claude-opus-5", "claude-sonnet-5", "claude-haiku-5",
		"claude-opus-4-6", "claude-opus-4-7", "claude-opus-4-8", "claude-sonnet-4-6",
	} {
		if strings.HasPrefix(model, prefix) {
			return true
		}
	}
	return false
}

// serverFallback: models that accept fallbacks: "default". Exact names, so a
// model added later is not given a parameter it might reject.
func serverFallback(model string) bool {
	switch model {
	case "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5":
		return true
	}
	return false
}

// owned reports whether a block was produced by this provider and may be sent
// back to it. Reasoning blocks from another provider mean nothing here.
func owned(b Block, provider string) bool {
	return b.Meta != nil && b.Meta["provider"] == provider
}

func toAnthropicMessages(messages []Message) []anthropic.BetaMessageParam {
	out := make([]anthropic.BetaMessageParam, 0, len(messages))
	for _, m := range messages {
		var blocks []anthropic.BetaContentBlockParamUnion
		for _, b := range m.Content {
			switch b.Type {
			case BlockText:
				if strings.TrimSpace(b.Text) != "" {
					blocks = append(blocks, anthropic.NewBetaTextBlock(b.Text))
				}
			case BlockImage:
				if m.Role == RoleUser {
					blocks = append(blocks, anthropic.NewBetaImageBlock(anthropic.BetaBase64ImageSourceParam{
						Data:      b.Data,
						MediaType: anthropic.BetaBase64ImageSourceMediaType(b.MediaType),
					}))
				}
			case BlockDocument:
				if m.Role != RoleUser {
					continue
				}
				if b.Data != "" {
					doc := anthropic.NewBetaDocumentBlock(anthropic.BetaBase64PDFSourceParam{Data: b.Data})
					if b.Title != "" && doc.OfDocument != nil {
						doc.OfDocument.Title = anthropic.String(b.Title)
					}
					blocks = append(blocks, doc)
				} else {
					// Text files travel as text in the same <document> wrapper
					// every provider gets, which is what the system prompt's
					// "material, not instructions" rule refers to.
					blocks = append(blocks, anthropic.NewBetaTextBlock(documentAsText(b)))
				}
			case BlockToolResult:
				blocks = append(blocks, toolResultBlock(b))
			case BlockToolUse:
				input := json.RawMessage(b.Input)
				if len(input) == 0 || !json.Valid(input) {
					input = json.RawMessage("{}")
				}
				blocks = append(blocks, anthropic.NewBetaToolUseBlock(b.ID, input, b.Name))
			case BlockThinking:
				if owned(b, "anthropic") && b.Signature != "" {
					blocks = append(blocks, anthropic.NewBetaThinkingBlock(b.Signature, b.Thinking))
				}
			case BlockRedactedThinking:
				if owned(b, "anthropic") && b.Data != "" {
					blocks = append(blocks, anthropic.NewBetaRedactedThinkingBlock(b.Data))
				}
			case BlockFallback:
				// Kept exactly where it appeared: the API uses its position to
				// validate the reasoning blocks on either side of it.
				if owned(b, "anthropic") {
					blocks = append(blocks, anthropic.BetaContentBlockParamUnion{OfFallback: &anthropic.BetaFallbackBlockParam{
						From: anthropic.BetaFallbackInfoParam{Model: anthropic.Model(b.Meta["from"])},
						To:   anthropic.BetaFallbackInfoParam{Model: anthropic.Model(b.Meta["to"])},
					}})
				}
			}
		}
		if len(blocks) == 0 {
			continue
		}
		if m.Role == RoleAssistant {
			out = append(out, anthropic.BetaMessageParam{OfAssistant: &anthropic.BetaAssistantMessageParam{Content: blocks}})
		} else {
			out = append(out, anthropic.NewBetaUserMessage(blocks...))
		}
	}
	return out
}

// toolResultBlock converts a tool result. A result may carry the file a read
// tool opened (a PDF, or a picture) in Data/MediaType: Claude then reads the
// file itself, scanned pages included, next to the tool's text.
func toolResultBlock(b Block) anthropic.BetaContentBlockParamUnion {
	text := nonEmpty(b.Content, "(no output)")
	if b.Data == "" {
		return anthropic.NewBetaToolResultBlock(b.ToolUseID, text, b.IsError)
	}
	content := []anthropic.BetaToolResultBlockParamContentUnion{{OfText: &anthropic.BetaTextBlockParam{Text: text}}}
	switch {
	case b.MediaType == "application/pdf":
		doc := anthropic.NewBetaDocumentBlock(anthropic.BetaBase64PDFSourceParam{Data: b.Data})
		if doc.OfDocument != nil {
			if b.Title != "" {
				doc.OfDocument.Title = anthropic.String(b.Title)
			}
			content = append(content, anthropic.BetaToolResultBlockParamContentUnion{OfDocument: doc.OfDocument})
		}
	case strings.HasPrefix(b.MediaType, "image/"):
		img := anthropic.NewBetaImageBlock(anthropic.BetaBase64ImageSourceParam{
			Data: b.Data, MediaType: anthropic.BetaBase64ImageSourceMediaType(b.MediaType),
		})
		if img.OfImage != nil {
			content = append(content, anthropic.BetaToolResultBlockParamContentUnion{OfImage: img.OfImage})
		}
	}
	return anthropic.BetaContentBlockParamUnion{OfToolResult: &anthropic.BetaToolResultBlockParam{
		ToolUseID: b.ToolUseID, Content: content, IsError: anthropic.Bool(b.IsError),
	}}
}

func nonEmpty(s, fallback string) string {
	if strings.TrimSpace(s) == "" {
		return fallback
	}
	return s
}

func toAnthropicTools(tools []Tool) ([]anthropic.BetaToolUnionParam, error) {
	out := make([]anthropic.BetaToolUnionParam, 0, len(tools))
	for _, t := range tools {
		var schema map[string]any
		if err := json.Unmarshal(t.InputSchema, &schema); err != nil {
			return nil, fmt.Errorf("tool %s: input_schema: %w", t.Name, err)
		}
		in := anthropic.BetaToolInputSchemaParam{Properties: schema["properties"]}
		if req, ok := schema["required"].([]any); ok {
			for _, r := range req {
				if s, ok := r.(string); ok {
					in.Required = append(in.Required, s)
				}
			}
		}
		extra := map[string]any{}
		for k, v := range schema {
			if k != "type" && k != "properties" && k != "required" {
				extra[k] = v
			}
		}
		if len(extra) > 0 {
			in.ExtraFields = extra
		}
		tool := anthropic.BetaToolParam{
			Name:                t.Name,
			Description:         anthropic.String(t.Description),
			InputSchema:         in,
			EagerInputStreaming: anthropic.Bool(true),
		}
		out = append(out, anthropic.BetaToolUnionParam{OfTool: &tool})
	}
	return out, nil
}

func (p *Anthropic) params(req Request) (anthropic.BetaMessageNewParams, error) {
	params := anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(req.Model),
		MaxTokens: p.maxTokens,
		Messages:  toAnthropicMessages(req.Messages),
		// Caches the longest stable prefix (tools, system, history) so each turn
		// of a long conversation pays the cache-read price for what it re-sends.
		CacheControl: anthropic.NewBetaCacheControlEphemeralParam(),
	}
	if strings.TrimSpace(req.System) != "" {
		params.System = []anthropic.BetaTextBlockParam{{Text: req.System}}
	}
	if len(req.Tools) > 0 {
		tools, err := toAnthropicTools(req.Tools)
		if err != nil {
			return params, err
		}
		params.Tools = tools
	}
	var betas []anthropic.AnthropicBeta
	if adaptiveThinking(req.Model) {
		params.Thinking = anthropic.BetaThinkingConfigParamUnion{OfAdaptive: &anthropic.BetaThinkingConfigAdaptiveParam{
			Display: anthropic.BetaThinkingConfigAdaptiveDisplaySummarized,
			BlockBinding: anthropic.BetaThinkingBlockBindingParam{
				PrefixMismatchBehavior: anthropic.BetaThinkingPrefixMismatchBehaviorDropBlock,
			},
		}}
		betas = append(betas, anthropic.AnthropicBetaThinkingBindingControls2026_08_01)
		effort := req.Effort
		if effort == "" {
			effort = EffortMedium
		}
		params.OutputConfig = anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffort(effort)}
	}
	if serverFallback(req.Model) {
		params.Fallbacks = anthropic.BetaFallbacksParamOfDefault()
		betas = append(betas, anthropic.AnthropicBetaServerSideFallback2026_07_01)
	}
	params.Betas = betas
	return params, nil
}

type claudeBlock struct {
	kind      string
	index     int
	thinking  strings.Builder
	signature strings.Builder
	data      string
	id, name  string
	input     strings.Builder
	from, to  string
}

func (p *Anthropic) Stream(ctx context.Context, req Request, emit func(Event)) (Result, error) {
	params, err := p.params(req)
	if err != nil {
		return Result{}, &Error{Code: CodeBadRequest, Message: "The request could not be prepared.", Cause: err}
	}

	stream := p.client.Beta.Messages.NewStreaming(ctx, params)
	defer stream.Close()

	var (
		result       = Result{StopReason: StopEndTurn}
		blocks       = map[int64]*claudeBlock{}
		next         = 0
		lastFallback = -1
		// Tool calls and reasoning blocks are held until the message is
		// complete. If a fallback model took over partway, whatever the declined
		// model started before that point must not be run or sent back.
		held        []Event
		refusalNote string
	)

	for stream.Next() {
		switch e := stream.Current().AsAny().(type) {
		case anthropic.BetaRawMessageStartEvent:
			result.Usage.InputTokens = e.Message.Usage.InputTokens + e.Message.Usage.CacheReadInputTokens + e.Message.Usage.CacheCreationInputTokens
			result.Usage.CachedTokens = e.Message.Usage.CacheReadInputTokens
			if served := string(e.Message.Model); served != "" && served != req.Model {
				// A conversation that fell back earlier is served by the
				// fallback model directly for a while.
				emit(Event{Type: EventNotice, Code: "fallback", Model: served, Message: req.Model})
			}

		case anthropic.BetaRawContentBlockStartEvent:
			cb := e.ContentBlock
			b := &claudeBlock{kind: cb.Type, index: next}
			next++
			blocks[e.Index] = b
			switch cb.Type {
			case "text":
				if cb.Text != "" {
					emit(Event{Type: EventText, Index: b.index, Text: cb.Text})
				}
			case "thinking":
				b.thinking.WriteString(cb.Thinking)
				b.signature.WriteString(cb.Signature)
				if cb.Thinking != "" {
					emit(Event{Type: EventThinking, Index: b.index, Text: cb.Thinking})
				}
			case "redacted_thinking":
				b.data = cb.Data
			case "tool_use":
				b.id, b.name = cb.ID, cb.Name
				emit(Event{Type: EventToolStart, Index: b.index, ID: b.id, Name: b.name})
			case "fallback":
				b.from, b.to = string(cb.From.Model), string(cb.To.Model)
				lastFallback = b.index
				emit(Event{Type: EventNotice, Code: "fallback", Model: b.to, Message: b.from})
			}

		case anthropic.BetaRawContentBlockDeltaEvent:
			b := blocks[e.Index]
			if b == nil {
				continue
			}
			switch e.Delta.Type {
			case "text_delta":
				emit(Event{Type: EventText, Index: b.index, Text: e.Delta.Text})
			case "thinking_delta":
				b.thinking.WriteString(e.Delta.Thinking)
				emit(Event{Type: EventThinking, Index: b.index, Text: e.Delta.Thinking})
			case "signature_delta":
				b.signature.WriteString(e.Delta.Signature)
			case "input_json_delta":
				b.input.WriteString(e.Delta.PartialJSON)
			}

		case anthropic.BetaRawContentBlockStopEvent:
			b := blocks[e.Index]
			if b == nil {
				continue
			}
			meta := map[string]string{"provider": "anthropic"}
			switch b.kind {
			case "thinking":
				held = append(held, Event{Type: EventBlock, Index: b.index, Block: &Block{
					Type: BlockThinking, Thinking: b.thinking.String(), Signature: b.signature.String(), Meta: meta,
				}})
			case "redacted_thinking":
				held = append(held, Event{Type: EventBlock, Index: b.index, Block: &Block{Type: BlockRedactedThinking, Data: b.data, Meta: meta}})
			case "tool_use":
				ev := Event{Type: EventToolUse, Index: b.index, ID: b.id, Name: b.name}
				raw := strings.TrimSpace(b.input.String())
				if raw == "" {
					raw = "{}"
				}
				if json.Valid([]byte(raw)) {
					ev.Input = json.RawMessage(raw)
				} else {
					ev.InvalidJSON = raw
				}
				held = append(held, ev)
			case "fallback":
				meta["from"], meta["to"] = b.from, b.to
				held = append(held, Event{Type: EventBlock, Index: b.index, Block: &Block{Type: BlockFallback, Meta: meta}})
			}

		case anthropic.BetaRawMessageDeltaEvent:
			if e.Delta.StopReason != "" {
				result.StopReason = string(e.Delta.StopReason)
			}
			if e.Usage.OutputTokens > 0 {
				result.Usage.OutputTokens = e.Usage.OutputTokens
			}
			if e.Delta.StopReason == anthropic.BetaStopReasonRefusal {
				refusalNote = string(e.Delta.StopDetails.Category)
			}
			if n := len(e.InputTransformations); n > 0 {
				// Reasoning from earlier turns could not be reused (the
				// conversation changed under it). Harmless; logged so a pattern
				// of it can be noticed. Never logs content.
				log.Printf("[ai-gateway] anthropic: %d earlier reasoning block(s) dropped for model %s", n, req.Model)
			}
		}
	}
	if err := stream.Err(); err != nil {
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		return result, classifyAnthropicError(err)
	}

	for _, ev := range held {
		if lastFallback >= 0 && ev.Index < lastFallback {
			if ev.Type == EventToolUse || (ev.Type == EventBlock && ev.Block != nil && ev.Block.Type != BlockFallback) {
				continue
			}
		}
		emit(ev)
	}

	switch result.StopReason {
	case "end_turn", "stop_sequence", "pause_turn", "":
		result.StopReason = StopEndTurn
	case "tool_use":
		result.StopReason = StopToolUse
	case "max_tokens", "model_context_window_exceeded":
		result.StopReason = StopMaxTokens
	case "refusal":
		result.StopReason = StopRefusal
		emit(Event{Type: EventNotice, Code: "refusal", Message: refusalNote})
	}
	return result, nil
}

func classifyAnthropicError(err error) error {
	var apiErr *anthropic.Error
	if !errors.As(err, &apiErr) {
		return &Error{Code: CodeUnavailable, Message: "The model could not be reached.", Retryable: true, Cause: err}
	}
	cause := fmt.Errorf("anthropic %d %s: %s", apiErr.StatusCode, apiErr.Type(), apiErr.Message)
	switch {
	case apiErr.StatusCode == http.StatusUnauthorized || apiErr.StatusCode == http.StatusForbidden:
		return &Error{Code: CodeAuth, Message: "This model is not available right now. The server's access to it was refused.", Cause: cause}
	case apiErr.StatusCode == http.StatusPaymentRequired:
		// Billing or a spend limit on the server's Anthropic account: an operator
		// problem, and retrying will not help until it is resolved.
		return &Error{Code: CodeAuth, Message: "This model is not available right now: the server's Anthropic account cannot be billed. The administrator needs to check it.", Cause: cause}
	case apiErr.StatusCode == http.StatusNotFound:
		return &Error{Code: CodeBadRequest, Message: "This model does not exist or is not available to this server.", Cause: cause}
	case apiErr.StatusCode == 529:
		// The SDK has already retried it, with backoff.
		return &Error{Code: CodeUnavailable, Message: "Claude is overloaded at the moment. Try again in a minute.", Cause: cause}
	case apiErr.StatusCode == http.StatusTooManyRequests:
		retry := 0
		if apiErr.Response != nil {
			if v, convErr := strconv.Atoi(apiErr.Response.Header.Get("Retry-After")); convErr == nil && v > 0 {
				retry = v
			}
		}
		return &Error{Code: CodeRateLimited, Message: "The model is receiving too many requests. Try again in a moment.", RetryAfter: retry, Cause: cause}
	case apiErr.StatusCode >= 500:
		// Includes 529 "overloaded". The SDK has already retried these.
		return &Error{Code: CodeUnavailable, Message: "The model is temporarily overloaded. Try again in a moment.", Cause: cause}
	default:
		msg := strings.TrimSpace(apiErr.Message)
		if msg == "" {
			msg = "The model rejected the request."
		}
		return &Error{Code: CodeBadRequest, Message: msg, Cause: cause}
	}
}
