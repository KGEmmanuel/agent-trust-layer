package atl

import (
	"crypto/sha256"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/alicebob/miniredis/v2"
)

func i64(n int64) *int64 { return &n }

func TestClassifyByRoutes(t *testing.T) {
	c := ClassifyByRoutes(routes)
	body := `{"amount":{"value":1250,"currency":"USD"},"to":"Landlord"}`
	cases := []struct {
		name string
		r    Request
		want Action
	}{
		{"body fields", Request{Method: "POST", URL: "/accounts/42/transfers", Body: []byte(body)}, Action{Intent: "transfer", Amount: i64(1250), Currency: "USD", Payee: "Landlord"}},
		{"method is part of the rule", Request{Method: "GET", URL: "/accounts/42/transfers"}, Action{}},
		{"a path longer than its pattern", Request{Method: "GET", URL: "/accounts/42/balance/extra"}, Action{}},
		{"a signed query amount", Request{Method: "POST", URL: "/quotes?amount=%2B900"}, Action{Intent: "quote", Currency: "EUR", Payee: "quotes"}},
		{"negative body amount", Request{Method: "POST", URL: "/accounts/1/transfers", Body: []byte(`{"amount":{"value":-5,"currency":"USD"}}`)}, Action{Intent: "transfer", Currency: "USD"}},
		{"one segment per star", Request{Method: "POST", URL: "/accounts/42/x/transfers", Body: []byte(body)}, Action{}},
		{"query string ignored by the path", Request{Method: "GET", URL: "/accounts/7/balance?full=1"}, Action{Intent: "balance"}},
		{"query, constant, path", Request{Method: "POST", URL: "/quotes?amount=900"}, Action{Intent: "quote", Amount: i64(900), Currency: "EUR", Payee: "quotes"}},
		{"query amount that is not digits", Request{Method: "POST", URL: "/quotes?amount=9e2"}, Action{Intent: "quote", Currency: "EUR", Payee: "quotes"}},
		{"negative query amount", Request{Method: "POST", URL: "/quotes?amount=-5"}, Action{Intent: "quote", Currency: "EUR", Payee: "quotes"}},
		{"missing amount is not zero", Request{Method: "POST", URL: "/accounts/1/transfers", Body: []byte(`{"to":"Landlord"}`)}, Action{Intent: "transfer", Payee: "Landlord"}},
		{"fractional amount", Request{Method: "POST", URL: "/accounts/1/transfers", Body: []byte(`{"amount":{"value":12.5,"currency":"USD"}}`)}, Action{Intent: "transfer", Currency: "USD"}},
		{"body that is not JSON", Request{Method: "POST", URL: "/accounts/1/transfers", Body: []byte(`amount=5`)}, Action{Intent: "transfer"}},
		{"remainder", Request{Method: "DELETE", URL: "/docs/a/b/c"}, Action{Intent: "read"}},
		{"nothing matches", Request{Method: "GET", URL: "/"}, Action{}},
	}
	for _, tc := range cases {
		r := tc.r
		r.Headers = map[string]string{}
		if got := c(r); !sameAction(got, tc.want) {
			t.Errorf("%s: got %s, want %s", tc.name, show(got), show(tc.want))
		}
	}
	if got := ClassifyByRoutes(nil)(Request{Method: "GET", URL: "/docs/a"}); got.Intent != "" {
		t.Errorf("no rule, no intent: %+v", got)
	}
}

// routes is the relying party's table for TestClassifyByRoutes.
var routes = []RouteRule{
	{Method: "POST", Path: "/accounts/*/transfers", Intent: "transfer", Amount: "amount.value", Currency: "amount.currency", Payee: "to"},
	{Method: "GET", Path: "/accounts/*/balance", Intent: "balance"},
	{Method: "POST", Path: "/quotes", Intent: "quote", Amount: "query:amount", Currency: "=EUR", Payee: "path:0"},
	{Path: "/docs/**", Intent: "read"},
}

