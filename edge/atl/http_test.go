package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
)

// The full verification of HTTP requests in Go, held to the vectors the JavaScript reference publishes: for every
// request, the same decision, level, reason and required level as the reference's full verification.

type vecAction struct {
	Intent   string `json:"intent"`
	Amount   *int64 `json:"amount"`
	Currency string `json:"currency"`
	Payee    string `json:"payee"`
}

func (a vecAction) action() Action {
	return Action{Intent: a.Intent, Amount: a.Amount, Currency: a.Currency, Payee: a.Payee}
}

type vecRequest struct {
	Method  string            `json:"method"`
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	Body    *string           `json:"body"`
}

func (r vecRequest) request() Request {
	out := Request{Method: r.Method, URL: r.URL, Headers: lower(r.Headers)}
	if r.Body != nil {
		out.Body = []byte(*r.Body)
	}
	return out
}

type fullRP struct {
	Origin           string                       `json:"origin"`
	TrustAnchors     []string                     `json:"trustAnchors"`
	PrincipalIssuers []string                     `json:"principalIssuers"`
	Policy           map[string]Rule              `json:"policy"`
	WebBotAuthKeys   map[string]map[string]string `json:"webBotAuthKeys"`
}

// verifier builds a full verifier for the relying party of a vector file. action points at what the relying party says
// the next request does: the vectors give it with each request.
func (rp fullRP) verifier(t *testing.T, now int64, action *Action) *ToolVerifier {
	t.Helper()
	keys := map[string]WBAKey{}
	for jkt, k := range rp.WebBotAuthKeys {
		x, err := base64.RawURLEncoding.DecodeString(k["x"])
		if err != nil {
			t.Fatal(err)
		}
		keys[jkt] = WBAKey{Public: ed25519.PublicKey(x), Operator: k["operator"]}
	}
	v, err := NewToolVerifier(ToolConfig{
		Config:           Config{Origin: rp.Origin, TrustAnchors: rp.TrustAnchors, WBAKeys: keys, Now: func() int64 { return now }},
		PrincipalIssuers: rp.PrincipalIssuers,
		Policy:           rp.Policy,
		ClassifyRequest:  func(Request) Action { return *action },
	})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestHTTPVectorsInFull(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Now          int64  `json:"now"`
		RelyingParty fullRP `json:"relyingParty"`
		Vectors      []struct {
			Name    string     `json:"name"`
			Action  vecAction  `json:"action"`
			Request vecRequest `json:"request"`
			Expect  struct {
				Decision string  `json:"decision"`
				Level    int     `json:"level"`
				Reason   *string `json:"reason"`
				Required *int    `json:"required"`
			} `json:"expect"`
		} `json:"vectors"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if len(f.Vectors) < 50 {
		t.Fatalf("control: only %d vectors", len(f.Vectors))
	}
	outcomes := map[string]int{}
	for _, vec := range f.Vectors {
		t.Run(vec.Name, func(t *testing.T) {
			action := vec.Action.action()
			v := f.RelyingParty.verifier(t, f.Now, &action) // a fresh verifier: vectors are independent
			got := v.VerifyRequest(vec.Request.request())
			wantReason := ""
			if vec.Expect.Reason != nil {
				wantReason = *vec.Expect.Reason
			}
			if got.Decision != vec.Expect.Decision || got.Level != vec.Expect.Level || got.Reason != wantReason || !reflect.DeepEqual(got.Required, vec.Expect.Required) {
				t.Errorf("got %s/L%d/%q/required=%v (%s), want %s/L%d/%q/required=%v", got.Decision, got.Level, got.Reason, deref(got.Required), got.Detail, vec.Expect.Decision, vec.Expect.Level, wantReason, deref(vec.Expect.Required))
			}
			outcomes[got.Decision+"/"+got.Reason]++
		})
	}
	// Control: the vectors reach every kind of decision and the refusals of steps 6 to 10, which the edge never reaches.
	for _, o := range []string{"accept/", "accept-with-limits/", "confirm/", "refuse/insufficient-level", "refuse/mandate-widened", "refuse/principal-invalid", "refuse/limit-exceeded", "refuse/payee-not-allowed", "refuse/out-of-scope", "refuse/wrong-audience"} {
		if outcomes[o] == 0 {
			t.Errorf("control: no vector ended in %s (%v)", o, outcomes)
		}
	}
}

func deref(p *int) any {
	if p == nil {
		return nil
	}
	return *p
}

func TestHTTPByDigestVectors(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "by-digest-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Now          int64  `json:"now"`
		RelyingParty fullRP `json:"relyingParty"`
		Sequences    []struct {
			Name    string `json:"name"`
			Binding string `json:"binding"`
			Steps   []struct {
				About   string     `json:"about"`
				Request vecRequest `json:"request"`
				Action  vecAction  `json:"action"`
				Expect  struct {
					Decision string   `json:"decision"`
					Level    int      `json:"level"`
					Reason   *string  `json:"reason"`
					Inline   []string `json:"inline"`
				} `json:"expect"`
			} `json:"steps"`
		} `json:"sequences"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	ran, hinted, byDigest := 0, 0, 0
	for _, q := range f.Sequences {
		if q.Binding != "http" {
			continue
		}
		var action Action
		v := f.RelyingParty.verifier(t, f.Now, &action) // one verifier for the sequence: it remembers what it verified
		for i, step := range q.Steps {
			action = step.Action.action()
			got := v.VerifyRequest(step.Request.request())
			wantReason := ""
			if step.Expect.Reason != nil {
				wantReason = *step.Expect.Reason
			}
			if got.Decision != step.Expect.Decision || got.Level != step.Expect.Level || got.Reason != wantReason || !reflect.DeepEqual(got.Inline, step.Expect.Inline) {
				t.Errorf("%s step %d (%s): got %s/L%d/%q/inline=%v, want %s/L%d/%q/inline=%v", q.Name, i+1, step.About, got.Decision, got.Level, got.Reason, got.Inline, step.Expect.Decision, step.Expect.Level, wantReason, step.Expect.Inline)
			}
			ran++
			if len(got.Inline) > 0 {
				hinted++
			}
			if got.Decision == "accept" && strings.Contains(step.Request.Headers["agent-trust"], "mandate-digest=") {
				byDigest++
			}
		}
	}
	if ran < 3 || hinted == 0 || byDigest == 0 {
		t.Fatalf("control: %d steps, %d with a hint, %d accepted by digest", ran, hinted, byDigest)
	}
}

// ---------------------------------------------------------------- fresh requests, signed in Go

type httpOpts struct {
	level                                int
	intent, mandate, nonce, body, method string
	opDigest, mandateDigest, proofDigest bool
	extra                                []string // members added as they are, to build what no honest agent sends
}

// request builds a signed HTTP request, as an agent would send it.
func (k *kit) request(t *testing.T, path string, o httpOpts) Request {
	t.Helper()
	digest := func(v string) string {
		h := sha256.Sum256([]byte(v))
		return ":" + base64.StdEncoding.EncodeToString(h[:]) + ":"
	}
	at := []string{`atl-version="0.3"`, `agent-id="` + k.agent.did + `"`, "trust-level=" + strconv.Itoa(o.level)}
	if o.opDigest {
		at = append(at, "operator-digest="+digest(k.bundle()))
	} else {
		at = append(at, `operator="`+k.bundle()+`"`)
	}
	if o.mandate != "" {
		if o.proofDigest {
			at = append(at, "principal-digest="+digest(k.proof()))
		} else {
			at = append(at, `principal="`+k.proof()+`"`)
		}
		if o.mandateDigest {
			at = append(at, "mandate-digest="+digest(o.mandate))
		} else {
			at = append(at, `mandate="`+o.mandate+`"`)
		}
	}
	if o.intent != "" {
		at = append(at, "intent="+o.intent)
	}
	at = append(at, o.extra...)
	method := o.method
	if method == "" {
		method = "POST"
	}
	h := map[string]string{"agent-trust": strings.Join(at, ", ")}
	components := []string{"@method", "@target-uri", "agent-trust"}
	if o.body != "" {
		h["content-digest"] = ContentDigest([]byte(o.body))
		components = append(components, "content-digest")
	}
	params := `("` + strings.Join(components, `" "`) + `");created=` + strconv.FormatInt(k.now, 10) + `;expires=` + strconv.FormatInt(k.now+60, 10) + `;nonce="` + o.nonce + `";keyid="` + k.agent.kid + `";tag="atl"`
	base, err := SignatureBase(method, k.origin+path, h, components, params)
	if err != nil {
		t.Fatal(err)
	}
	h["signature-input"] = "atl=" + params
	h["signature"] = "atl=:" + base64.StdEncoding.EncodeToString(ed25519.Sign(k.agent.priv, []byte(base))) + ":"
	return Request{Method: method, URL: path, Headers: h, Body: []byte(o.body)}
}

// The bank over HTTP: POST /transfers moves money, GET /balance reads.
func bankRequestClassify(r Request) Action {
	switch {
	case r.Method == "GET" && r.URL == "/balance":
		return Action{Intent: "balance"}
	case r.Method == "POST" && r.URL == "/transfers":
		var b struct {
			Amount   *int64 `json:"amount"`
			Currency string `json:"currency"`
			To       string `json:"to"`
		}
		_ = json.Unmarshal(r.Body, &b)
		return Action{Intent: "transfer", Amount: b.Amount, Currency: b.Currency, Payee: b.To}
	case r.Method == "POST" && r.URL == "/wires":
		return Action{Intent: "wire"}
	}
	return Action{}
}

func (k *kit) httpVerifier(t *testing.T, edit func(*ToolConfig)) *ToolVerifier {
	t.Helper()
	tc := k.config(map[string]Rule{"balance": {MinLevel: lvl(1)}, "transfer": {MinLevel: lvl(2)}, "wire": {MinLevel: lvl(2), Confirm: true}}, nil)
	tc.ClassifyRequest = bankRequestClassify
	if edit != nil {
		edit(&tc)
	}
	v, err := NewToolVerifier(tc)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func usd(max int64, payees ...any) []map[string]any {
	s := map[string]any{"intent": "transfer", "maxAmount": max, "currency": "USD"}
	if len(payees) > 0 {
		s["payees"] = payees
	}
	return []map[string]any{s}
}

func TestHTTPFullMandateIsSpentAndTheRequestCannotBeReplayed(t *testing.T) {
	k := newKit()
	v := k.httpVerifier(t, nil)
	is := func(label string, d Decision, decision, reason string, level int) {
		t.Helper()
		if d.Decision != decision || d.Reason != reason || d.Level != level {
			t.Fatalf("%s: got %s/%q/L%d (%s), want %s/%q/L%d", label, d.Decision, d.Reason, d.Level, d.Detail, decision, reason, level)
		}
	}
	body := `{"amount":30000,"currency":"USD","to":"Landlord"}`
	// A budget of USD 500 covers one transfer of 300, not two.
	budget := k.mandate("http-budget", "budget", usd(50000))
	is("first of the budget", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: budget, nonce: "a1", body: body})), "accept", "", 2)
	is("second exceeds it", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: budget, nonce: "a2", body: body})), "refuse", "mandate-exhausted", 0)
	// A single-use mandate is used once.
	single := k.mandate("http-single", "single", usd(50000))
	first := k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: single, nonce: "b1", body: body})
	is("single use", v.VerifyRequest(first), "accept", "", 2)
	is("the same request again", v.VerifyRequest(first), "refuse", "replay", 0)
	is("single use, a new request", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: single, nonce: "b2", body: body})), "refuse", "mandate-exhausted", 0)
	// The relying party, not the agent, says what the request does: the body decides the amount and the payee.
	named := k.mandate("http-payee", "repeat", usd(50000, "Landlord"))
	is("named payee", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: named, nonce: "c1", body: body})), "accept", "", 2)
	is("another payee", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: named, nonce: "c2", body: `{"amount":30000,"currency":"USD","to":"Mallory"}`})), "refuse", "payee-not-allowed", 0)
	is("above the limit", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: named, nonce: "c3", body: `{"amount":50001,"currency":"USD","to":"Landlord"}`})), "refuse", "limit-exceeded", 0)
	is("declared intent is not what the request does", v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "balance", mandate: named, nonce: "c4", body: body})), "refuse", "intent-mismatch", 0)
	// Level 1 identifies the agent and no more: it reads, it does not transfer.
	is("level 1 reads", v.VerifyRequest(k.request(t, "/balance", httpOpts{level: 1, intent: "balance", nonce: "d1", method: "GET"})), "accept", "", 1)
	d := v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 1, intent: "transfer", nonce: "d2", body: body}))
	is("level 1 does not transfer", d, "refuse", "insufficient-level", 1)
	if d.Required == nil || *d.Required != 2 {
		t.Fatalf("required level: %v", deref(d.Required))
	}
	// No field at all: level 0. An address the relying party does not classify has no rule.
	is("anonymous", v.VerifyRequest(Request{Method: "GET", URL: "/balance", Headers: map[string]string{}}), "refuse", "insufficient-level", 0)
	is("not classified", v.VerifyRequest(k.request(t, "/other", httpOpts{level: 1, nonce: "d3", method: "GET"})), "refuse", "no-policy", 1)
	// Revocation, learnt after the mandate was issued, stops the agent at step 5.
	revoked := k.httpVerifier(t, func(tc *ToolConfig) { tc.Revoked = func(d string) bool { return d == k.agent.did } })
	is("revoked", revoked.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: named, nonce: "e1", body: body})), "refuse", "revoked", 0)
	stale := k.httpVerifier(t, func(tc *ToolConfig) { tc.RevocationFresh = func(int64) bool { return false } })
	is("stale revocation list: level 1 still served", stale.VerifyRequest(k.request(t, "/balance", httpOpts{level: 1, intent: "balance", nonce: "f1", method: "GET"})), "accept", "", 1)
	is("stale revocation list: level 2 refused", stale.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: named, nonce: "f2", body: body})), "refuse", "revocation-stale", 0)
}

