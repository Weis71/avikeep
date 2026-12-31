package gateway

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"google.golang.org/genai"
)

// Gemini is the Google provider, through the official genai SDK.
type Gemini struct {
	client    *genai.Client
	maxTokens int32
}

func NewGemini(ctx context.Context, apiKey string) (*Gemini, error) {
	return newGemini(ctx, apiKey, "")
}

// newGemini takes a base URL so tests can point the SDK at a local server.
func newGemini(ctx context.Context, apiKey, baseURL string) (*Gemini, error) {
	if apiKey == "" {
		return nil, errors.New("gemini: no API key")
	}
	cfg := &genai.ClientConfig{APIKey: apiKey, Backend: genai.BackendGeminiAPI}
	if baseURL != "" {
		cfg.HTTPOptions = genai.HTTPOptions{BaseURL: baseURL}
	}
	client, err := genai.NewClient(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("gemini: %w", err)
	}
	return &Gemini{client: client, maxTokens: 32768}, nil
}

func (p *Gemini) ID() string { return "gemini" }

func (p *Gemini) ListModels(ctx context.Context) ([]string, error) {
	var ids []string
	for m, err := range p.client.Models.All(ctx) {
		if err != nil {
			return ids, err
		}
		ids = append(ids, strings.TrimPrefix(m.Name, "models/"))
	}
	return ids, nil
}

// Gemini needs a thought signature on every function call it made in the
// current turn (the newer models refuse a turn without them). A call that came
// from another provider has none; Google documents this placeholder for
// exactly that case: history that was not produced by Gemini.
const geminiForeignSignature = "skip_thought_signature_validator"

func toGeminiContents(model string, messages []Message) []*genai.Content {
	// A function response must name its function, and our tool results only
	// carry the call's id, so remember which id was which function.
	names := map[string]string{}
	native := map[string]bool{}
	for _, m := range messages {
		for _, b := range m.Content {
			if b.Type == BlockToolUse {
				names[b.ID] = b.Name
				if b.Meta != nil && b.Meta["gemini_native_id"] == "1" {
					native[b.ID] = true
				}
			}
		}
	}
	needsSignatures := strings.HasPrefix(model, "gemini-3") || strings.HasPrefix(model, "gemini-4")

	out := make([]*genai.Content, 0, len(messages))
	for _, m := range messages {
		var parts []*genai.Part
		for _, b := range m.Content {
			switch b.Type {
			case BlockText:
				if strings.TrimSpace(b.Text) != "" {
					parts = append(parts, &genai.Part{Text: b.Text})
				}
			case BlockImage:
				if data, err := base64.StdEncoding.DecodeString(b.Data); err == nil {
					parts = append(parts, &genai.Part{InlineData: &genai.Blob{MIMEType: b.MediaType, Data: data}})
				}
			case BlockDocument:
				if b.Data != "" {
					if data, err := base64.StdEncoding.DecodeString(b.Data); err == nil {
						parts = append(parts, &genai.Part{Text: fmt.Sprintf("The attached file %q follows.", b.Title)})
						parts = append(parts, &genai.Part{InlineData: &genai.Blob{MIMEType: "application/pdf", Data: data}})
					}
				} else {
					parts = append(parts, &genai.Part{Text: documentAsText(b)})
				}
			case BlockToolUse:
				var args map[string]any
				if len(b.Input) > 0 {
					_ = json.Unmarshal(b.Input, &args)
				}
				if args == nil {
					args = map[string]any{}
				}
				call := &genai.FunctionCall{Name: b.Name, Args: args}
				if native[b.ID] {
					call.ID = b.ID
				}
				part := &genai.Part{FunctionCall: call}
				if owned(b, "gemini") && b.Meta["gemini_signature"] != "" {
					if sig, err := base64.StdEncoding.DecodeString(b.Meta["gemini_signature"]); err == nil {
						part.ThoughtSignature = sig
					}
				} else if needsSignatures {
					part.ThoughtSignature = []byte(geminiForeignSignature)
				}
				parts = append(parts, part)
			case BlockToolResult:
				resp := &genai.FunctionResponse{Name: names[b.ToolUseID]}
				if resp.Name == "" {
					resp.Name = "tool"
				}
				if native[b.ToolUseID] {
					resp.ID = b.ToolUseID
				}
				if b.IsError {
					resp.Response = map[string]any{"error": b.Content}
				} else {
					resp.Response = map[string]any{"output": b.Content}
				}
				parts = append(parts, &genai.Part{FunctionResponse: resp})
			}
		}
		if len(parts) == 0 {
			continue
		}
		role := genai.RoleUser
		if m.Role == RoleAssistant {
			role = genai.RoleModel
		}
		out = append(out, &genai.Content{Role: string(role), Parts: parts})
	}
	return out
}

