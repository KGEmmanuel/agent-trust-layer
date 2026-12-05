package atl

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
)

// Full verification of an HTTP request (clause 8.1, steps 1 to 10). Three ways to use it:
//
//   - VerifyRequest, for code that has the request in hand;
//   - Handler, a middleware in front of a Go application, which gives the application the decision and the means to
//     give the spend back;
//   - NewHTTPGuard, a reverse proxy in front of an application in any language, configured with route rules and no
//     code (atl-edge in full mode). The application says it did not carry an action out with Atl-Action: not-performed.
//
// The edge (Verifier.Verify, NewProxy) stops at step 5. Steps 1 to 3 here are the edge's own code, steps 4 to 10 are
// those of the tool calls (mcp.go): one mandate store, one store of held values and one policy serve both bindings.

// VerifyRequest decides on an HTTP request. The relying party qualifies the request itself, with
// ToolConfig.ClassifyRequest (5.4 b). A request with no Agent-Trust field is at level L0; one whose field does not
// verify is refused, never taken as L0 (7.3). When the decision carries a receipt, the relying party returns it in the
// response field Agent-Trust-Receipt, once it knows the action was not given back.
func (t *ToolVerifier) VerifyRequest(r Request) Decision {
	now := t.cfg.Now()
	ctx := &toolCtx{}
	if t.tc.ClassifyRequest == nil {
		// Without it the action would have no intent, and the fallback rule of the policy would decide for every request.
		return Decision{Decision: "refuse", Reason: "no-policy", Detail: "ClassifyRequest is not configured"}
	}
	action := t.tc.ClassifyRequest(r)
	var err error
	if _, ok := r.Headers["agent-trust"]; ok {
		ctx.via = "atl"
		c := &httpChecked{}
		err = t.stepsOneToThree(r, now, c)
		ctx.claimed, ctx.agent, ctx.requestDigest = c.claimed, c.agent, c.requestDigest
		if c.claimed > 0 {
			ctx.provenance = c.m.provenance
		}
		if err == nil {
			err = t.afterSignature(c.m, c.jkt, now, action, ctx)
		}
	} else if _, ok := r.Headers["signature-agent"]; ok && len(t.cfg.WBAKeys) > 0 {
		// A request signed under the IETF Web Bot Auth drafts, from a registered key: an identified agent, level L1.
		res := Result{}
		err = t.checkWebBotAuth(r, &res)
		ctx.claimed, ctx.level, ctx.agent, ctx.op, ctx.identified, ctx.via = res.Claimed, res.Level, res.Agent, res.Operator, res.Identified, res.Via
	}
	return t.decide(ctx, action, err, now)
}

// PolicyPath is where Handler and the HTTP guard publish the policy (7.2 a). A provisional location: the specification
// does not yet say where the policy is published.
const PolicyPath = "/.well-known/atl-policy"

// PolicyDocument is the machine-readable policy that 7.2 a) asks the relying party to publish.
func (t *ToolVerifier) PolicyDocument() map[string]any {
	actions := map[string]any{}
	for intent, rule := range t.tc.Policy {
		a := map[string]any{"confirm": rule.Confirm}
		if rule.MinLevel != nil {
			a["min-level"] = *rule.MinLevel
		}
		actions[intent] = a
	}
	return map[string]any{"atl-version": Version, "origin": t.cfg.Origin, "max-level": maxLevel, "actions": actions}
}

// HandlerConfig of the middleware.
type HandlerConfig struct {
	MaxBody int64 // octets of request body read (default 1 MiB)
	// OnConfirm handles the "confirm" decision. Without it the middleware answers 202, gives the spend back (nothing will
	// run) and does not call the application.
	OnConfirm func(w http.ResponseWriter, r *http.Request, a *Accepted)
	// OnReceipt receives every receipt issued for a request whose action was not given back, for example to append it to
	// a public ledger. It must not block: the response waits for it.
	OnReceipt func(receipt string)
}

// Accepted is what the middleware hands to the application for a request it let through: the decision, the body it
// read, and the way to give the mandate's spend back.
type Accepted struct {
	Decision Decision
	Body     []byte
	t        *ToolVerifier
	mu       sync.Mutex
	released bool
	settled  bool // the response has started: the receipt is out, and the spend is final
}

// Release gives back what accepting the request spent on its mandate. The application calls it when it KNOWS the action
// did not take place (it refused it itself, or could not start it), BEFORE it starts its response: the response then
// carries no receipt, and says Agent-Trust-Released: ?1. A request that may have been carried out stays spent. False when
// there was nothing to give back, it was already given back, or the response had already started.
func (a *Accepted) Release() (bool, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.settled || a.released {
		return false, nil
	}
	ok, err := a.t.Release(a.Decision)
	a.released = ok
	return ok, err
}

