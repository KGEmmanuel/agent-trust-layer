package atl

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"
)

// Every receipt the guard signs for a forwarded call reaches the ledger, with the tenant's key; a refused call sends none.
func TestGuardSendsReceiptsToTheLedger(t *testing.T) {
	var mu sync.Mutex
	var got []string
	var auth string
	ledger := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		var in struct{ Receipt string }
		_ = json.Unmarshal(b, &in)
		mu.Lock()
		got, auth = append(got, in.Receipt), r.Header.Get("Authorization")
		mu.Unlock()
		w.WriteHeader(http.StatusCreated)
	}))
	defer ledger.Close()
	var calls []seen
	up := fakeMCP(t, &calls)
	defer up.Close()
	u, _ := url.Parse(up.URL)

	k := newKit()
	cfg := k.config(bankPolicy, bankClassify)
	cfg.ReceiptSeed = make([]byte, 32)
	v, _ := NewToolVerifier(cfg)
	sink := NewLedgerSink(ledger.URL, "atlk_test", nil)
	g := httptest.NewServer(NewMCPGuard(v, GuardConfig{Upstream: u, OnReceipt: sink.Submit}))
	defer g.Close()

	m := k.mandate("ledger-m", "budget", transferScope(100000))
	_, out, _ := post(t, g.URL, k.call(t, "1", "transfer", xaf(10000), 2, "transfer", m, "ledger-1", false), nil)
	receipt := out["result"].(map[string]any)["_meta"].(map[string]any)["agentTrustReceipt"].(string)
	post(t, g.URL, k.call(t, "2", "transfer", xaf(900000), 2, "transfer", m, "ledger-2", false), nil) // refused: over the limit

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) && sink.Sent.Load() < 1 {
		time.Sleep(20 * time.Millisecond)
	}
	time.Sleep(100 * time.Millisecond) // a second, wrong submission would have arrived by now
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 1 || got[0] != receipt || auth != "Bearer atlk_test" {
		t.Fatalf("ledger received %d receipt(s), auth %q; want exactly the accepted call's receipt", len(got), auth)
	}
}