func toGeminiTools(tools []Tool) ([]*genai.Tool, error) {
	if len(tools) == 0 {
		return nil, nil
	}
	decls := make([]*genai.FunctionDeclaration, 0, len(tools))
	for _, t := range tools {
		var schema map[string]any
		if err := json.Unmarshal(t.InputSchema, &schema); err != nil {
			return nil, fmt.Errorf("tool %s: input_schema: %w", t.Name, err)
		}
		decls = append(decls, &genai.FunctionDeclaration{Name: t.Name, Description: t.Description, ParametersJsonSchema: schema})
	}
	return []*genai.Tool{{FunctionDeclarations: decls}}, nil
}

func (p *Gemini) Stream(ctx context.Context, req Request, emit func(Event)) (Result, error) {
	tools, err := toGeminiTools(req.Tools)
	if err != nil {
		return Result{}, &Error{Code: CodeBadRequest, Message: "The request could not be prepared.", Cause: err}
	}
	config := &genai.GenerateContentConfig{
		MaxOutputTokens: p.maxTokens,
		Tools:           tools,
		ThinkingConfig:  &genai.ThinkingConfig{IncludeThoughts: true},
	}
	if strings.TrimSpace(req.System) != "" {
		config.SystemInstruction = &genai.Content{Parts: []*genai.Part{{Text: req.System}}}
	}

	var (
		result    = Result{StopReason: StopEndTurn}
		next      = 0
		textIdx   = -1
		thinkIdx  = -1
		calls     = 0
		finish    genai.FinishReason
		blockedBy string
		// Ids made up for unnumbered calls must stay unique across the whole
		// conversation, not just this turn: results are matched to calls by id.
		turnTag = randomTag()
	)

	for resp, streamErr := range p.client.Models.GenerateContentStream(ctx, req.Model, toGeminiContents(req.Model, req.Messages), config) {
		if streamErr != nil {
			if ctx.Err() != nil {
				return result, ctx.Err()
			}
			return result, classifyGeminiError(streamErr)
		}
		if resp == nil {
			continue
		}
		if resp.UsageMetadata != nil {
			result.Usage.InputTokens = int64(resp.UsageMetadata.PromptTokenCount)
			result.Usage.OutputTokens = int64(resp.UsageMetadata.CandidatesTokenCount + resp.UsageMetadata.ThoughtsTokenCount)
			result.Usage.CachedTokens = int64(resp.UsageMetadata.CachedContentTokenCount)
		}
		if resp.PromptFeedback != nil && resp.PromptFeedback.BlockReason != "" {
			blockedBy = string(resp.PromptFeedback.BlockReason)
		}
		if len(resp.Candidates) == 0 {
			continue
		}
		cand := resp.Candidates[0]
		if cand.FinishReason != "" {
			finish = cand.FinishReason
		}
		if cand.Content == nil {
			continue
		}
		for _, part := range cand.Content.Parts {
			switch {
			case part.FunctionCall != nil:
				calls++
				fc := part.FunctionCall
				id := fc.ID
				meta := map[string]string{"provider": "gemini"}
				if id != "" {
					meta["gemini_native_id"] = "1"
				} else {
					// Gemini often leaves calls unnumbered and matches responses
					// by name and order. The browser needs an id to pair the
					// result with the call, so one is made here.
					id = fmt.Sprintf("gemini_%s_%d", turnTag, calls)
				}
				if len(part.ThoughtSignature) > 0 {
					meta["gemini_signature"] = base64.StdEncoding.EncodeToString(part.ThoughtSignature)
				}
				args := fc.Args
				if args == nil {
					args = map[string]any{}
				}
				raw, _ := json.Marshal(args)
				idx := next
				next++
				textIdx = -1 // text after a call is a new block
				emit(Event{Type: EventToolStart, Index: idx, ID: id, Name: fc.Name})
				emit(Event{Type: EventToolUse, Index: idx, ID: id, Name: fc.Name, Input: raw, Meta: meta})
			case part.Thought && part.Text != "":
				if thinkIdx < 0 {
					thinkIdx = next
					next++
				}
				emit(Event{Type: EventThinking, Index: thinkIdx, Text: part.Text})
			case part.Text != "":
				if textIdx < 0 {
					textIdx = next
					next++
				}
				emit(Event{Type: EventText, Index: textIdx, Text: part.Text})
			}
		}
	}

	switch {
	case calls > 0:
		result.StopReason = StopToolUse
	case blockedBy != "":
		result.StopReason = StopRefusal
		emit(Event{Type: EventNotice, Code: "refusal", Message: strings.ToLower(blockedBy)})
	case finish == genai.FinishReasonMaxTokens:
		result.StopReason = StopMaxTokens
	case finish == genai.FinishReasonSafety || finish == genai.FinishReasonProhibitedContent ||
		finish == genai.FinishReasonBlocklist || finish == genai.FinishReasonSPII || finish == genai.FinishReasonRecitation:
		result.StopReason = StopRefusal
		emit(Event{Type: EventNotice, Code: "refusal", Message: strings.ToLower(string(finish))})
	case finish == genai.FinishReasonMalformedFunctionCall:
		return result, &Error{Code: CodeBadRequest, Message: "The model produced a tool call that could not be read. Try again, or rephrase the request."}
	}
	return result, nil
}

