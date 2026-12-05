package atl

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
)

// Full verification of an HTTP request (clause 8.1, steps 1 to 10), for a relying party written in Go. The edge
// (Verifier.Verify, NewProxy) stops at step 5 and leaves the mandate to the application behind it; this is that
// application's part. Steps 1 to 3 are the edge's own code, steps 4 to 10 are those of the tool calls (mcp.go): one
// mandate store, one store of held values and one policy serve both bindings of a relying party.

// VerifyRequest decides on an HTTP request. The relying party qualifies the request itself, with
// ToolConfig.ClassifyRequest (5.4 b). A request with no Agent-Trust field is at level L0; one whose field does not
// verify is refused, never taken as L0 (7.3). When the decision carries a receipt, the relying party returns it in the
// response field Agent-Trust-Receipt.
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

// PolicyPath is where Handler publishes the policy (7.2 a). A provisional location: the specification does not yet say
// where the policy is published.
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
}

// Accepted is what the middleware hands to the application for a request it let through: the decision, the body it
// read, and the way to give the mandate's spend back.
type Accepted struct {
	Decision Decision
	Body     []byte
	t        *ToolVerifier
}

// Release gives back what accepting the request spent on its mandate. The application calls it when it KNOWS the action
// did not take place: it refused it itself, or could not start it. A request that may have been carried out stays spent.
// False when there was nothing to give back, or it was already given back.
func (a *Accepted) Release() (bool, error) { return a.t.Release(a.Decision) }

type acceptedKey struct{}

// AcceptedFrom returns what the middleware decided for this request, or nil when the request did not pass through it.
func AcceptedFrom(r *http.Request) *Accepted {
	a, _ := r.Context().Value(acceptedKey{}).(*Accepted)
	return a
}

// Handler is the middleware of a relying party: it verifies each request in full and calls next only for those it
// accepts. A refusal is answered 403 and says which level is required, or which members to send inline, never which
// verification failed (8.2).
func (t *ToolVerifier) Handler(next http.Handler, hc HandlerConfig) http.Handler {
	if hc.MaxBody <= 0 {
		hc.MaxBody = 1 << 20
	}
	send := func(w http.ResponseWriter, status int, body any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.RequestURI() == PolicyPath {
			send(w, http.StatusOK, t.PolicyDocument())
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, hc.MaxBody+1))
		if err != nil {
			send(w, http.StatusBadRequest, map[string]string{"error": "refused"})
			return
		}
		if int64(len(body)) > hc.MaxBody {
			send(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "refused"})
			return
		}
		h := map[string]string{}
		for k, vals := range r.Header {
			h[strings.ToLower(k)] = strings.Join(vals, ", ")
		}
		d := t.VerifyRequest(Request{Method: r.Method, URL: r.URL.RequestURI(), Headers: h, Body: body})
		if d.Receipt != "" {
			w.Header().Set("Agent-Trust-Receipt", `"`+d.Receipt+`"`)
		}
		if d.Decision == "refuse" {
			if d.Required != nil {
				w.Header().Set("Agent-Trust-Required", "level="+strconv.Itoa(*d.Required))
			}
			if len(d.Inline) > 0 {
				w.Header().Set(InlineHeader, strings.Join(d.Inline, ", "))
			}
			send(w, http.StatusForbidden, map[string]string{"error": "refused"})
			return
		}
		a := &Accepted{Decision: d, Body: body, t: t}
		r = r.WithContext(context.WithValue(r.Context(), acceptedKey{}, a))
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		if d.Decision == "confirm" {
			if hc.OnConfirm != nil {
				hc.OnConfirm(w, r, a)
				return
			}
			// No confirmation channel: nothing will run, so nothing stays spent.
			if released, err := a.Release(); released && err == nil {
				w.Header().Set(Released, "?1")
			}
			send(w, http.StatusAccepted, map[string]string{"status": "confirmation-required"})
			return
		}
		next.ServeHTTP(w, r)
	})
}