func TestHTTPFullByDigestHintAndSharedStores(t *testing.T) {
	k := newKit()
	// Two copies of one relying party share what they hold and what was spent, as two processes share Redis.
	held, spent := NewMemoryHeldStore(), NewMemoryMandateStore()
	shared := func(tc *ToolConfig) { tc.Held, tc.Mandates = held, spent }
	a, b := k.httpVerifier(t, shared), k.httpVerifier(t, shared)
	body := `{"amount":20000,"currency":"USD","to":"Landlord"}`
	m := k.mandate("http-digest", "budget", usd(50000))
	all := func(nonce string) Request {
		return k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: nonce, body: body, opDigest: true, mandateDigest: true, proofDigest: true})
	}
	d := a.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "g0", body: body, mandateDigest: true, proofDigest: true}))
	if d.Decision != "refuse" || d.Reason != "mandate-unknown" || !reflect.DeepEqual(d.Inline, []string{"mandate", "principal"}) {
		t.Fatalf("never seen: %+v", d)
	}
	// A relying party that never saw the operator attestation asks for it first: it is checked at step 4.
	if d := k.httpVerifier(t, nil).VerifyRequest(all("g1")); d.Reason != "operator-unknown" || !reflect.DeepEqual(d.Inline, []string{"operator"}) {
		t.Fatalf("operator never seen: %+v", d)
	}
	if d := a.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "g2", body: body})); d.Decision != "accept" {
		t.Fatalf("inline: %+v", d)
	}
	// The other copy never saw them inline: it accepts the digests, and the budget is one budget (200 + 200, then no more).
	if d := b.VerifyRequest(all("g3")); d.Decision != "accept" || d.Level != 2 {
		t.Fatalf("by digest on the other copy: %+v", d)
	}
	if d := a.VerifyRequest(all("g4")); d.Reason != "mandate-exhausted" {
		t.Fatalf("the budget is shared: %+v", d)
	}
	// A member given both inline and by digest is refused before anything is looked up, at the full verifier and at the
	// edge alike; so is a digest that is not a SHA-256 digest. Neither is answered with a hint.
	h := sha256.Sum256([]byte(m))
	both := "mandate-digest=:" + base64.StdEncoding.EncodeToString(h[:]) + ":"
	edge, _ := NewVerifier(k.config(nil, nil).Config)
	for label, o := range map[string]httpOpts{
		"both forms":   {level: 2, intent: "transfer", mandate: m, body: body, extra: []string{both}},
		"short digest": {level: 2, intent: "transfer", body: body, extra: []string{`principal="` + k.proof() + `"`, "mandate-digest=:AAAA:"}},
	} {
		o.nonce = "x-" + label
		if d := a.VerifyRequest(k.request(t, "/transfers", o)); d.Reason != "malformed" || d.Inline != nil || d.Identified {
			t.Fatalf("%s: %+v", label, d)
		}
		o.nonce = "y-" + label
		if r := edge.Verify(k.request(t, "/transfers", o)); r.Decision != "refuse" || r.Reason != "malformed" {
			t.Fatalf("%s at the edge: %+v", label, r)
		}
	}
	// A hint can be turned off: the refusal then looks like any other.
	quiet := k.httpVerifier(t, func(tc *ToolConfig) { tc.NoInlineHint = true })
	if d := quiet.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "g5", body: body, mandateDigest: true, proofDigest: true})); d.Reason != "mandate-unknown" || d.Inline != nil {
		t.Fatalf("hint turned off: %+v", d)
	}
}