// settle is called when the response starts: from then on the outcome is the application's, and it is final.
func (a *Accepted) settle() (released bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.settled = true
	return a.released
}

type acceptedKey struct{}

// AcceptedFrom returns what the middleware decided for this request, or nil when the request did not pass through it.
func AcceptedFrom(r *http.Request) *Accepted {
	a, _ := r.Context().Value(acceptedKey{}).(*Accepted)
	return a
}

// settleWriter puts the outcome on the response at the moment it starts: the receipt when the action was not given
// back, Agent-Trust-Released when it was. Before that moment nothing is decided.
type settleWriter struct {
	http.ResponseWriter
	once   sync.Once
	settle func(h http.Header)
}

func (s *settleWriter) WriteHeader(code int) {
	s.once.Do(func() { s.settle(s.ResponseWriter.Header()) })
	s.ResponseWriter.WriteHeader(code)
}

func (s *settleWriter) Write(b []byte) (int, error) {
	s.once.Do(func() { s.settle(s.ResponseWriter.Header()) })
	return s.ResponseWriter.Write(b)
}

// Unwrap lets http.ResponseController reach the underlying writer (Flush, deadlines).
func (s *settleWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func sendJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// admit reads the request, decides, and answers everything that is not let through: the policy document, a body too
// large, a refusal. It returns the accepted request and its body, or nil when it has answered.
// logf, when not nil, receives every decision with its reason: for the relying party's own logs, never for the agent.
func (t *ToolVerifier) admit(w http.ResponseWriter, r *http.Request, maxBody int64, logf func(string, ...any)) (*Accepted, []byte) {
	if maxBody <= 0 {
		maxBody = 1 << 20
	}
	if r.Method == http.MethodGet && r.URL.RequestURI() == PolicyPath {
		sendJSON(w, http.StatusOK, t.PolicyDocument())
		return nil, nil
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "refused"})
		return nil, nil
	}
	if int64(len(body)) > maxBody {
		sendJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "refused"})
		return nil, nil
	}
	h := map[string]string{}
	for k, vals := range r.Header {
		h[strings.ToLower(k)] = strings.Join(vals, ", ")
	}
	d := t.VerifyRequest(Request{Method: r.Method, URL: r.URL.RequestURI(), Headers: h, Body: body})
	if logf != nil {
		logf("http %s %s decision=%s level=%d reason=%s detail=%q intent=%s agent=%s", r.Method, r.URL.Path, d.Decision, d.Level, d.Reason, d.Detail, d.Intent, d.Agent)
	}
	if d.Decision == "refuse" {
		// 8.2: say which level is required, or what to send inline; never which verification failed. A refusal at level
		// 2 may carry a receipt when ReceiptOnRefuse is set.
		if d.Receipt != "" {
			w.Header().Set("Agent-Trust-Receipt", `"`+d.Receipt+`"`)
		}
		if d.Required != nil {
			w.Header().Set("Agent-Trust-Required", "level="+strconv.Itoa(*d.Required))
		}
		if len(d.Inline) > 0 {
			w.Header().Set(InlineHeader, strings.Join(d.Inline, ", "))
		}
		sendJSON(w, http.StatusForbidden, map[string]string{"error": "refused"})
		return nil, nil
	}
	return &Accepted{Decision: d, Body: body, t: t}, body
}

// confirmWithoutChannel answers a "confirm" decision when nobody can confirm: nothing will run, so nothing stays spent.
func confirmWithoutChannel(w http.ResponseWriter, a *Accepted) {
	if released, err := a.Release(); released && err == nil {
		w.Header().Set(Released, "?1")
	}
	sendJSON(w, http.StatusAccepted, map[string]string{"status": "confirmation-required"})
}