func sameAction(a, b Action) bool {
	if (a.Amount == nil) != (b.Amount == nil) || (a.Amount != nil && *a.Amount != *b.Amount) {
		return false
	}
	return a.Intent == b.Intent && a.Currency == b.Currency && a.Payee == b.Payee
}

func show(a Action) string {
	amt := "none"
	if a.Amount != nil {
		amt = strconv.FormatInt(*a.Amount, 10)
	}
	return a.Intent + "/" + amt + "/" + a.Currency + "/" + a.Payee
}

// The bank behind the guard, in any language: it never heard of ATL, except that it may say it did not act.
type upstreamBank struct {
	mu       sync.Mutex
	seen     []http.Header
	bodies   []string
	refuseOn string // a payee it refuses itself, saying so with Atl-Action: not-performed
}

func (b *upstreamBank) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	b.mu.Lock()
	b.seen = append(b.seen, r.Header.Clone())
	b.bodies = append(b.bodies, string(body))
	b.mu.Unlock()
	w.Header().Set("Agent-Trust-Receipt", `"forged-by-the-application"`)
	w.Header().Set(Released, "?1") // the application cannot say this either
	if b.refuseOn != "" && strings.Contains(string(body), b.refuseOn) {
		w.Header().Set(ActionOutcome, NotPerformed)
		w.WriteHeader(http.StatusUnprocessableEntity)
		io.WriteString(w, `{"error":"beneficiary blocked"}`)
		return
	}
	if strings.Contains(string(body), `"amount":5000,`) {
		w.WriteHeader(http.StatusInternalServerError) // an error status alone says nothing about whether it acted
		return
	}
	w.WriteHeader(http.StatusCreated)
	io.WriteString(w, `{"ok":true}`)
}

