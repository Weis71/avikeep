package api

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"

	"avikeep/internal/ai/gateway"
)

// A turn is put together by the browser, so nothing about it is taken for
// granted. What is wrong is refused here, with a code the browser has words
// for, instead of failing in an AI service's words.

const (
	aiRequestMost    = 32 << 20 // what one turn may weigh as a whole
	aiMessagesMost   = 400
	aiTextMost       = 6 << 20  // bytes, all of it
	aiFilesMost      = 24 << 20 // characters, all attachments together
	aiImageMost      = 8 << 20  // bytes, one picture
	aiPDFMost        = 20 << 20
	aiToolsMost      = 40
	aiToolSchemaMost = 16 << 10
	aiToolTextMost   = 4000
	aiNameMost       = 300
)

var (
	aiToolName = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
	aiLanguage = regexp.MustCompile(`^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$`)
	aiPictures = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true}
)

type aiRequest struct {
	Model string `json:"model"`
	// Agent selects an agent ("xwork"), which has a model of its own.
	Agent    string            `json:"agent"`
	Mode     string            `json:"mode"`
	Language string            `json:"language"`
	Messages []gateway.Message `json:"messages"`
	Tools    []gateway.Tool    `json:"tools"`
}

// aiProblem is why a turn is refused.
type aiProblem struct {
	code, text string
	most       int64
}

func (p *aiProblem) more() gin.H {
	if p.most > 0 {
		return gin.H{"most": p.most}
	}
	return gin.H{}
}

func malformed(text string) *aiProblem { return &aiProblem{"INVALID_REQUEST", text, 0} }

var (
	aiNoAgent    = &aiProblem{"MODEL_NO_TOOLS", "this model cannot work as an agent", 0}
	aiNoPictures = &aiProblem{"MODEL_NO_IMAGES", "this model cannot read pictures", 0}
	aiNoPDF      = &aiProblem{"MODEL_NO_PDF", "this model cannot read PDF files", 0}
	aiPicture    = &aiProblem{"IMAGE_UNREADABLE", "a picture is not a PNG, JPEG, GIF or WebP, or it is too large", aiImageMost}
	aiPDF        = &aiProblem{"PDF_UNREADABLE", "a PDF is damaged or too large", aiPDFMost}
	aiLong       = &aiProblem{"CONVERSATION_TOO_LONG", "this conversation is too long to go on, start a new one", 0}
	aiFiles      = &aiProblem{"ATTACHMENTS_TOO_LARGE", "the files in this conversation are too large together", aiFilesMost}
)

// check looks at everything in a turn. xwork: tools may hand over files; only
// XWork's provider reads them, for others they would be lost without a word.
func (r *aiRequest) check(m gateway.Model, xwork bool) *aiProblem {
	if r.Mode == "" {
		r.Mode = gateway.ModeChat
	}
	if !aiLanguage.MatchString(r.Language) {
		r.Language = "" // it goes into the instructions
	}
	switch {
	case r.Mode != gateway.ModeChat && r.Mode != gateway.ModeAgent:
		return malformed("there is no such mode")
	case r.Mode == gateway.ModeAgent && !m.Tools:
		return aiNoAgent
	case r.Mode == gateway.ModeChat && len(r.Tools) > 0:
		return malformed("tools are for agents")
	case xwork && len(r.Tools) == 0:
		return malformed("XWork needs its tools")
	case len(r.Messages) == 0:
		return malformed("the conversation is empty")
	case len(r.Messages) > aiMessagesMost:
		return aiLong
	case r.Messages[0].Role != gateway.RoleUser || r.Messages[len(r.Messages)-1].Role != gateway.RoleUser:
		return malformed("a conversation starts and ends with a message of the person")
	}
	if p := checkTools(r.Tools); p != nil {
		return p
	}
	if p := checkCalls(r.Messages); p != nil {
		return p
	}
	var text, files int
	for _, message := range r.Messages {
		if message.Role != gateway.RoleUser && message.Role != gateway.RoleAssistant {
			return malformed("a message is from the person or from the model")
		}
		for _, b := range message.Content {
			if p := r.checkBlock(m, xwork, message.Role == gateway.RoleUser, b); p != nil {
				return p
			}
			text += len(b.Text) + len(b.Thinking) + len(b.Signature) + len(b.Content) + len(b.Input) + len(b.Title)
			for name, v := range b.Meta {
				text += len(name) + len(v)
			}
			files += len(b.Data)
		}
	}
	switch {
	case text > aiTextMost:
		return aiLong
	case files > aiFilesMost:
		return aiFiles
	}
	return nil
}