// Handler is the middleware of a relying party: it verifies each request in full and calls next only for those it
// accepts. A refusal is answered 403 and says which level is required, or which members to send inline, never which
// verification failed (8.2). The receipt goes out with the application's response, unless the application gave the
// spend back before starting it.
func (t *ToolVerifier) Handler(next http.Handler, hc HandlerConfig) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		a, body := t.admit(w, r, hc.MaxBody, nil)
		if a == nil {
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), acceptedKey{}, a))
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		if a.Decision.Decision == "confirm" && hc.OnConfirm == nil {
			confirmWithoutChannel(w, a)
			return
		}
		sw := &settleWriter{ResponseWriter: w, settle: func(h http.Header) {
			if a.settle() {
				h.Set(Released, "?1")
				return
			}
			if rc := a.Decision.Receipt; rc != "" {
				h.Set("Agent-Trust-Receipt", `"`+rc+`"`)
				if hc.OnReceipt != nil {
					hc.OnReceipt(rc)
				}
			}
		}}
		if a.Decision.Decision == "confirm" {
			hc.OnConfirm(sw, r, a)
			return
		}
		next.ServeHTTP(sw, r)
	})
}

// ---------------------------------------------------------------- the HTTP guard: no code in the application

// RouteRule says what requests to one address do, for an application that cannot qualify them in code (5.4 b). The
// relying party writes these rules; nothing in them comes from the agent.
//
// Path is matched segment by segment; a segment "*" matches any one segment, and a final "**" any remainder. Method
// "" or "*" matches every method. Amount, Currency and Payee name where the value is: a dotted path in the JSON body
// ("amount.value"), "query:<name>" for a query parameter, "path:<n>" for the n-th segment of the path (from 0), or
// "=<value>" for a constant. A value that is not there leaves the field empty, and a mandate with a limit then refuses
// the request (limit-unverifiable): a missing amount is never read as zero.
type RouteRule struct {
	Method   string `json:"method,omitempty"`
	Path     string `json:"path"`
	Intent   string `json:"intent"`
	Amount   string `json:"amount,omitempty"`
	Currency string `json:"currency,omitempty"`
	Payee    string `json:"payee,omitempty"`
}

func matchPath(pattern, path string) bool {
	ps, xs := strings.Split(strings.Trim(pattern, "/"), "/"), strings.Split(strings.Trim(path, "/"), "/")
	for i, p := range ps {
		if p == "**" && i == len(ps)-1 {
			return true
		}
		if i >= len(xs) || (p != "*" && p != xs[i]) {
			return false
		}
	}
	return len(ps) == len(xs)
}

// ClassifyByRoutes returns a request classifier from route rules. The first rule that matches decides; a request that
// matches none has no intent, and the policy's "*" rule decides, or the request is refused.
func ClassifyByRoutes(rules []RouteRule) func(Request) Action {
	return func(r Request) Action {
		u, err := url.Parse(r.URL)
		if err != nil {
			return Action{}
		}
		for _, rule := range rules {
			if (rule.Method != "" && rule.Method != "*" && !strings.EqualFold(rule.Method, r.Method)) || !matchPath(rule.Path, u.Path) {
				continue
			}
			var body any
			bodyRead := false
			value := func(src string) any {
				switch {
				case src == "":
					return nil
				case strings.HasPrefix(src, "="):
					return src[1:]
				case strings.HasPrefix(src, "query:"):
					if q := u.Query(); q.Has(src[6:]) {
						return q.Get(src[6:])
					}
					return nil
				case strings.HasPrefix(src, "path:"):
					n, err := strconv.Atoi(src[5:])
					segs := strings.Split(strings.Trim(u.Path, "/"), "/")
					if err != nil || n < 0 || n >= len(segs) {
						return nil
					}
					return segs[n]
				}
				if !bodyRead {
					bodyRead = true
					body, _ = DecodeJSON(r.Body)
				}
				cur := body
				for _, k := range strings.Split(src, ".") {
					m, ok := cur.(map[string]any)
					if !ok {
						return nil
					}
					cur = m[k]
				}
				return cur
			}
			a := Action{Intent: rule.Intent}
			if v := value(rule.Amount); v != nil {
				var n int64
				var ok bool
				if s, isStr := v.(string); isStr {
					// From a query or a path the amount is text: only plain decimal digits count.
					if s != "" && strings.Trim(s, "0123456789") == "" {
						n, err = strconv.ParseInt(s, 10, 64)
						ok = err == nil
					}
				} else {
					n, ok = integer(v)
				}
				if ok && n >= 0 {
					a.Amount = &n
				}
			}
			a.Currency, _ = value(rule.Currency).(string)
			a.Payee, _ = value(rule.Payee).(string)
			return a
		}
		return Action{}
	}
}

// HTTPGuardConfig of the HTTP guard.
type HTTPGuardConfig struct {
	Upstream  *url.URL    // the application behind the guard
	MaxBody   int64       // octets of request body read (default 1 MiB)
	Logger    *log.Logger // decisions, with their reasons, for the relying party's own logs (default: none)
	OnReceipt func(receipt string)
}

