package knowledge

import (
	"regexp"
	"sort"
	"strings"
	"sync"
)

// Relevant returns the articles that fit a message best, as text, or "" when
// none does. It is for the model a server runs itself: a small one, that would
// read far too long on the whole knowledge base.
func Relevant(message string) string { return render(relevant(message)) }

// mostRelevant is how many articles one message gets. Few on purpose: a small
// model repeats whatever it is given, and every article costs it time.
const mostRelevant = 4

type compiledEntry struct {
	entry   Entry
	phrases [][]string
}

var (
	compiledOnce sync.Once
	compiled     []compiledEntry
)

func compileKB() {
	compiled = make([]compiledEntry, 0, len(entries))
	for _, e := range entries {
		phrases := make([][]string, 0, len(e.Keywords))
		for _, k := range e.Keywords {
			if toks := dedupeTokens(tokenizeMeaningful(k)); len(toks) > 0 {
				phrases = append(phrases, toks)
			}
		}
		compiled = append(compiled, compiledEntry{entry: e, phrases: phrases})
	}
}

func ensureCompiled() {
	compiledOnce.Do(compileKB)
}

func dedupeTokens(tokens []string) []string {
	seen := make(map[string]struct{}, len(tokens))
	out := make([]string, 0, len(tokens))
	for _, t := range tokens {
		if _, ok := seen[t]; !ok {
			seen[t] = struct{}{}
			out = append(out, t)
		}
	}
	return out
}

// phraseMatchScore requires a real signal before an entry qualifies as
// retrieval context — short keyword phrases (<=3 tokens) need every token
// present, longer phrases tolerate up to 30% slack for natural insertions or
// omissions. This used to be looser (any single overlapping token counted,
// on the theory that "the model reads the retrieved text and naturally
// disregards whatever turns out to be irrelevant") — a small model does not:
// it repeats whatever text it is given. Precision has to be enforced here, in
// retrieval, rather than trusted to the model.
func phraseMatchScore(phrase []string, queryTokens []string) int {
	matched := 0
	for _, t := range phrase {
		if tokenInSet(t, queryTokens) {
			matched++
		}
	}
	if matched == 0 {
		return 0
	}
	ratio := float64(matched) / float64(len(phrase))
	passes := ratio >= 0.7
	if len(phrase) <= 3 {
		passes = ratio == 1
	}
	if !passes {
		return 0
	}
	return len(phrase)*10 + matched
}

type ragMatch struct {
	entry Entry
	score int
}

// overviewEntryID is the article that describes what AVIkeep actually
// is. It is singled out because "what is AVIkeep?" is both the most-asked
// question and the one where a hallucinated answer does the most damage.
const overviewEntryID = "tour-of-avikeep"

// productDefinitionRe matches "what/who is AVIkeep"-shaped questions across
// English, French, Arabic and Moroccan Darija. Patterns run against the
// NORMALIZED message (lowercased, apostrophes stripped, accents folded,
// Arabic diacritics removed) — so "c'est quoi" arrives here as "cest quoi".
//
// This is a deterministic router, not a scorer: keyword overlap alone can't
// be trusted for this question, because the phrasings that matter most are
// made almost entirely of stopwords ("what is X", "c'est quoi X"). Routing it
// explicitly guarantees the model always has the real product description in
// front of it instead of improvising one.
var productDefinitionRe = regexp.MustCompile(
	`(what|whats|which|who|whos)\s+(is|are|does|do|kind|sort|type)` +
		`|tell\s+me\s+about|explain|describe|introduce` +
		`|cest\s+quoi|c\s+quoi|quest\s+ce|qu\s+est\s+ce|quoi\s+avikeep|parle\s+moi` +
		`|est\s+une?\s+(entreprise|societe|plateforme|application|service|startup)` +
		`|is\s+an?\s+(company|business|platform|app|service|startup)` +
		`|chkun|shkun|chnou|chno|shno|shnou|achno|asho|ashno|chnu` +
		`|ما\s*هو|ما\s*هي|ماذا|شنو|عرفني|وشنو`,
)

// isProductDefinitionQuestion reports whether the user is asking what AVIkeep
// is. Requires the product to actually be the subject — either named
// explicitly, or the message is a bare "what is this?" with no other topic —
// so "what is 2FA?" still routes through normal retrieval.
func isProductDefinitionQuestion(normalized string) bool {
	if !productDefinitionRe.MatchString(normalized) {
		return false
	}
	if strings.Contains(normalized, "avikeep") {
		return true
	}
	// "what is this?" / "c'est quoi ?" with nothing else in it.
	return len(strings.Fields(normalized)) <= 4
}

// findEntry returns the compiled entry with the given id.
func findEntry(id string) (Entry, bool) {
	ensureCompiled()
	for _, c := range compiled {
		if c.entry.ID == id {
			return c.entry, true
		}
	}
	return Entry{}, false
}

// relevant returns the articles that fit best, best first, at most
// mostRelevant, and none if nothing overlaps at all: small talk, or a question
// about something else.
func relevant(query string) []Entry {
	normalized := normalizeText(query)

	// Route product-definition questions straight to the overview entry and
	// pin it first, regardless of what token scoring would have produced.
	var pinned []Entry
	if isProductDefinitionQuestion(normalized) {
		if e, ok := findEntry(overviewEntryID); ok {
			pinned = append(pinned, e)
		}
	}

	tokens := tokenizeMeaningful(query)
	if len(tokens) == 0 {
		return pinned
	}
	ensureCompiled()
	matches := make([]ragMatch, 0, len(compiled))
	for _, c := range compiled {
		best := 0
		for _, phrase := range c.phrases {
			if w := phraseMatchScore(phrase, tokens); w > best {
				best = w
			}
		}
		if best > 0 {
			matches = append(matches, ragMatch{entry: c.entry, score: best})
		}
	}
	sort.SliceStable(matches, func(i, j int) bool { return matches[i].score > matches[j].score })

	// Pinned entries lead, then the scored ones, deduped, capped. Pinning
	// ahead of scoring is the point: for a definition question the overview
	// entry must be present even if some other entry happens to score higher
	// on incidental token overlap.
	out := make([]Entry, 0, mostRelevant)
	seen := make(map[string]struct{}, mostRelevant)
	for _, e := range pinned {
		out = append(out, e)
		seen[e.ID] = struct{}{}
	}
	for _, m := range matches {
		if len(out) >= mostRelevant {
			break
		}
		if _, dup := seen[m.entry.ID]; dup {
			continue
		}
		out = append(out, m.entry)
		seen[m.entry.ID] = struct{}{}
	}
	return out
}
