package gateway

import (
	"context"
	"log"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"
)

// Model is one model a person can pick. It is what GET /api/ai/models returns,
// so every field here is safe to show: nothing about keys or endpoints.
type Model struct {
	// ID is "<provider>/<name>", the value the browser sends back.
	ID       string `json:"id"`
	Provider string `json:"provider"`
	// Name is the provider's own id for the model.
	Name  string `json:"name"`
	Label string `json:"label"`
	// Vendor is who receives the text when this model is used. The interface
	// shows it wherever something is about to be shared.
	Vendor string `json:"vendor"`
	// Tools: the model can call tools, so it can work as the agent.
	Tools bool `json:"tools"`
	// Vision and PDF: the model accepts pictures / PDF files directly.
	Vision bool `json:"vision"`
	PDF    bool `json:"pdf"`
	// Local means the model runs on infrastructure AVIkeep itself operates.
	// Text sent to it reaches AVIkeep's server but no third party.
	Local   bool `json:"local"`
	Default bool `json:"default"`
}

// ModelLister is implemented by providers that can say which models an API key
// can actually reach. Used once at startup to drop configured names that do not
// exist, instead of finding out when a person picks one.
type ModelLister interface {
	ListModels(ctx context.Context) ([]string, error)
}

// Registry holds the providers that are configured, the models they offer,
// and the dedicated agents (XWork).
type Registry struct {
	providers map[string]Provider
	models    []Model
	byID      map[string]Model
	agents    map[string]*Agent
}

func NewRegistry() *Registry {
	return &Registry{providers: map[string]Provider{}, byID: map[string]Model{}, agents: map[string]*Agent{}}
}

// retiredModels are never offered, even when a deployment's configuration
// still lists them: they were removed from AVIkeep (unreliable under load, or
// superseded), and a conversation must not silently start using one again.
var retiredModels = map[string]string{
	"gemini-3.6-flash": "removed: slow and unreliable under load",
	"gemini-3.8-flash": "removed: frequently unavailable (503 high demand)",
}

// IsRetired reports whether a provider model name was removed from AVIkeep.
func IsRetired(name string) bool {
	_, ok := retiredModels[name]
	return ok
}

// SetAgent registers a dedicated agent, available or not.
func (r *Registry) SetAgent(a *Agent) {
	if a != nil {
		r.agents[a.ID] = a
	}
}

// Agent returns a dedicated agent by id.
func (r *Registry) Agent(id string) (*Agent, bool) {
	a, ok := r.agents[id]
	return a, ok
}