// HeaderIntent is the request header the HTTP guard sets to the intent it established, for the application behind it.
const HeaderIntent = "Atl-Edge-Intent"

// NewHTTPGuard returns a reverse proxy that verifies every request in full before the application sees it. The
// application learns the level, the agent, the operator and the intent from the Atl-Edge-* request headers (those a
// caller sent are removed). When it did NOT carry an action out, it answers with Atl-Action: not-performed: the spend is
// given back, no receipt is issued, and the agent reads Agent-Trust-Released: ?1. A request that never reached it is
// given back too. Any other answer, an error status included, leaves the spend and issues the receipt: an error status
// alone does not say whether the action ran.
func NewHTTPGuard(t *ToolVerifier, gc HTTPGuardConfig) http.Handler {
	logf := func(format string, args ...any) {
		if gc.Logger != nil {
			gc.Logger.Printf(format, args...)
		}
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/.well-known/atl-edge" {
			sendJSON(w, http.StatusOK, map[string]any{"software": "atl-edge", "atlVersion": Version, "origin": t.cfg.Origin, "steps": "1-10", "maxLevel": maxLevel, "receipts": t.receiptDID})
			return
		}
		var logDecision func(string, ...any)
		if gc.Logger != nil {
			logDecision = gc.Logger.Printf
		}
		a, body := t.admit(w, r, gc.MaxBody, logDecision)
		if a == nil {
			return
		}
		d := a.Decision
		if d.Decision == "confirm" {
			confirmWithoutChannel(w, a)
			return
		}
		u := *gc.Upstream
		u.Path = singleJoin(gc.Upstream.Path, r.URL.Path)
		u.RawQuery = r.URL.RawQuery
		var sent atomic.Bool // true once the request's headers were written: from then on the application may have acted
		ctx := httptrace.WithClientTrace(r.Context(), &httptrace.ClientTrace{WroteHeaders: func() { sent.Store(true) }})
		req, err := http.NewRequestWithContext(ctx, r.Method, u.String(), bytes.NewReader(body))
		if err != nil {
			a.Release()
			sendJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream unavailable"})
			return
		}
		for k, vs := range r.Header {
			switch strings.ToLower(k) {
			case "host", "content-length", "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-connection":
				continue
			}
			req.Header[k] = vs
		}
		for _, k := range []string{HeaderLevel, HeaderIdentified, HeaderAgent, HeaderOperator, HeaderVia, HeaderClaimed, HeaderIntent} {
			req.Header.Del(k) // never trust these from a caller
		}
		req.Header.Set(HeaderLevel, strconv.Itoa(d.Level))
		req.Header.Set(HeaderIdentified, strconv.FormatBool(d.Identified))
		if d.Identified {
			req.Header.Set(HeaderAgent, d.Agent)
			req.Header.Set(HeaderOperator, d.Operator)
			req.Header.Set(HeaderVia, d.Via)
		}
		if d.Intent != "" {
			req.Header.Set(HeaderIntent, d.Intent)
		}
		req.Host = gc.Upstream.Host
		resp, err := client.Do(req)
		if err != nil {
			if !sent.Load() {
				released, _ := a.Release()
				if released {
					w.Header().Set(Released, "?1")
				}
				logf("http release=%t cause=not-sent intent=%s agent=%s", released, d.Intent, d.Agent)
			} else if d.Receipt != "" && gc.OnReceipt != nil {
				gc.OnReceipt(d.Receipt) // it reached the application and nothing says it did not run: spent, on the record
			}
			sendJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream unavailable"})
			return
		}
		defer resp.Body.Close()
		for k, vs := range resp.Header {
			if strings.EqualFold(k, Released) || strings.EqualFold(k, "Agent-Trust-Receipt") {
				continue // the guard's to set, never the application's
			}
			w.Header()[k] = vs
		}
		if resp.Header.Get(ActionOutcome) == NotPerformed {
			released, err := a.Release()
			if released {
				w.Header().Set(Released, "?1")
			}
			logf("http release=%t cause=%s intent=%s agent=%s error=%v", released, NotPerformed, d.Intent, d.Agent, err)
		} else {
			a.settle()
			if d.Receipt != "" {
				w.Header().Set("Agent-Trust-Receipt", `"`+d.Receipt+`"`)
				if gc.OnReceipt != nil {
					gc.OnReceipt(d.Receipt)
				}
			}
		}
		w.WriteHeader(resp.StatusCode)
		_, _ = io.Copy(w, resp.Body)
	})
}