func TestHTTPHandler(t *testing.T) {
	k := newKit()
	seed := sha256.Sum256([]byte("receipts"))
	v := k.httpVerifier(t, func(tc *ToolConfig) { tc.ReceiptSeed = seed[:] })
	var reached []string
	failNext, lateRelease := false, false
	app := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		a := AcceptedFrom(r)
		got, _ := io.ReadAll(r.Body)
		if a == nil || string(got) != string(a.Body) {
			t.Errorf("the application does not get the decision and the body: %v %q", a, got)
			return
		}
		reached = append(reached, a.Decision.Decision+"/"+a.Decision.Agent)
		if lateRelease {
			// Too late: the response has started, the action is the application's, and the spend is final.
			w.WriteHeader(http.StatusCreated)
			if released, _ := a.Release(); released {
				t.Error("a spend was given back after the response started")
			}
			return
		}
		if failNext {
			// The application knows it did not carry the action out: it gives the spend back and says so.
			if released, err := a.Release(); !released || err != nil {
				t.Errorf("release: %v %v", released, err)
			}
			w.WriteHeader(http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusCreated)
	})
	var ledger []string
	srv := httptest.NewServer(v.Handler(app, HandlerConfig{MaxBody: 4096, OnReceipt: func(r string) { ledger = append(ledger, r) }}))
	defer srv.Close()
	do := func(r Request) *http.Response {
		t.Helper()
		req, _ := http.NewRequest(r.Method, srv.URL+r.URL, strings.NewReader(string(r.Body)))
		for name, val := range r.Headers {
			req.Header.Set(name, val)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	body := `{"amount":30000,"currency":"USD","to":"Landlord"}`
	budget := k.mandate("h-budget", "budget", usd(50000))
	transfer := func(nonce string, o func(*httpOpts)) Request {
		opts := httpOpts{level: 2, intent: "transfer", mandate: budget, nonce: nonce, body: body}
		if o != nil {
			o(&opts)
		}
		return k.request(t, "/transfers", opts)
	}

	// Accepted: the application runs, and the response carries a receipt signed by the relying party for THIS request.
	first := transfer("h1", nil)
	res := do(first)
	if res.StatusCode != http.StatusCreated || len(reached) != 1 || reached[0] != "accept/"+k.agent.did {
		t.Fatalf("accepted: %d %v", res.StatusCode, reached)
	}
	receipt := strings.Trim(res.Header.Get("Agent-Trust-Receipt"), `"`)
	claims, typ, err := VerifyToken(receipt)
	if err != nil || typ != "atl-receipt" || claims["iss"] != v.ReceiptDID() || claims["decision"] != "accept" {
		t.Fatalf("receipt: %v %q %v", err, typ, claims)
	}
	rd := sha256.Sum256([]byte(first.Headers["agent-trust"] + "\n" + first.Headers["signature-input"] + "\n" + first.Headers["signature"]))
	if len(ledger) != 1 || ledger[0] != receipt {
		t.Fatalf("ledger: %d receipts", len(ledger))
	}
	if claims["request"] != base64.StdEncoding.EncodeToString(rd[:]) {
		t.Fatalf("the receipt names another request: %v", claims["request"])
	}

	// Refused: the application is not reached; the answer says what level is needed, never which check failed.
	res = do(transfer("h2", nil))
	if res.StatusCode != http.StatusForbidden || len(reached) != 1 || res.Header.Get("Agent-Trust-Receipt") != "" || res.Header.Get("Agent-Trust-Required") != "" {
		t.Fatalf("budget exhausted: %d %v %v", res.StatusCode, reached, res.Header)
	}
	res = do(k.request(t, "/transfers", httpOpts{level: 1, intent: "transfer", nonce: "h3", body: body}))
	if res.StatusCode != http.StatusForbidden || res.Header.Get("Agent-Trust-Required") != "level=2" {
		t.Fatalf("insufficient level: %d %v", res.StatusCode, res.Header)
	}
	other := k.mandate("h-other", "budget", usd(50000))
	res = do(transfer("h4", func(o *httpOpts) { o.mandate, o.mandateDigest, o.proofDigest = other, true, true }))
	if res.StatusCode != http.StatusForbidden || res.Header.Get(InlineHeader) != "mandate" {
		t.Fatalf("hint: %d %q", res.StatusCode, res.Header.Get(InlineHeader))
	}

	// The application did not carry the action out and gave the spend back: the budget covers the next one.
	failNext = true
	if res = do(transfer("h5", func(o *httpOpts) { o.mandate = other })); res.StatusCode != http.StatusConflict || res.Header.Get("Agent-Trust-Receipt") != "" || res.Header.Get(Released) != "?1" {
		t.Fatalf("application refusal: %d receipt=%q released=%q", res.StatusCode, res.Header.Get("Agent-Trust-Receipt"), res.Header.Get(Released))
	}
	if len(ledger) != 1 {
		t.Fatalf("a released request reached the ledger: %d", len(ledger))
	}
	failNext = false
	if res = do(transfer("h6", func(o *httpOpts) { o.mandate = other })); res.StatusCode != http.StatusCreated {
		t.Fatalf("after the release: %d", res.StatusCode)
	}
	if res = do(transfer("h7", func(o *httpOpts) { o.mandate = other })); res.StatusCode != http.StatusForbidden {
		t.Fatalf("the budget is spent once the action took place: %d", res.StatusCode)
	}

	// A release attempted once the response has started gives nothing back: the budget covers 300, then not 300 more.
	late := k.mandate("h-late", "budget", usd(50000))
	lateRelease = true
	if res = do(transfer("h11", func(o *httpOpts) { o.mandate = late })); res.StatusCode != http.StatusCreated || res.Header.Get("Agent-Trust-Receipt") == "" {
		t.Fatalf("late release: %d %v", res.StatusCode, res.Header)
	}
	lateRelease = false
	if res = do(transfer("h12", func(o *httpOpts) { o.mandate = late })); res.StatusCode != http.StatusForbidden {
		t.Fatalf("the late release gave the spend back: %d", res.StatusCode)
	}

	// Confirmation required and no channel for it: 202, nothing runs, nothing stays spent.
	n := len(reached)
	wire := k.mandate("h-wire", "single", []map[string]any{{"intent": "wire"}})
	for _, nonce := range []string{"h8", "h9"} {
		res = do(k.request(t, "/wires", httpOpts{level: 2, intent: "wire", mandate: wire, nonce: nonce, body: "{}"}))
		if res.StatusCode != http.StatusAccepted || res.Header.Get(Released) != "?1" || len(reached) != n {
			t.Fatalf("confirm %s: %d released=%q %v", nonce, res.StatusCode, res.Header.Get(Released), reached)
		}
	}

	// The policy is published, and a body over the limit is not read.
	res, err = http.Get(srv.URL + PolicyPath)
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Origin  string `json:"origin"`
		Max     int    `json:"max-level"`
		Actions map[string]struct {
			Min     int  `json:"min-level"`
			Confirm bool `json:"confirm"`
		} `json:"actions"`
	}
	if err := json.NewDecoder(res.Body).Decode(&doc); err != nil || doc.Origin != k.origin || doc.Max != 2 || doc.Actions["wire"].Min != 2 || !doc.Actions["wire"].Confirm || doc.Actions["balance"].Min != 1 {
		t.Fatalf("policy document: %v %+v", err, doc)
	}
	res.Body.Close()
	if res = do(transfer("h10", func(o *httpOpts) { o.body = `{"pad":"` + strings.Repeat("x", 5000) + `"}` })); res.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("too large: %d", res.StatusCode)
	}
}