// Agents lists the dedicated agents for GET /api/ai/models, sorted by id.
func (r *Registry) Agents() []AgentInfo {
	ids := make([]string, 0, len(r.agents))
	for id := range r.agents {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	out := make([]AgentInfo, 0, len(ids))
	for _, id := range ids {
		out = append(out, r.agents[id].Info())
	}
	return out
}

// Capabilities describes what every model of one provider can do.
type Capabilities struct {
	Vendor string
	Tools  bool
	Vision bool
	PDF    bool
	Local  bool
}

// Register adds a provider and the models it should offer, in the order given.
//
// If the provider can list its models, names it does not recognise are dropped
// with a log line. If the listing itself fails (no network at startup, a
// provider hiccup) every configured name is kept: a model that may work is
// better than an empty picker, and a wrong name still fails clearly at use.
func (r *Registry) Register(ctx context.Context, p Provider, names []string, caps Capabilities) {
	names = dedupe(names)
	kept := names[:0:0]
	for _, n := range names {
		if why, retired := retiredModels[n]; retired {
			log.Printf("[ai-gateway] %s: model %q is configured but %s; not offering it", p.ID(), n, why)
			continue
		}
		kept = append(kept, n)
	}
	names = kept
	if len(names) == 0 {
		return
	}
	if lister, ok := p.(ModelLister); ok {
		listCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
		live, err := lister.ListModels(listCtx)
		cancel()
		switch {
		case err != nil:
			log.Printf("[ai-gateway] %s: could not list models (%v); keeping the configured list unchecked", p.ID(), err)
		case len(live) > 0:
			known := make(map[string]bool, len(live))
			for _, m := range live {
				known[m] = true
			}
			kept := names[:0:0]
			for _, n := range names {
				if known[n] {
					kept = append(kept, n)
				} else {
					log.Printf("[ai-gateway] %s: configured model %q is not available to this API key; not offering it", p.ID(), n)
				}
			}
			names = kept
		}
	}
	if len(names) == 0 {
		log.Printf("[ai-gateway] %s: no usable models; provider not offered", p.ID())
		return
	}
	r.providers[p.ID()] = p
	for _, n := range names {
		m := Model{
			ID:       p.ID() + "/" + n,
			Provider: p.ID(),
			Name:     n,
			Label:    PrettyModelName(n),
			Vendor:   caps.Vendor,
			Tools:    caps.Tools,
			Vision:   caps.Vision,
			PDF:      caps.PDF,
			Local:    caps.Local,
		}
		if _, dup := r.byID[m.ID]; dup {
			continue
		}
		r.models = append(r.models, m)
		r.byID[m.ID] = m
	}
	log.Printf("[ai-gateway] %s ready: %s", p.ID(), strings.Join(names, ", "))
}

// Finish picks the default model: the first model of the first provider in
// `preference` that has one, preferring a model that can use tools.
func (r *Registry) Finish(preference []string) {
	pick := -1
	for _, prov := range preference {
		for i, m := range r.models {
			if m.Provider == prov {
				pick = i
				break
			}
		}
		if pick >= 0 {
			break
		}
	}
	if pick < 0 && len(r.models) > 0 {
		pick = 0
	}
	for i := range r.models {
		r.models[i].Default = i == pick
		r.byID[r.models[i].ID] = r.models[i]
	}
}

// Models returns the models on offer, in a stable order.
func (r *Registry) Models() []Model {
	out := make([]Model, len(r.models))
	copy(out, r.models)
	return out
}

// Resolve finds the provider and model for an id the browser sent.
func (r *Registry) Resolve(id string) (Provider, Model, bool) {
	m, ok := r.byID[id]
	if !ok {
		return nil, Model{}, false
	}
	p, ok := r.providers[m.Provider]
	return p, m, ok
}

// Providers lists the configured provider ids, sorted, for the startup log.
func (r *Registry) Providers() []string {
	out := make([]string, 0, len(r.providers))
	for id := range r.providers {
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}

// SplitList parses a comma-separated environment value.
func SplitList(s string) []string {
	var out []string
	for _, part := range strings.Split(s, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func dedupe(in []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s = strings.TrimSpace(s); s != "" && !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}

var (
	versionPair = regexp.MustCompile(`^(\d+)-(\d+)$`)
	quantSuffix = regexp.MustCompile(`(?i)[-_:]?(instruct|q\d+_[a-z0-9_]+|latest)$`)
)

// PrettyModelName turns a model id into something to show in a menu:
// "claude-opus-5-5" becomes "Claude Opus 5.5", "gemini-2.5-flash" becomes
// "Gemini 2.5 Flash", "gpt-5-mini" becomes "GPT-5 mini".
//
// It is presentation only and deliberately forgiving: an id it does not
// understand comes back unchanged rather than mangled.
func PrettyModelName(id string) string {
	name := id
	latest := strings.HasSuffix(name, "-latest")
	name = strings.TrimSuffix(name, "-latest")

	// Local model tags such as "qwen2.5:3b-instruct-q4_K_M".
	if i := strings.IndexByte(name, ':'); i > 0 {
		base, tag := name[:i], name[i+1:]
		for quantSuffix.MatchString(tag) {
			tag = quantSuffix.ReplaceAllString(tag, "")
		}
		out := capitalize(base)
		if tag != "" {
			out += " " + strings.ToUpper(tag)
		}
		return out
	}

	if strings.HasPrefix(name, "gpt-") {
		rest := strings.TrimPrefix(name, "gpt-")
		parts := strings.SplitN(rest, "-", 2)
		out := "GPT-" + parts[0]
		if len(parts) == 2 {
			out += " " + strings.ReplaceAll(parts[1], "-", " ")
		}
		return out
	}

	parts := strings.Split(name, "-")
	var words []string
	for i := 0; i < len(parts); i++ {
		// "5-5" at the end of a Claude id is the version 5.5.
		if i+1 < len(parts) && versionPair.MatchString(parts[i]+"-"+parts[i+1]) && len(parts[i]) <= 2 && len(parts[i+1]) <= 2 {
			words = append(words, parts[i]+"."+parts[i+1])
			i++
			continue
		}
		words = append(words, capitalize(parts[i]))
	}
	out := strings.Join(words, " ")
	if latest {
		out += " (latest)"
	}
	return out
}

func capitalize(s string) string {
	if s == "" {
		return s
	}
	r := []rune(s)
	if unicode.IsLetter(r[0]) {
		r[0] = unicode.ToUpper(r[0])
	}
	return string(r)
}