func TestHTTPGuardInFrontOfAnUnmodifiedApplication(t *testing.T) {
	k := newKit()
	bank := &upstreamBank{refuseOn: "Blocked"}
	up := httptest.NewServer(bank)
	defer up.Close()
	upURL, _ := url.Parse(up.URL)
	seed := sha256.Sum256([]byte("guard receipts"))
	tc := k.config(map[string]Rule{"read": {MinLevel: lvl(0)}, "balance": {MinLevel: lvl(1)}, "transfer": {MinLevel: lvl(2)}, "wire": {MinLevel: lvl(2), Confirm: true}}, nil)
	tc.ClassifyRequest = ClassifyByRoutes([]RouteRule{
		{Method: "POST", Path: "/transfers", Intent: "transfer", Amount: "amount", Currency: "currency", Payee: "to"},
		{Method: "GET", Path: "/balance", Intent: "balance"},
		{Method: "POST", Path: "/wires", Intent: "wire"},
		{Method: "GET", Path: "/rates", Intent: "read"},
	})
	tc.ReceiptSeed = seed[:]
	v, err := NewToolVerifier(tc)
	if err != nil {
		t.Fatal(err)
	}
	var ledger []string
	var logs strings.Builder
	guard := httptest.NewServer(NewHTTPGuard(v, HTTPGuardConfig{Upstream: upURL, Logger: log.New(&logs, "", 0), OnReceipt: func(r string) { ledger = append(ledger, r) }}))
	defer guard.Close()
	do := func(r Request, extra map[string]string) (*http.Response, string) {
		t.Helper()
		req, _ := http.NewRequest(r.Method, guard.URL+r.URL, strings.NewReader(string(r.Body)))
		for n, val := range r.Headers {
			req.Header.Set(n, val)
		}
		for n, val := range extra {
			req.Header.Set(n, val)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		return res, string(b)
	}
	budget := k.mandate("g-budget", "budget", usd(50000, "Landlord", "Blocked"))
	send := func(nonce, to string, amount string) (*http.Response, string) {
		return do(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: budget, nonce: nonce, body: `{"amount":` + amount + `,"currency":"USD","to":"` + to + `"}`}), map[string]string{HeaderLevel: "4", HeaderAgent: "did:key:forged", HeaderIntent: "pay"})
	}

	// Accepted: the application sees the level, agent and intent the guard established, not those the caller wrote.
	res, body := send("g1", "Landlord", "30000")
	if res.StatusCode != http.StatusCreated || body != `{"ok":true}` {
		t.Fatalf("accepted: %d %s", res.StatusCode, body)
	}
	h := bank.seen[len(bank.seen)-1]
	if h.Get(HeaderLevel) != "2" || h.Get(HeaderAgent) != k.agent.did || h.Get(HeaderIntent) != "transfer" || h.Get(HeaderIdentified) != "true" {
		t.Fatalf("headers to the application: %v", h)
	}
	if bank.bodies[len(bank.bodies)-1] != `{"amount":30000,"currency":"USD","to":"Landlord"}` {
		t.Fatalf("body to the application: %q", bank.bodies[len(bank.bodies)-1])
	}
	receipt := strings.Trim(res.Header.Get("Agent-Trust-Receipt"), `"`)
	if c, typ, err := VerifyToken(receipt); err != nil || typ != "atl-receipt" || c["decision"] != "accept" || len(ledger) != 1 || ledger[0] != receipt || res.Header.Get(Released) != "" {
		t.Fatalf("receipt: %v %q %v ledger=%d released=%q", err, typ, c, len(ledger), res.Header.Get(Released))
	}

	// The application refuses the payee itself and says so: the spend is given back, no receipt, nothing in the ledger.
	n := len(bank.seen)
	res, _ = send("g2", "Blocked", "15000")
	if res.StatusCode != http.StatusUnprocessableEntity || res.Header.Get(Released) != "?1" || res.Header.Get("Agent-Trust-Receipt") != "" || len(ledger) != 1 || len(bank.seen) != n+1 {
		t.Fatalf("not performed: %d released=%q receipt=%q ledger=%d", res.StatusCode, res.Header.Get(Released), res.Header.Get("Agent-Trust-Receipt"), len(ledger))
	}
	// Given back: 300 + 150 + 150 = 600 would exceed 500, but the refused 150 cost nothing. 300 + 150 fits.
	if res, _ = send("g3", "Landlord", "15000"); res.StatusCode != http.StatusCreated {
		t.Fatalf("after the release: %d", res.StatusCode)
	}
	// An error status that does not say "not performed" stays spent, with its receipt: 300 + 150 + 50 fits, then no more.
	res, _ = send("g4", "Landlord", "5000")
	if res.StatusCode != http.StatusInternalServerError || res.Header.Get("Agent-Trust-Receipt") == "" || res.Header.Get(Released) != "" {
		t.Fatalf("error status: %d %v", res.StatusCode, res.Header)
	}
	if res, _ = send("g5", "Landlord", "100"); res.StatusCode != http.StatusForbidden {
		t.Fatalf("the budget holds: %d", res.StatusCode)
	}
	// The agent is told nothing; the relying party's log says why.
	if !strings.Contains(logs.String(), "reason=mandate-exhausted") || !strings.Contains(logs.String(), "cause=not-performed") {
		t.Fatalf("log: %s", logs.String())
	}
	// An anonymous request where level 0 is enough: the application gets level 0 and none of the forged headers.
	n0 := len(bank.seen)
	if res, _ = do(Request{Method: "GET", URL: "/rates"}, map[string]string{HeaderAgent: "did:key:forged", HeaderClaimed: "4", HeaderVia: "atl", HeaderOperator: "x"}); res.StatusCode != http.StatusCreated || len(bank.seen) != n0+1 {
		t.Fatalf("anonymous read: %d", res.StatusCode)
	}
	for _, name := range []string{HeaderAgent, HeaderClaimed, HeaderVia, HeaderOperator, HeaderIntent} {
		if got := bank.seen[n0].Get(name); got != "" && !(name == HeaderIntent && got == "read") {
			t.Fatalf("forged %s reached the application: %q", name, got)
		}
	}
	if bank.seen[n0].Get(HeaderLevel) != "0" || bank.seen[n0].Get(HeaderIdentified) != "false" {
		t.Fatalf("anonymous level: %v", bank.seen[n0])
	}

	// Refused before the application: it is not reached.
	n = len(bank.seen)
	res, _ = do(k.request(t, "/transfers", httpOpts{level: 1, intent: "transfer", nonce: "g6", body: `{"amount":1,"currency":"USD","to":"Landlord"}`}), nil)
	if res.StatusCode != http.StatusForbidden || res.Header.Get("Agent-Trust-Required") != "level=2" || len(bank.seen) != n {
		t.Fatalf("level 1 transfer: %d %v reached=%d", res.StatusCode, res.Header, len(bank.seen)-n)
	}
	// Anonymous reads of what level 1 needs are refused; the edge stats and the policy document are served.
	if res, _ = do(Request{Method: "GET", URL: "/balance"}, nil); res.StatusCode != http.StatusForbidden || len(bank.seen) != n {
		t.Fatalf("anonymous balance: %d", res.StatusCode)
	}
	if res, body = do(Request{Method: "GET", URL: "/.well-known/atl-edge"}, nil); res.StatusCode != http.StatusOK || !strings.Contains(body, `"steps":"1-10"`) || !strings.Contains(body, v.ReceiptDID()) {
		t.Fatalf("description: %d %s", res.StatusCode, body)
	}
	if res, body = do(Request{Method: "GET", URL: PolicyPath}, nil); res.StatusCode != http.StatusOK || !strings.Contains(body, `"wire":{"confirm":true,"min-level":2}`) {
		t.Fatalf("policy: %d %s", res.StatusCode, body)
	}
	// Confirmation required, and the guard has no way to obtain it: 202, the application is not reached, nothing spent.
	wire := k.mandate("g-wire", "single", []map[string]any{{"intent": "wire"}})
	for _, nonce := range []string{"g7", "g8"} {
		res, _ = do(k.request(t, "/wires", httpOpts{level: 2, intent: "wire", mandate: wire, nonce: nonce, body: "{}"}), nil)
		if res.StatusCode != http.StatusAccepted || res.Header.Get(Released) != "?1" || len(bank.seen) != n {
			t.Fatalf("confirm %s: %d %v", nonce, res.StatusCode, res.Header)
		}
	}
}

