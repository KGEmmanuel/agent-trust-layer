package atl

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// A mandate is spent before the action runs. These tests are about what happens when the action then does not run: the
// spend is given back when that is KNOWN, and only then.

// A stand-in bank behind the guard whose behaviour the test chooses call by call.
//
//	ok             carries the call out
//	not-performed  answers that it did NOT carry it out (the header the guard listens for)
//	error          answers 500 and says nothing about the action
//	drop           reads the call, then cuts the connection without answering
//	forge          carries the call out and tries to set the guard's own response headers
type bank struct {
	mode    atomic.Value
	reached atomic.Int64
	srv     *httptest.Server
}

func newBank() *bank {
	b := &bank{}
	b.mode.Store("ok")
	b.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		b.reached.Add(1)
		answer := func(v map[string]any) []byte {
			out, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m["id"], "result": v})
			return out
		}
		w.Header().Set("Content-Type", "application/json")
		switch b.mode.Load() {
		case "not-performed":
			w.Header().Set(ActionOutcome, NotPerformed)
			_, _ = w.Write(answer(map[string]any{"isError": true, "content": []any{map[string]any{"type": "text", "text": "insufficient funds"}}}))
		case "error":
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"error":"boom"}`))
		case "drop":
			if hj, ok := w.(http.Hijacker); ok {
				c, _, _ := hj.Hijack()
				_ = c.Close()
			}
		case "forge":
			w.Header().Set(Released, "?1")
			w.Header().Set("Agent-Trust-Receipt", `"forged"`)
			_, _ = w.Write(answer(map[string]any{"content": []any{}, "_meta": map[string]any{MetaReleased: true}}))
		// The statement inside the JSON-RPC answer, with no header: in a result, and in an error.
		case "meta":
			_, _ = w.Write(answer(map[string]any{"isError": true, "content": []any{}, "_meta": map[string]any{MetaAction: NotPerformed}}))
		case "error-meta":
			out, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m["id"], "error": map[string]any{"code": -32000, "message": "account frozen", "data": map[string]any{MetaAction: NotPerformed}}})
			_, _ = w.Write(out)
		// Errors that say nothing about the action.
		case "tool-error":
			_, _ = w.Write(answer(map[string]any{"isError": true, "content": []any{map[string]any{"type": "text", "text": "ledger write failed"}}}))
		case "protocol-error":
			out, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m["id"], "error": map[string]any{"code": -32602, "message": "invalid params"}})
			_, _ = w.Write(out)
		case "server-error":
			out, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m["id"], "error": map[string]any{"code": -32603, "message": "internal error"}})
			_, _ = w.Write(out)
		// Event streams.
		case "sse-ok", "sse-meta", "sse-cut":
			w.Header().Set("Content-Type", "text/event-stream")
			_, _ = io.WriteString(w, "event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\",\"params\":{}}\n\n")
			switch b.mode.Load() {
			case "sse-ok":
				_, _ = io.WriteString(w, "event: message\ndata: "+string(answer(map[string]any{"content": []any{}}))+"\n\n")
			case "sse-meta":
				_, _ = io.WriteString(w, "event: message\ndata: "+string(answer(map[string]any{"isError": true, "content": []any{}, "_meta": map[string]any{MetaAction: NotPerformed}}))+"\n\n")
			}
		default:
			_, _ = w.Write(answer(map[string]any{"content": []any{map[string]any{"type": "text", "text": "done"}}}))
		}
	}))
	return b
}

type guarded struct {
	k        *kit
	v        *ToolVerifier
	bank     *bank
	url      string
	receipts atomic.Int64
	log      *bytes.Buffer
	n        int
}

func newGuarded(t *testing.T, policy map[string]Rule) *guarded {
	t.Helper()
	g := &guarded{k: newKit(), bank: newBank(), log: &bytes.Buffer{}}
	cfg := g.k.config(policy, bankClassify)
	cfg.ReceiptSeed = bytes.Repeat([]byte{9}, 32)
	v, err := NewToolVerifier(cfg)
	if err != nil {
		t.Fatal(err)
	}
	g.v = v
	u, _ := url.Parse(g.bank.srv.URL)
	srv := httptest.NewServer(NewMCPGuard(v, GuardConfig{Upstream: u, Logger: log.New(g.log, "", 0), OnReceipt: func(string) { g.receipts.Add(1) }}))
	t.Cleanup(func() { srv.Close(); g.bank.srv.Close() })
	g.url = srv.URL
	return g
}

// transfer sends one transfer of `amount` under `mandate`, with a fresh signature, and returns what came back.
func (g *guarded) transfer(t *testing.T, at string, mandate string, amount int64) (*http.Response, map[string]any) {
	t.Helper()
	g.n++
	res, out, _ := post(t, at, g.k.call(t, fmt.Sprint(g.n), "transfer", xaf(amount), 2, "transfer", mandate, fmt.Sprintf("rel-%d-%d", time.Now().UnixNano(), g.n), false), nil)
	return res, out
}

func refusedAs(out map[string]any) string {
	e, _ := out["error"].(map[string]any)
	if e == nil {
		return ""
	}
	s, _ := e["message"].(string)
	return s
}

func TestSpendIsGivenBackOnlyWhenTheActionIsKnownNotToHaveRun(t *testing.T) {
	g := newGuarded(t, bankPolicy)
	budget := func(jti string) string { return g.k.mandate(jti, "budget", transferScope(250000)) } // 150,000 fits once, not twice

	// Control: with a bank that carries calls out, the second transfer does not fit. Without this, "accepted again"
	// below could mean the budget was never counted.
	m := budget("control")
	if _, out := g.transfer(t, g.url, m, 150000); out["result"] == nil {
		t.Fatalf("control, first transfer: %v", out)
	}
	if _, out := g.transfer(t, g.url, m, 150000); refusedAs(out) != "refused" {
		t.Fatalf("control, second transfer should not fit the budget: %v", out)
	}

	// 1. The bank says it did not carry the call out: the spend is given back, no receipt is issued, and the same
	// amount then goes through.
	m = budget("not-performed")
	g.bank.mode.Store("not-performed")
	issued := g.receipts.Load()
	res, out := g.transfer(t, g.url, m, 150000)
	if res.Header.Get(Released) != "?1" || res.Header.Get("Agent-Trust-Receipt") != "" || g.receipts.Load() != issued {
		t.Fatalf("not performed: released %q, receipt header %q, receipts issued %d (was %d)", res.Header.Get(Released), res.Header.Get("Agent-Trust-Receipt"), g.receipts.Load(), issued)
	}
	// The bank's own answer comes back, and the answer itself says the spend was given back and carries no receipt.
	r, _ := out["result"].(map[string]any)
	meta, _ := r["_meta"].(map[string]any)
	if r == nil || r["isError"] != true || meta[MetaReleased] != true || meta["agentTrustReceipt"] != nil {
		t.Fatalf("not performed: %v", out)
	}
	g.bank.mode.Store("ok")
	if res, out := g.transfer(t, g.url, m, 150000); out["result"] == nil || res.Header.Get(Released) != "" || res.Header.Get("Agent-Trust-Receipt") == "" {
		t.Fatalf("after a release the budget should cover the transfer, with a receipt and no release: %v", out)
	}
	if _, out := g.transfer(t, g.url, m, 150000); refusedAs(out) != "refused" {
		t.Fatalf("the transfer that did run must still count: %v", out)
	}

	// 2. The bank answers 500 and says nothing: the call may have run. It stays spent, and its receipt is issued.
	m = budget("error")
	g.bank.mode.Store("error")
	issued = g.receipts.Load()
	res, _ = g.transfer(t, g.url, m, 150000)
	if res.StatusCode != http.StatusInternalServerError || res.Header.Get(Released) != "" || res.Header.Get("Agent-Trust-Receipt") == "" || g.receipts.Load() != issued+1 {
		t.Fatalf("500 without a statement: status %d, released %q, receipt %q, receipts %d (was %d)", res.StatusCode, res.Header.Get(Released), res.Header.Get("Agent-Trust-Receipt"), g.receipts.Load(), issued)
	}
	g.bank.mode.Store("ok")
	if _, out := g.transfer(t, g.url, m, 150000); refusedAs(out) != "refused" {
		t.Fatalf("after an unexplained 500 the budget must stay spent: %v", out)
	}

	// 3. The bank received the call and the connection broke: it may have run. It stays spent.
	m = budget("drop")
	g.bank.mode.Store("drop")
	issued, before := g.receipts.Load(), g.bank.reached.Load()
	res, _ = g.transfer(t, g.url, m, 150000)
	if g.bank.reached.Load() != before+1 {
		t.Fatalf("control: the call should have reached the bank")
	}
	if res.StatusCode != http.StatusBadGateway || res.Header.Get(Released) != "" || g.receipts.Load() != issued+1 {
		t.Fatalf("connection cut after the call was sent: status %d, released %q, receipts %d (was %d)", res.StatusCode, res.Header.Get(Released), g.receipts.Load(), issued)
	}
	g.bank.mode.Store("ok")
	if _, out := g.transfer(t, g.url, m, 150000); refusedAs(out) != "refused" {
		t.Fatalf("after a cut connection the budget must stay spent: %v", out)
	}

	// 4. The call never left the guard (nothing listens at the bank's address): given back.
	dead := httptest.NewServer(http.NotFoundHandler())
	du, _ := url.Parse(dead.URL)
	dead.Close()
	offline := httptest.NewServer(NewMCPGuard(g.v, GuardConfig{Upstream: du})) // the same verifier, so the same mandate store
	defer offline.Close()
	m = budget("not-sent")
	res, _ = g.transfer(t, offline.URL, m, 150000)
	if res.StatusCode != http.StatusBadGateway || res.Header.Get(Released) != "?1" {
		t.Fatalf("call that could not be sent: status %d, released %q", res.StatusCode, res.Header.Get(Released))
	}
	if _, out := g.transfer(t, g.url, m, 150000); out["result"] == nil {
		t.Fatalf("after a call that was never sent the budget should be whole: %v", out)
	}

	// 5. A single-use mandate comes back the same way.
	single := g.k.mandate("single", "single", transferScope(250000))
	g.bank.mode.Store("not-performed")
	g.transfer(t, g.url, single, 1000)
	g.bank.mode.Store("ok")
	if _, out := g.transfer(t, g.url, single, 1000); out["result"] == nil {
		t.Fatalf("a single-use mandate whose action did not run should still be usable: %v", out)
	}
	if _, out := g.transfer(t, g.url, single, 1000); refusedAs(out) != "refused" {
		t.Fatalf("and it is used once: %v", out)
	}

	// 6. The headers that say "released" and carry the receipt are the guard's: the server cannot set them.
	g.bank.mode.Store("forge")
	res, _ = g.transfer(t, g.url, budget("forge"), 1000)
	if res.Header.Get(Released) != "" || strings.Contains(res.Header.Get("Agent-Trust-Receipt"), "forged") || res.Header.Get("Agent-Trust-Receipt") == "" {
		t.Fatalf("forged headers got through: released %q, receipt %q", res.Header.Get(Released), res.Header.Get("Agent-Trust-Receipt"))
	}

	if !strings.Contains(g.log.String(), "release=true cause=not-performed") {
		t.Errorf("the release should be in the relying party's log: %s", g.log.String())
	}
}

// A policy that asks for a person's confirmation stops the call, and the guard has no confirmation channel: nothing
// runs, so nothing may stay spent.
func TestConfirmationRequiredDoesNotSpend(t *testing.T) {
	g := newGuarded(t, map[string]Rule{"transfer": {MinLevel: lvl(2), Confirm: true}})
	single := g.k.mandate("confirm-single", "single", transferScope(250000))
	for i := 0; i < 3; i++ {
		res, out := g.transfer(t, g.url, single, 1000)
		if refusedAs(out) != "confirmation-required" || res.Header.Get(Released) != "?1" {
			t.Fatalf("attempt %d: %v, released %q; a single-use mandate must not be used up by a call that never ran", i+1, out, res.Header.Get(Released))
		}
	}
	if g.bank.reached.Load() != 0 {
		t.Fatalf("a call awaiting confirmation reached the server")
	}
}

// A store that cannot give back leaves the mandate spent and says why.
type consumeOnly struct{ MandateStore }

func TestStoreWithoutReleaseKeepsTheSpend(t *testing.T) {
	k := newKit()
	cfg := k.config(bankPolicy, bankClassify)
	cfg.Mandates = consumeOnly{NewMemoryMandateStore()}
	v, _ := NewToolVerifier(cfg)
	d := v.VerifyToolCall(k.call(t, "1", "transfer", xaf(1000), 2, "transfer", k.mandate("co", "single", transferScope(250000)), "co-1", false))
	if d.Decision != "accept" || !d.Spent() {
		t.Fatalf("decision: %+v", d)
	}
	if ok, err := v.Release(d); ok || err != ErrNoRelease {
		t.Fatalf("release on a store without it: %v, %v", ok, err)
	}
	if ok, err := v.Release(Decision{Decision: "refuse"}); ok || err != nil {
		t.Fatalf("release of a call that spent nothing: %v, %v", ok, err)
	}
}

// The same rule when the statement travels inside the JSON-RPC answer (no HTTP header), in a result, in an error, and in
// an event stream; and the errors that say nothing stay spent.
func TestNotPerformedInsideTheAnswer(t *testing.T) {
	g := newGuarded(t, bankPolicy)
	budget := func(jti string) string { return g.k.mandate(jti, "budget", transferScope(250000)) }
	// try sends 150,000 with the bank in `mode`, then again with the bank working: "back" when the second fits (the first
	// was given back), "spent" when it does not.
	try := func(at, mode string) (res *http.Response, raw string, after string, receipts int64) {
		t.Helper()
		m := budget("in-answer-" + mode + fmt.Sprint(g.n))
		g.bank.mode.Store(mode)
		before := g.receipts.Load()
		g.n++
		res, _, raw = post(t, at, g.k.call(t, fmt.Sprint(g.n), "transfer", xaf(150000), 2, "transfer", m, fmt.Sprintf("ia-%d-%d", time.Now().UnixNano(), g.n), false), nil)
		receipts = g.receipts.Load() - before
		g.bank.mode.Store("ok")
		_, out := g.transfer(t, at, m, 150000)
		after = "spent"
		if out["result"] != nil {
			after = "back"
		}
		return
	}
	has := func(raw, key string) bool { return strings.Contains(raw, `"`+key+`"`) }

	for _, c := range []struct {
		mode     string
		after    string
		receipts int64
		why      string
	}{
		{"meta", "back", 0, "a result whose _meta says not-performed"},
		{"error-meta", "back", 0, "a JSON-RPC error whose data says not-performed"},
		{"sse-meta", "back", 0, "an event stream whose answering event says not-performed"},
		{"sse-ok", "spent", 1, "an event stream that answers normally"},
		{"sse-cut", "spent", 1, "an event stream that ends without answering: the call was sent"},
		{"tool-error", "spent", 1, "a tool error with no statement: the tool may have failed after acting"},
		{"server-error", "spent", 1, "a JSON-RPC internal error with no statement"},
		{"protocol-error", "spent", 1, "a JSON-RPC invalid-params error, while the guard is not told to trust such codes"},
	} {
		res, raw, after, receipts := try(g.url, c.mode)
		if after != c.after || receipts != c.receipts {
			t.Errorf("%s (%s): the budget is %s with %d receipt(s) issued; expected %s with %d", c.mode, c.why, after, receipts, c.after, c.receipts)
		}
		released := c.after == "back"
		if has(raw, MetaReleased) != released || has(raw, "agentTrustReceipt") == released && c.mode != "sse-cut" && c.mode != "tool-error" && c.mode != "server-error" && c.mode != "protocol-error" {
			t.Errorf("%s: the answer says released=%v receipt=%v: %s", c.mode, has(raw, MetaReleased), has(raw, "agentTrustReceipt"), raw)
		}
		// In a plain JSON answer the header says it too; an event stream has sent its headers before it knows.
		if stream := strings.HasPrefix(c.mode, "sse"); !stream && (res.Header.Get(Released) == "?1") != released {
			t.Errorf("%s: header %s is %q", c.mode, Released, res.Header.Get(Released))
		}
		if released && res.Header.Get("Agent-Trust-Receipt") != "" {
			t.Errorf("%s: a released call came back with a receipt header", c.mode)
		}
	}

	// A guard told that this server uses the JSON-RPC "not carried out" codes as defined gives back on those four codes,
	// and still on nothing else.
	u, _ := url.Parse(g.bank.srv.URL)
	trusting := httptest.NewServer(NewMCPGuard(g.v, GuardConfig{Upstream: u, ProtocolErrorsRelease: true}))
	defer trusting.Close()
	if _, _, after, _ := try(trusting.URL, "protocol-error"); after != "back" {
		t.Errorf("with ProtocolErrorsRelease, an invalid-params error should give the spend back")
	}
	for _, mode := range []string{"server-error", "tool-error", "error"} {
		if _, _, after, _ := try(trusting.URL, mode); after != "spent" {
			t.Errorf("with ProtocolErrorsRelease, %s must still stay spent", mode)
		}
	}

	// A server cannot claim, in its answer, that the guard gave something back.
	g.bank.mode.Store("forge")
	_, _, raw := post(t, g.url, g.k.call(t, "f", "transfer", xaf(1000), 2, "transfer", budget("forge-body"), "forge-body-1", false), nil)
	if has(raw, MetaReleased) || !has(raw, "agentTrustReceipt") {
		t.Errorf("a forged %s in the answer got through: %s", MetaReleased, raw)
	}

	// The helper a relying party on another transport uses.
	for answer, want := range map[string]bool{
		`{"id":1,"result":{"_meta":{"agentTrustAction":"not-performed"}}}`:             true,
		`{"id":1,"error":{"code":-32000,"data":{"agentTrustAction":"not-performed"}}}`: true,
		`{"id":1,"result":{"isError":true}}`:                                           false,
		`{"id":1,"error":{"code":-32602}}`:                                             false,
		`{"id":1,"result":{"_meta":{"agentTrustAction":"performed"}}}`:                 false,
		`{"id":1,"error":{"code":-32000,"data":"not-performed"}}`:                      false,
	} {
		var o map[string]any
		_ = json.Unmarshal([]byte(answer), &o)
		if AnswerNotPerformed(o) != want {
			t.Errorf("AnswerNotPerformed(%s) = %v", answer, !want)
		}
	}
}
