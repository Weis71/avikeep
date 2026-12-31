// Package knowledge is what the assistant knows about AVIkeep: the articles of
// the Help Center in English, as frontend/scripts/export-kb.mjs writes them to
// kb.json from frontend/src/data/help/articles/. There is no second copy to keep
// in step by hand: after changing an article, run that script and rebuild the
// server.
//
// A model of another company gets all of it (ContextBlock); the small model a
// server runs itself gets the few articles that fit a question (Relevant).
package knowledge

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"
)

//go:embed kb.json
var kbJSON []byte

// Entry is one article (KnowledgeEntry in frontend/src/data/help/knowledge.ts).
type Entry struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Keywords []string `json:"keywords"`
	Text     string   `json:"text"`
	Page     string   `json:"page,omitempty"`
}

var entries []Entry

func init() {
	if err := json.Unmarshal(kbJSON, &entries); err != nil {
		panic("ai/knowledge: kb.json cannot be read: " + err.Error())
	}
}

// render writes articles as plain text for a model to read.
func render(entries []Entry) string {
	var b strings.Builder
	for _, e := range entries {
		fmt.Fprintf(&b, "### %s\n%s\n", e.Title, e.Text)
		if e.Page != "" {
			fmt.Fprintf(&b, "Page: %s\n", e.Page)
		}
		b.WriteString("\n")
	}
	return b.String()
}

// ContextBlock renders all articles as plain-text reference material for the
// instructions of a model.
func ContextBlock() string {
	return render(entries)
}