func TestHTTPGuardGivesBackARequestThatNeverReachedTheApplication(t *testing.T) {
	k := newKit()
	// An address where nothing listens: the request is never written, so the action cannot have taken place.
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	dead, _ := url.Parse("http://" + l.Addr().String())
	l.Close()
	tc := k.config(map[string]Rule{"transfer": {MinLevel: lvl(2)}}, nil)
	tc.ClassifyRequest = ClassifyByRoutes([]RouteRule{{Method: "POST", Path: "/transfers", Intent: "transfer", Amount: "amount", Currency: "currency"}})
	single := k.mandate("dead-single", "single", usd(50000))
	v, _ := NewToolVerifier(tc)
	guard := httptest.NewServer(NewHTTPGuard(v, HTTPGuardConfig{Upstream: dead}))
	defer guard.Close()
	post := func(nonce string) *http.Response {
		r := k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: single, nonce: nonce, body: `{"amount":100,"currency":"USD"}`})
		req, _ := http.NewRequest("POST", guard.URL+"/transfers", strings.NewReader(string(r.Body)))
		for n, val := range r.Headers {
			req.Header.Set(n, val)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	for _, nonce := range []string{"d1", "d2"} {
		if res := post(nonce); res.StatusCode != http.StatusBadGateway || res.Header.Get(Released) != "?1" || res.Header.Get("Agent-Trust-Receipt") != "" {
			t.Fatalf("%s: %d %v", nonce, res.StatusCode, res.Header)
		}
	}
}

func BenchmarkVerifyRequest(b *testing.B) {
	k := newKit()
	t := &testing.T{}
	tc := k.config(map[string]Rule{"transfer": {MinLevel: lvl(2)}}, nil)
	tc.ClassifyRequest = bankRequestClassify
	v, err := NewToolVerifier(tc)
	if err != nil {
		b.Fatal(err)
	}
	m := k.mandate("bench", "repeat", usd(50000, "Landlord"))
	reqs := make([]Request, b.N)
	for i := range reqs {
		reqs[i] = k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "b" + strconv.Itoa(i), body: `{"amount":30000,"currency":"USD","to":"Landlord"}`})
	}
	b.ResetTimer()
	for i := range reqs {
		if d := v.VerifyRequest(reqs[i]); d.Decision != "accept" {
			b.Fatalf("%+v", d)
		}
	}
}