func randomTag() string {
	var b [6]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(b[:])
}

func classifyGeminiError(err error) error {
	var apiErr genai.APIError
	if errors.As(err, &apiErr) {
		return withRetryDelay(classifyGeminiAPIError(apiErr.Code, apiErr.Message, err), apiErr.Details)
	}
	var apiErrPtr *genai.APIError
	if errors.As(err, &apiErrPtr) && apiErrPtr != nil {
		return withRetryDelay(classifyGeminiAPIError(apiErrPtr.Code, apiErrPtr.Message, err), apiErrPtr.Details)
	}
	var netErr net.Error
	if errors.As(err, &netErr) || errors.Is(err, context.DeadlineExceeded) {
		return &Error{Code: CodeUnavailable, Message: "The model could not be reached.", Retryable: true, Cause: err}
	}
	return &Error{Code: CodeUnavailable, Message: "The model could not complete the request.", Cause: err}
}

// withRetryDelay copies the wait Google asks for on a rate limit (a
// google.rpc.RetryInfo detail, "retryDelay": "31s") into the error, so the
// person is told how long to wait instead of guessing.
func withRetryDelay(err error, details []map[string]any) error {
	var gerr *Error
	if !errors.As(err, &gerr) || gerr.Code != CodeRateLimited {
		return err
	}
	for _, d := range details {
		if t, _ := d["@type"].(string); !strings.HasSuffix(t, "RetryInfo") {
			continue
		}
		if s, _ := d["retryDelay"].(string); s != "" {
			if dur, perr := time.ParseDuration(s); perr == nil && dur > 0 {
				gerr.RetryAfter = int(dur.Round(time.Second) / time.Second)
				if gerr.RetryAfter == 0 {
					gerr.RetryAfter = 1
				}
			}
		}
	}
	return err
}

func classifyGeminiAPIError(code int, message string, cause error) error {
	switch {
	case code == http.StatusUnauthorized || code == http.StatusForbidden:
		return &Error{Code: CodeAuth, Message: "This model is not available right now. The server's access to it was refused.", Cause: cause}
	case code == http.StatusTooManyRequests:
		return &Error{Code: CodeRateLimited, Message: "The model is receiving too many requests, or its daily allowance is used up. Try again later or pick another model.", Cause: cause}
	case code >= 500:
		// Mostly 503 "high demand", which Google says is usually brief.
		return &Error{Code: CodeUnavailable, Message: "The model is busy right now. Try again in a moment, or pick another model.", Retryable: true, Cause: cause}
	default:
		if strings.TrimSpace(message) == "" {
			message = "The model rejected the request."
		}
		return &Error{Code: CodeBadRequest, Message: message, Cause: cause}
	}
}
