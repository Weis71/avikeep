package knowledge

import (
	"regexp"
	"strings"
)

// How a message and the keywords of the articles become words that can be
// compared: stop words, synonyms, word stems and typing mistakes.

var stopwords = map[string]struct{}{
	"a": {}, "an": {}, "the": {}, "is": {}, "are": {}, "was": {}, "were": {}, "be": {}, "been": {}, "being": {},
	"i": {}, "im": {}, "my": {}, "me": {}, "mine": {}, "myself": {}, "you": {}, "your": {}, "yours": {}, "we": {}, "our": {}, "ours": {}, "us": {},
	"do": {}, "does": {}, "did": {}, "doing": {}, "done": {},
	"how": {}, "what": {}, "when": {}, "where": {}, "why": {}, "who": {}, "which": {}, "whose": {},
	"to": {}, "for": {}, "in": {}, "on": {}, "of": {}, "at": {}, "by": {}, "up": {}, "out": {}, "as": {}, "into": {}, "onto": {},
	"and": {}, "or": {}, "but": {}, "so": {}, "if": {}, "then": {}, "than": {},
	"can": {}, "could": {}, "would": {}, "should": {}, "will": {}, "shall": {}, "may": {}, "might": {}, "must": {},
	"it": {}, "its": {}, "this": {}, "that": {}, "these": {}, "those": {}, "with": {}, "from": {}, "about": {},
	"please": {}, "need": {}, "needed": {}, "needing": {}, "want": {}, "wanted": {}, "wanting": {},
	"get": {}, "getting": {}, "got": {}, "help": {},
	// "avikeep" is none of them on purpose: without it, "what is avikeep" and the
	// other keywords of the article about the product would have no word left.
	"know": {}, "knowing": {}, "tell": {}, "wondering": {}, "wonder": {}, "trying": {}, "try": {},
	"like": {}, "just": {}, "really": {}, "also": {}, "there": {}, "here": {}, "some": {}, "any": {}, "all": {}, "app": {},
}

type phraseReplacement struct {
	re   *regexp.Regexp
	repl string
}

var phraseReplacements = []phraseReplacement{
	{regexp.MustCompile(`\btwo[\s-]?factor\b`), "mfa"},
	{regexp.MustCompile(`\b2\s?fa\b`), "mfa"},
	{regexp.MustCompile(`\btotp\b`), "mfa"},
	{regexp.MustCompile(`\bauthenticator\s?app\b`), "mfa"},
	{regexp.MustCompile(`\blog[\s-]?in\b`), "login"},
	{regexp.MustCompile(`\bsign[\s-]?in\b`), "login"},
	{regexp.MustCompile(`\bsign[\s-]?up\b`), "register"},
	{regexp.MustCompile(`\bprofile\s?(picture|photo|pic)\b`), "avatar"},
	{regexp.MustCompile(`\bspace\s?lens\b`), "spacelens"},
	{regexp.MustCompile(`\bzero[\s-]?knowledge\b`), "zeroknowledge"},
	{regexp.MustCompile(`\bend[\s-]?to[\s-]?end\b`), "e2ee"},
}

var synonyms = map[string]string{
	"pw": "password", "pwd": "password", "passcode": "password", "passwd": "password",
	"lang": "language", "translate": "language", "translation": "language",
	"switch": "change", "update": "change", "edit": "change", "modify": "change", "set": "change", "configure": "change",
	"quota": "storage", "space": "storage", "limit": "storage", "capacity": "storage",
	"broken": "bug", "glitch": "bug", "crash": "bug", "crashing": "bug", "glitching": "bug",
	"encrypt": "encryption", "encrypted": "encryption", "decrypt": "encryption", "decryption": "encryption", "decrypted": "encryption",
	"staff": "support", "team": "support", "humans": "support", "agent": "support",
	"remove": "delete", "erase": "delete", "trash": "delete",
	"undelete": "restore", "recovering": "restore", "bring": "restore", "back": "restore",
	"notif": "notification", "alert": "notification", "alerts": "notification", "email": "notification", "emails": "notification",
	"vault": "encryption", "locked": "lock", "unlock": "lock", "unlocked": "lock",
	"link": "share", "url": "share", "sharing": "share", "shared": "share",
	"guy": "avikeep", "platform": "avikeep", "service": "avikeep", "site": "avikeep", "website": "avikeep", "product": "avikeep", "company": "avikeep",
	"theme": "appearance", "themes": "appearance", "colour": "appearance", "color": "appearance", "dark": "appearance", "light": "appearance",
	"cursor": "appearance", "animation": "appearance", "animations": "appearance",
	"cost": "billing", "price": "billing", "pricing": "billing", "pay": "billing", "payment": "billing", "subscription": "billing", "plan": "billing", "plans": "billing",
	"duplicate": "duplicates", "dupe": "duplicates", "dupes": "duplicates",
	"stale": "unused", "old": "unused", "unused": "unused", "inactive": "unused",
	"role": "roles", "permission": "roles", "permissions": "roles", "tier": "roles",
}