func checkTools(tools []gateway.Tool) *aiProblem {
	if len(tools) > aiToolsMost {
		return malformed("too many tools")
	}
	seen := map[string]bool{}
	for _, t := range tools {
		var schema struct {
			Type string `json:"type"`
		}
		switch {
		case !aiToolName.MatchString(t.Name) || seen[t.Name]:
			return malformed("a tool has no valid name of its own")
		case len(t.Description) > aiToolTextMost || len(t.InputSchema) > aiToolSchemaMost:
			return malformed("a tool is described at too great length")
		case json.Unmarshal(t.InputSchema, &schema) != nil || schema.Type != "object":
			return malformed("a tool does not say what it takes")
		}
		seen[t.Name] = true
	}
	return nil
}

// checkCalls makes sure that every call of a tool has its result in the next
// message, and every result its call in the one before.
func checkCalls(messages []gateway.Message) *aiProblem {
	open := map[string]bool{}
	for _, message := range messages {
		asked := map[string]bool{}
		for _, b := range message.Content {
			switch b.Type {
			case gateway.BlockToolUse:
				asked[b.ID] = true
			case gateway.BlockToolResult:
				if !open[b.ToolUseID] {
					return malformed("a tool's result belongs to no call")
				}
				delete(open, b.ToolUseID)
			}
		}
		if len(open) > 0 {
			return malformed("a tool's call has no result")
		}
		open = asked
	}
	return nil
}

// checkBlock looks at one part of a message, of the person or of the model.
func (r *aiRequest) checkBlock(m gateway.Model, xwork, person bool, b gateway.Block) *aiProblem {
	if len(b.Title) > aiNameMost {
		return malformed("a file has too long a name")
	}
	if b.Type == gateway.BlockText {
		return nil
	}
	switch {
	case person && b.Type == gateway.BlockImage:
		return checkFile(m, b, false)
	case person && b.Type == gateway.BlockDocument: // its text, or the PDF itself
		if b.Data == "" {
			return nil
		}
		if b.MediaType == "" {
			b.MediaType = "application/pdf"
		}
		return checkFile(m, b, true)
	case person && b.Type == gateway.BlockToolResult:
		switch {
		case r.Mode != gateway.ModeAgent:
			return malformed("results of tools are for agents")
		case b.Data == "":
			return nil
		case !xwork:
			return malformed("this model takes no files from tools")
		}
		return checkFile(m, b, b.MediaType == "application/pdf")
	case !person && b.Type == gateway.BlockToolUse:
		if r.Mode != gateway.ModeAgent || b.ID == "" || len(b.ID) > 200 || !aiToolName.MatchString(b.Name) || len(b.Input) > 0 && !json.Valid(b.Input) {
			return malformed("a tool's call cannot be read")
		}
		return nil
	case !person && (b.Type == gateway.BlockThinking || b.Type == gateway.BlockRedactedThinking || b.Type == gateway.BlockFallback):
		return nil // the service that wrote them checks them
	}
	return malformed("a message has a part that does not belong there")
}

// checkFile looks at an attached picture or PDF.
func checkFile(m gateway.Model, b gateway.Block, pdf bool) *aiProblem {
	if pdf {
		switch {
		case !m.PDF:
			return aiNoPDF
		case b.MediaType != "application/pdf" || !base64Within(b.Data, aiPDFMost):
			return aiPDF
		}
		return nil
	}
	switch {
	case !m.Vision:
		return aiNoPictures
	case !aiPictures[b.MediaType] || !base64Within(b.Data, aiImageMost):
		return aiPicture
	}
	return nil
}

// base64Within reports whether s is the base64 of at least one and at most so
// many bytes. It does not keep them.
func base64Within(s string, most int64) bool {
	if strings.ContainsAny(s, "\r\n") { // Go's decoder skips line breaks
		return false
	}
	n, err := io.Copy(io.Discard, base64.NewDecoder(base64.StdEncoding.Strict(), strings.NewReader(s)))
	return err == nil && n > 0 && n <= most
}
