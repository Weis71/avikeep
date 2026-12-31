package knowledge

import (
	"strings"
	"testing"
)

func TestRelevant(t *testing.T) {
	const (
		overview  = "### A quick tour of AVIkeep\n"
		change    = "### Change your password\n"
		forgotten = "### I forgot my password\n"
		recovery  = "### Your recovery key\n"
		codes     = "### Use and renew your backup codes\n"
	)
	for question, want := range map[string]string{
		"How do I change my password?":          change,
		"how can i chnage my pasword":           change, // typing mistakes
		"Comment changer mon mot de passe ?":    change,
		"كيف أغير كلمة المرور؟":                 change,
		"What is AVIkeep?":                      overview,
		"C'est quoi ?":                          overview,
		"J'ai perdu ma clé de récupération":     recovery,
		"He olvidado mi contraseña":             forgotten,
		"¿Cómo puedo cambiar mi contraseña?":    change,
		"Wie kann ich mein Passwort ändern?":    change,
		"Wiederherstellungsschlüssel verloren":  recovery,
		"Come posso cambiare la password?":      change,
		"Esqueci minha senha":                   forgotten,
		"Как изменить пароль?":                  change,
		"Я потерял ключ восстановления":         recovery,
		"ŞİFREMİ NASIL DEĞİŞTİREBİLİRİM?":       change,
		"نسيت كلمة المرور":                      forgotten,
		"What are backup codes for, and where?": codes,
		"How do I change the language?":         "### Change the language, time zone and date format\n",
		"Who can see my files?":                 "### Two kinds of storage, and who can read what\n",
	} {
		got := Relevant(question)
		if !strings.Contains(got, want) {
			t.Errorf("%q does not get %q but:\n%s", question, want, titles(got))
		}
		if n := strings.Count("\n"+got, "\n### "); n > mostRelevant {
			t.Errorf("%q gets %d articles", question, n)
		}
	}
	for _, talk := range []string{"", "Hello!", "Write a poem about the sea", "Translate this sentence into French", "Summarize the document", "bonjour", "привет", "merhaba"} {
		if got := Relevant(talk); got != "" {
			t.Errorf("%q gets articles:\n%s", talk, titles(got))
		}
	}
	// Asked what AVIkeep is, the description comes first.
	if got := Relevant("What is AVIkeep?"); !strings.HasPrefix(got, overview) {
		t.Errorf("the description does not come first:\n%s", titles(got))
	}
}

func titles(text string) string {
	var out []string
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, "### ") {
			out = append(out, line)
		}
	}
	return strings.Join(out, "\n")
}

// What a model gets is what the articles say, whole and once.
func TestArticles(t *testing.T) {
	all := ContextBlock()
	ids := map[string]bool{}
	for _, e := range entries {
		if ids[e.ID] {
			t.Errorf("%s is there twice", e.ID)
		}
		ids[e.ID] = true
		if e.ID == "" || e.Title == "" || e.Text == "" || len(e.Keywords) == 0 || !strings.Contains(all, e.Text) {
			t.Errorf("%s is not complete", e.ID)
		}
	}
	if !ids[overviewEntryID] {
		t.Error("the overview is missing")
	}
}
