package atl

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

type seen struct {
	header http.Header
	body   map[string]any
}

// A stand-in MCP server: it records what reaches it and answers every call, in JSON or as an event stream.
func fakeMCP(t *testing.T, got *[]seen) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		*got = append(*got, seen{r.Header.Clone(), m})
		answer, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m["id"], "result": map[string]any{"content": []any{map[string]any{"type": "text", "text": "done"}}}})
		if r.Header.Get("X-Test-Stream") == "1" {
			w.Header().Set("Content-Type", "text/event-stream")
			_, _ = io.WriteString(w, "event: message\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\",\"params\":{}}\n\nevent: message\ndata: "+string(answer)+"\n\n")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(answer)
	}))
}

func post(t *testing.T, url string, msg any, headers map[string]string) (*http.Response, map[string]any, string) {
	t.Helper()
	b, _ := json.Marshal(msg)
	req, _ := http.NewRequest(http.MethodPost, url+"/mcp", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(res.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return res, out, string(raw)
}

func TestMCPGuard(t *testing.T) {
	k := newKit()
	var got []seen
	up := fakeMCP(t, &got)
	defer up.Close()
	u, _ := url.Parse(up.URL)
	cfg := k.config(bankPolicy, bankClassify)
	cfg.ReceiptSeed = bytes.Repeat([]byte{9}, 32)
	v, err := NewToolVerifier(cfg)
	if err != nil {
		t.Fatal(err)
	}
	g := httptest.NewServer(NewMCPGuard(v, GuardConfig{Upstream: u}))
	defer g.Close()

	// Other messages pass through unchanged, without the guard's headers a caller tried to set.
	_, out, _ := post(t, g.URL, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, map[string]string{GuardLevel: "4"})
	if len(got) != 1 || got[0].body["method"] != "tools/list" || got[0].header.Get(GuardLevel) != "" || out["result"] == nil {
		t.Fatalf("tools/list: %d calls, %v, header %q", len(got), out, got[0].header.Get(GuardLevel))
	}

	// An anonymous transfer is refused with the level required, and never reaches the server.
	before := len(got)
	_, out, _ = post(t, g.URL, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "transfer", "arguments": xaf(1000)}}, nil)
	e, _ := out["error"].(map[string]any)
	if e == nil || e["code"].(float64) != -32001 || e["data"].(map[string]any)["requiredLevel"].(float64) != 2 || len(got) != before {
		t.Fatalf("anonymous transfer: %v, server reached %v", out, len(got) != before)
	}

	// A mandated transfer reaches the server without its ATL members, and comes back with a signed receipt.
	call := k.call(t, "3", "transfer", xaf(150000), 2, "transfer", k.mandate("g-budget", "budget", transferScope(250000)), "g3", false)
	res, out, _ := post(t, g.URL, call, nil)
	if len(got) != before+1 {
		t.Fatalf("accepted call did not reach the server: %v", out)
	}
	fwd := got[len(got)-1]
	if p := fwd.body["params"].(map[string]any); p["_meta"] != nil || p["name"] != "transfer" {
		t.Errorf("forwarded params still carry _meta: %v", p)
	}
	if fwd.header.Get(GuardLevel) != "2" || fwd.header.Get(GuardAgent) != k.agent.did || fwd.header.Get(GuardIntent) != "transfer" {
		t.Errorf("guard headers: %v", fwd.header)
	}
	result, _ := out["result"].(map[string]any)
	meta, _ := result["_meta"].(map[string]any)
	rc, _ := meta["agentTrustReceipt"].(string)
	if claims, typ, err := VerifyToken(rc); err != nil || typ != "atl-receipt" || claims["decision"] != "accept" {
		t.Errorf("receipt in the answer: %v %s %v (%v)", err, typ, claims, out)
	}
	if !strings.Contains(res.Header.Get("Agent-Trust-Receipt"), rc) || rc == "" {
		t.Errorf("Agent-Trust-Receipt header: %q", res.Header.Get("Agent-Trust-Receipt"))
	}

	// The same call again is a replay: refused, and the server is not called.
	before = len(got)
	if _, out, _ = post(t, g.URL, call, nil); out["error"] == nil || len(got) != before {
		t.Errorf("replay: %v, server reached %v", out, len(got) != before)
	}

	// An event-stream answer: the receipt goes into the event that answers the call, and the stream is otherwise intact.
	call = k.call(t, "4", "transfer", xaf(50000), 2, "transfer", k.mandate("g-stream", "single", transferScope(250000)), "g4", false)
	_, _, raw := post(t, g.URL, call, map[string]string{"X-Test-Stream": "1"})
	if !strings.Contains(raw, "notifications/progress") || !strings.Contains(raw, `"agentTrustReceipt":"`) {
		t.Errorf("event stream: %s", raw)
	}

	// A batch with a tool call is not split: refused as a whole.
	if _, out, _ = post(t, g.URL, []any{call}, nil); out["error"] == nil {
		t.Errorf("batch: %v", out)
	}

	// The guard describes itself.
	r, _ := http.Get(g.URL + "/.well-known/atl-mcp-guard")
	b, _ := io.ReadAll(r.Body)
	if !strings.Contains(string(b), `"steps":"1-10"`) || !strings.Contains(string(b), v.ReceiptDID()) {
		t.Errorf("well-known: %s", b)
	}
}

func TestClassifyByRules(t *testing.T) {
	c := ClassifyByRules([]ToolRule{{Name: "pay", Intent: "transfer", Amount: "order.total", Currency: "=USD"}, {Name: "book", Intent: "book", Amount: "amount", Currency: "currency"}})
	if a := c("pay", map[string]any{"order": map[string]any{"total": json.Number("1500")}}); a.Intent != "transfer" || a.Amount == nil || *a.Amount != 1500 || a.Currency != "USD" {
		t.Errorf("pay: %+v", a)
	}
	if a := c("book", map[string]any{"amount": json.Number("-1"), "currency": "EUR"}); a.Amount != nil || a.Currency != "EUR" {
		t.Errorf("negative amount: %+v", a)
	}
	if a := c("unknown", nil); a.Intent != "" {
		t.Errorf("unlisted tool: %+v", a)
	}
}