func TestABindingWithoutItsClassifierRefusesEverything(t *testing.T) {
	k := newKit()
	// Tools only: an HTTP request is refused, even where the policy has a fallback rule that would let it in.
	tools, err := NewToolVerifier(k.config(map[string]Rule{"*": {MinLevel: lvl(0)}}, bankClassify))
	if err != nil {
		t.Fatal(err)
	}
	if d := tools.VerifyRequest(Request{Method: "GET", URL: "/", Headers: map[string]string{}}); d.Decision != "refuse" || d.Reason != "no-policy" {
		t.Fatalf("HTTP on a verifier of tools: %+v", d)
	}
	// HTTP only: a tool call is refused in the same way.
	tc := k.config(map[string]Rule{"*": {MinLevel: lvl(0)}}, nil)
	tc.ClassifyRequest = bankRequestClassify
	web, err := NewToolVerifier(tc)
	if err != nil {
		t.Fatal(err)
	}
	if d := web.VerifyToolCall(k.call(t, "1", "get_balance", map[string]any{}, 1, "balance", "", "n1", false)); d.Decision != "refuse" || d.Reason != "no-policy" {
		t.Fatalf("a tool call on a verifier of HTTP: %+v", d)
	}
	if d := web.VerifyRequest(Request{Method: "GET", URL: "/", Headers: map[string]string{}}); d.Decision != "accept" {
		t.Fatalf("control: the fallback rule serves HTTP there: %+v", d)
	}
	if _, err := NewToolVerifier(k.config(nil, nil)); err == nil {
		t.Fatal("a verifier with no classifier at all was built")
	}
}
