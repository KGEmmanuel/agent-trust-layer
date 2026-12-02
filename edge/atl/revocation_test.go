package atl

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

// listToken signs a revocation list as the ATL Gateway publishes it.
func listToken(by ident, iat, exp int64, revoked ...string) string {
	r := make([]any, len(revoked))
	for i, d := range revoked {
		r[i] = d
	}
	return signJWT("atl-revocation-list", map[string]any{"sub": "https://bank.example", "iat": iat, "exp": exp, "revoked": r}, by)
}

func TestRevocationFeed(t *testing.T) {
	k := newKit()
	publisher, rogue := newIdent("gateway-tenant"), newIdent("rogue")
	var served atomic.Value
	served.Store(`{"token":"` + listToken(publisher, k.now, k.now+900, k.agent.did) + `"}`)
	var down atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write([]byte(served.Load().(string)))
	}))
	defer srv.Close()

	f, err := NewRevocationFeed(srv.URL, publisher.did)
	if err != nil {
		t.Fatal(err)
	}
	if f.Fresh(k.now) {
		t.Fatal("a feed never fetched is not fresh")
	}
	if err := f.Refresh(k.now); err != nil || !f.Fresh(k.now) || !f.Revoked(k.agent.did) || f.Revoked(k.operator.did) {
		t.Fatalf("first fetch: %v fresh=%v", err, f.Fresh(k.now))
	}

	// The verifier: a revoked agent is refused; with a stale list, L2 is refused and L1 is still accepted (5.2).
	cfg := k.config(bankPolicy, bankClassify)
	cfg.Revoked, cfg.RevocationFresh = f.Revoked, f.Fresh
	v, _ := NewToolVerifier(cfg)
	if d := v.VerifyToolCall(k.call(t, "1", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "rv-1", false)); d.Reason != "revoked" {
		t.Fatalf("revoked agent: %+v", d)
	}
	served.Store(`{"token":"` + listToken(publisher, k.now, k.now+900) + `"}`)
	if err := f.Refresh(k.now); err != nil || f.Revoked(k.agent.did) {
		t.Fatalf("revocation lifted: %v", err)
	}
	m := k.mandate("rv-m", "budget", transferScope(100000))
	if d := v.VerifyToolCall(k.call(t, "2", "transfer", xaf(10000), 2, "transfer", m, "rv-2", false)); d.Decision != "accept" {
		t.Fatalf("fresh list, L2: %+v", d)
	}
	down.Store(true)
	later := k.now + 901
	if err := f.Refresh(later); err == nil {
		t.Fatal("a failed fetch is reported")
	}
	k.now = later
	if d := v.VerifyToolCall(k.call(t, "3", "transfer", xaf(10000), 2, "transfer", m, "rv-3", false)); d.Decision != "refuse" || d.Reason != "revocation-stale" {
		t.Fatalf("stale list, L2: %+v", d)
	}
	if d := v.VerifyToolCall(k.call(t, "4", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "rv-4", false)); d.Decision != "accept" {
		t.Fatalf("stale list, L1 may still be accepted: %+v", d)
	}
	down.Store(false)

	// What a feed must refuse, each time keeping the copy it holds.
	bad := map[string]string{
		"another issuer":          listToken(rogue, k.now, k.now+900),
		"a lifetime under 300 s":  listToken(publisher, k.now, k.now+60),
		"a lifetime over a day":   listToken(publisher, k.now, k.now+90000),
		"already expired":         listToken(publisher, k.now-1000, k.now-100),
		"issued in the future":    listToken(publisher, k.now+3600, k.now+4500),
		"another token type":      signJWT("atl-receipt", map[string]any{"iat": k.now, "exp": k.now + 900, "revoked": []any{}}, publisher),
		"older than the one held": listToken(publisher, k.now-200, k.now+700),
	}
	served.Store(`{"token":"` + listToken(publisher, k.now, k.now+900, k.operator.did) + `"}`)
	if err := f.Refresh(k.now); err != nil || !f.Revoked(k.operator.did) {
		t.Fatalf("a newer list: %v", err)
	}
	for name, tok := range bad {
		served.Store(`{"token":"` + tok + `"}`)
		if err := f.Refresh(k.now); err == nil {
			t.Errorf("%s: accepted", name)
		}
		if !f.Revoked(k.operator.did) || !f.Fresh(k.now) {
			t.Errorf("%s: the copy held was lost", name)
		}
	}
	if _, err := NewRevocationFeed(srv.URL, "did:web:example.com"); err == nil {
		t.Error("an issuer that is not self-certifying was accepted")
	}
}