func BenchmarkVerifyRequestByDigest(b *testing.B) {
	k := newKit()
	t := &testing.T{}
	tc := k.config(map[string]Rule{"transfer": {MinLevel: lvl(2)}}, nil)
	tc.ClassifyRequest = bankRequestClassify
	v, _ := NewToolVerifier(tc)
	m := k.mandate("bench-d", "repeat", usd(50000, "Landlord"))
	body := `{"amount":30000,"currency":"USD","to":"Landlord"}`
	if d := v.VerifyRequest(k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "warm", body: body})); d.Decision != "accept" {
		b.Fatalf("%+v", d)
	}
	reqs := make([]Request, b.N)
	for i := range reqs {
		reqs[i] = k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "d" + strconv.Itoa(i), body: body, opDigest: true, mandateDigest: true, proofDigest: true})
	}
	b.ResetTimer()
	for i := range reqs {
		if d := v.VerifyRequest(reqs[i]); d.Decision != "accept" {
			b.Fatalf("%+v", d)
		}
	}
}

func BenchmarkVerifyEdgeL1(b *testing.B) {
	k := newKit()
	t := &testing.T{}
	v, _ := NewVerifier(k.config(nil, nil).Config)
	reqs := make([]Request, b.N)
	for i := range reqs {
		reqs[i] = k.request(t, "/balance", httpOpts{level: 1, intent: "balance", nonce: "e" + strconv.Itoa(i), method: "GET"})
	}
	b.ResetTimer()
	for i := range reqs {
		if r := v.Verify(reqs[i]); r.Decision != "pass" {
			b.Fatalf("%+v", r)
		}
	}
}

// Two copies of the HTTP guard sharing one Redis are one relying party: a nonce, a budget and a value sent by digest
// are the same on both, whichever copy answers.
func TestHTTPGuardCopiesShareOneRedis(t *testing.T) {
	k := newKit()
	mr := miniredis.RunT(t)
	mr.SetTime(timeAt(k.now))
	copies := make([]*ToolVerifier, 2)
	for i := range copies {
		s, err := NewRedisStore("redis://"+mr.Addr(), "atl-edge:"+k.origin)
		if err != nil {
			t.Fatal(err)
		}
		tc := k.config(map[string]Rule{"transfer": {MinLevel: lvl(2)}}, nil)
		tc.ClassifyRequest = bankRequestClassify
		tc.Nonces, tc.Mandates, tc.Held = s, s, s
		if copies[i], err = NewToolVerifier(tc); err != nil {
			t.Fatal(err)
		}
	}
	body := `{"amount":20000,"currency":"USD","to":"Landlord"}`
	m := k.mandate("redis-http", "budget", usd(50000))
	inline := k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: "r1", body: body})
	if d := copies[0].VerifyRequest(inline); d.Decision != "accept" {
		t.Fatalf("inline on copy 0: %+v", d)
	}
	if d := copies[1].VerifyRequest(inline); d.Reason != "replay" {
		t.Fatalf("the same request on copy 1: %+v", d)
	}
	// Copy 1 never saw the mandate or the proof inline; the operator bundle is held in Redis too.
	digest := func(nonce string) Request {
		return k.request(t, "/transfers", httpOpts{level: 2, intent: "transfer", mandate: m, nonce: nonce, body: body, opDigest: true, mandateDigest: true, proofDigest: true})
	}
	if d := copies[1].VerifyRequest(digest("r2")); d.Decision != "accept" {
		t.Fatalf("by digest on copy 1: %+v", d)
	}
	if d := copies[0].VerifyRequest(digest("r3")); d.Reason != "mandate-exhausted" {
		t.Fatalf("200 + 200 + 200 over a budget of 500, across copies: %+v", d)
	}
}