var sibilantES = regexp.MustCompile(`(ches|shes|sses|xes|zes)$`)

// nonAlphaNum keeps ASCII letters and digits, Cyrillic and Arabic. Latin accents
// are folded before (see foldLatin), so "sécurité" and "securite" become one
// word.
var nonAlphaNum = regexp.MustCompile(`[^a-z0-9\x{0400}-\x{04FF}\x{0600}-\x{06FF}\s]`)
var multiSpace = regexp.MustCompile(`\s+`)
var apostrophe = regexp.MustCompile(`['’]`)

func stem(token string) string {
	t := token
	if len(t) > 5 && strings.HasSuffix(t, "ing") {
		t = t[:len(t)-3]
	} else if len(t) > 4 && strings.HasSuffix(t, "ed") {
		t = t[:len(t)-2]
	}
	if strings.HasSuffix(t, "ies") && len(t) > 4 {
		t = t[:len(t)-3] + "y"
	} else if sibilantES.MatchString(t) && len(t) > 5 {
		t = t[:len(t)-2]
	} else if strings.HasSuffix(t, "s") && !strings.HasSuffix(t, "ss") && len(t) > 3 {
		t = t[:len(t)-1]
	}
	return t
}

func canonicalizeToken(raw string) string {
	stemmed := stem(raw)
	if syn, ok := synonyms[stemmed]; ok {
		return syn
	}
	if syn, ok := synonyms[raw]; ok {
		return syn
	}
	return stemmed
}

func normalizeText(text string) string {
	t := strings.ToLower(text)
	t = apostrophe.ReplaceAllString(t, "")
	// Fold accented Latin and normalize Arabic orthography BEFORE the
	// character filter, so non-English text survives it as real tokens
	// instead of being shredded into fragments (or erased entirely).
	t = foldLatin(t)
	t = normalizeArabic(t)
	for _, pr := range phraseReplacements {
		t = pr.re.ReplaceAllString(t, pr.repl)
	}
	t = nonAlphaNum.ReplaceAllString(t, " ")
	t = multiSpace.ReplaceAllString(t, " ")
	return strings.TrimSpace(t)
}

func tokenizeMeaningful(text string) []string {
	normalized := normalizeText(text)
	if normalized == "" {
		return nil
	}
	// Put foreign words into the English ones the help articles use: without
	// this, a question in French or Arabic matches none of them. See
	// languages.go.
	words := applyConceptAliases(strings.Split(normalized, " "))
	out := make([]string, 0, len(words))
	for _, w := range words {
		if w == "" {
			continue
		}
		if _, isStop := stopwords[w]; isStop {
			continue
		}
		canon := canonicalizeToken(w)
		if canon != "" {
			out = append(out, canon)
		}
	}
	return out
}

// editDistance is Damerau-Levenshtein (optimal string alignment) — a plain
// Levenshtein scores an adjacent-letter swap ("chnage" vs "change") as 2
// edits, which pushes common transposition typos past a reasonable budget.
func editDistance(a, b string) int {
	al, bl := len(a), len(b)
	if al == 0 {
		return bl
	}
	if bl == 0 {
		return al
	}
	dp := make([][]int, al+1)
	for i := range dp {
		dp[i] = make([]int, bl+1)
	}
	for i := 0; i <= al; i++ {
		dp[i][0] = i
	}
	for j := 0; j <= bl; j++ {
		dp[0][j] = j
	}
	for i := 1; i <= al; i++ {
		for j := 1; j <= bl; j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			del := dp[i-1][j] + 1
			ins := dp[i][j-1] + 1
			sub := dp[i-1][j-1] + cost
			min := del
			if ins < min {
				min = ins
			}
			if sub < min {
				min = sub
			}
			dp[i][j] = min
			if i > 1 && j > 1 && a[i-1] == b[j-2] && a[i-2] == b[j-1] {
				if dp[i-2][j-2]+1 < dp[i][j] {
					dp[i][j] = dp[i-2][j-2] + 1
				}
			}
		}
	}
	return dp[al][bl]
}

// fuzzyTokenEquals: two tokens count as the same word if they're close
// enough in edit distance, scaled by length. The first-letter match
// requirement keeps this from becoming an accidental synonym engine.
func fuzzyTokenEquals(a, b string) bool {
	if a == b {
		return true
	}
	if len(a) == 0 || len(b) == 0 || a[0] != b[0] {
		return false
	}
	maxLen := len(a)
	if len(b) > maxLen {
		maxLen = len(b)
	}
	if maxLen <= 4 {
		return false
	}
	diff := len(a) - len(b)
	if diff < 0 {
		diff = -diff
	}
	if diff > 2 {
		return false
	}
	allowed := 2
	if maxLen <= 7 {
		allowed = 1
	}
	return editDistance(a, b) <= allowed
}

func tokenInSet(token string, set []string) bool {
	for _, s := range set {
		if s == token || fuzzyTokenEquals(token, s) {
			return true
		}
	}
	return false
}
