package atl

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptrace"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
)

// The MCP guard: a reverse proxy in front of an unmodified MCP server (Streamable HTTP transport). Every "tools/call"
// is verified in full before it reaches the server; a refused call never does. An accepted call is forwarded without its
// ATL members, with what was established in Atl-Guard-* headers the guard sets itself, and the server's answer comes back
// with the signed receipt in result._meta.agentTrustReceipt. Every other message passes through unchanged.

// Header names the guard sets on the calls it forwards. A caller's own copies are removed.
const (
	GuardLevel    = "Atl-Guard-Level"
	GuardAgent    = "Atl-Guard-Agent"
	GuardOperator = "Atl-Guard-Operator"
	GuardIntent   = "Atl-Guard-Intent"
)

// GuardConfig of the MCP guard.
type GuardConfig struct {
	Upstream *url.URL    // the MCP server behind the guard
	MaxBody  int64       // octets of request body read (default 1 MiB)
	Logger   *log.Logger // decisions, with their reasons, for the relying party's own logs (default: none)
	// OnReceipt receives every receipt the guard signs for a call it forwards, for example to append its fingerprint to
	// a public ledger. It must not block: the call waits for it.
	OnReceipt func(receipt string)
}

type guard struct {
	v     *ToolVerifier
	gc    GuardConfig
	proxy *httputil.ReverseProxy
	// instance names this process, drawn at start: when several copies run, it tells which one answered. It
	// identifies nothing else.
	instance string
}

// GuardInstance is the response header that names the copy of the guard that answered.
const GuardInstance = "Atl-Guard-Instance"

// NewMCPGuard returns the guard's handler.
func NewMCPGuard(v *ToolVerifier, gc GuardConfig) http.Handler {
	if gc.MaxBody <= 0 {
		gc.MaxBody = 1 << 20
	}
	rp := httputil.NewSingleHostReverseProxy(gc.Upstream)
	direct := rp.Director
	rp.Director = func(r *http.Request) { direct(r); r.Host = gc.Upstream.Host }
	rp.FlushInterval = -1 // stream server-sent events as they come
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return &guard{v: v, gc: gc, proxy: rp, instance: hex.EncodeToString(b)}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func rpcError(id any, code int, msg string) map[string]any {
	return map[string]any{"jsonrpc": "2.0", "id": id, "error": map[string]any{"code": code, "message": msg}}
}

func (g *guard) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set(GuardInstance, g.instance)
	for _, k := range []string{GuardLevel, GuardAgent, GuardOperator, GuardIntent} {
		r.Header.Del(k)
	}
	if r.Method == http.MethodGet && r.URL.Path == "/.well-known/atl-mcp-guard" {
		writeJSON(w, http.StatusOK, map[string]any{"software": "atl-mcp-guard", "atlVersion": Version, "origin": g.v.cfg.Origin, "steps": "1-10", "maxLevel": maxLevel, "receiptIssuer": g.v.ReceiptDID()})
		return
	}
	if r.Method != http.MethodPost {
		g.proxy.ServeHTTP(w, r) // the server's own event stream (GET) and session end (DELETE)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, g.gc.MaxBody+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, rpcError(nil, -32700, "parse error"))
		return
	}
	if int64(len(body)) > g.gc.MaxBody {
		writeJSON(w, http.StatusRequestEntityTooLarge, rpcError(nil, -32600, "request too large"))
		return
	}
	msg, err := DecodeJSON(body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, rpcError(nil, -32700, "parse error"))
		return
	}
	if batch, ok := msg.([]any); ok {
		for _, m := range batch {
			if o, _ := m.(map[string]any); o != nil && o["method"] == mcpMethod {
				// Each tool call needs its own decision and receipt: a batch is not split here.
				writeJSON(w, http.StatusOK, rpcError(nil, -32600, "tools/call is not accepted in a batch"))
				return
			}
		}
	}
	obj, _ := msg.(map[string]any)
	if obj == nil || obj["method"] != mcpMethod {
		g.forward(w, r, body, nil, nil)
		return
	}
	id := obj["id"]
	d := g.v.VerifyToolCall(obj)
	if g.gc.Logger != nil {
		g.gc.Logger.Printf("tools/call decision=%s level=%d reason=%s intent=%s agent=%s operator=%s", d.Decision, d.Level, d.Reason, d.Intent, d.Agent, d.Operator)
	}
	if d.Decision == "refuse" || d.Decision == "confirm" {
		// Refused calls never reach the server. A confirmation needs a channel the agent does not control; the guard
		// has none yet, so it answers "confirmation-required" and the server is not called. The verifier spent the
		// mandate before it asked for the confirmation, and nothing will run: that spend is given back.
		if d.Decision == "confirm" {
			g.release(w, d, "confirmation-required")
		}
		writeJSON(w, http.StatusOK, MCPRefusal(id, d))
		return
	}
	// Forward the call without its ATL members: the server need not know the binding.
	params := obj["params"].(map[string]any)
	if meta, ok := params["_meta"].(map[string]any); ok {
		delete(meta, "agentTrust")
		if len(meta) == 0 {
			delete(params, "_meta")
		}
	}
	clean, err := json.Marshal(obj)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, rpcError(id, -32603, "internal error"))
		return
	}
	r.Header.Set(GuardLevel, strconv.Itoa(d.Level))
	r.Header.Set(GuardIntent, d.Intent)
	if d.Identified {
		r.Header.Set(GuardAgent, d.Agent)
		r.Header.Set(GuardOperator, d.Operator)
	}
	g.forward(w, r, clean, id, &d)
}

// NotPerformed is what the server behind the guard answers, in the response header ActionOutcome, when it did NOT carry
// out the call it was sent. It is the server's own statement, made on purpose: an error status alone says nothing about
// whether the action ran.
const (
	ActionOutcome = "Atl-Action"
	NotPerformed  = "not-performed"
	// Released is the response header the guard sets, to "?1", when it gave the mandate's spend back: the agent then
	// knows the call cost its mandate nothing, and that no receipt was issued for it.
	Released = "Agent-Trust-Released"
)

// release gives back what the call spent and says so, in the response header and in the relying party's log. A store
// that cannot answer leaves the mandate spent: that is logged, and the call is answered as it would have been.
func (g *guard) release(w http.ResponseWriter, d Decision, why string) {
	if !d.Spent() {
		return
	}
	ok, err := g.v.Release(d)
	if ok {
		w.Header().Set(Released, "?1")
	}
	if g.gc.Logger != nil {
		g.gc.Logger.Printf("tools/call release=%t cause=%s intent=%s agent=%s error=%v", ok, why, d.Intent, d.Agent, err)
	}
}

// forward sends body to the server and relays its answer. For an accepted tool call (d is not nil) it also settles what
// accepting it cost: the receipt goes out with the answer and to OnReceipt, unless the action is KNOWN not to have taken
// place, in which case the mandate's spend is given back and no receipt is issued. Known means one of two things: the
// call never left the guard (no request was written to the server), or the server said so itself (ActionOutcome). A call
// that was sent and whose outcome is unknown stays spent, with its receipt.
func (g *guard) forward(w http.ResponseWriter, r *http.Request, body []byte, id any, d *Decision) {
	if d == nil || (d.Receipt == "" && !d.Spent()) {
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		r.Header.Set("Content-Length", strconv.Itoa(len(body)))
		g.proxy.ServeHTTP(w, r)
		return
	}
	receipt := d.Receipt
	issue := func() {
		if receipt != "" && g.gc.OnReceipt != nil {
			g.gc.OnReceipt(receipt)
		}
	}
	u := *g.gc.Upstream
	u.Path = singleJoin(g.gc.Upstream.Path, r.URL.Path)
	u.RawQuery = r.URL.RawQuery
	var sent atomic.Bool // true once the request's headers were written to a connection: from then on the server may have acted
	ctx := httptrace.WithClientTrace(r.Context(), &httptrace.ClientTrace{WroteHeaders: func() { sent.Store(true) }})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), bytes.NewReader(body))
	if err != nil {
		g.release(w, *d, "not-sent")
		writeJSON(w, http.StatusBadGateway, rpcError(id, -32603, "upstream unavailable"))
		return
	}
	for k, vs := range r.Header {
		switch strings.ToLower(k) {
		case "host", "content-length", "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-connection":
			continue
		}
		req.Header[k] = vs
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		if sent.Load() {
			issue() // it reached the server and nothing says it did not run: spent, and on the record
		} else {
			g.release(w, *d, "not-sent")
		}
		writeJSON(w, http.StatusBadGateway, rpcError(id, -32603, "upstream unavailable"))
		return
	}
	defer resp.Body.Close()
	for k, vs := range resp.Header {
		if strings.EqualFold(k, "Content-Length") || strings.EqualFold(k, Released) || strings.EqualFold(k, "Agent-Trust-Receipt") {
			continue // the last two are the guard's to set, never the server's
		}
		w.Header()[k] = vs
	}
	if resp.Header.Get(ActionOutcome) == NotPerformed {
		g.release(w, *d, NotPerformed)
		receipt = "" // nothing took place: no receipt for it, on the answer or in the ledger
	} else {
		issue()
	}
	if receipt != "" {
		w.Header().Set("Agent-Trust-Receipt", `"`+receipt+`"`)
	}
	ct := resp.Header.Get("Content-Type")
	switch {
	case receipt == "":
		raw, _ := io.ReadAll(resp.Body)
		w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
		w.WriteHeader(resp.StatusCode)
		_, _ = w.Write(raw)
	case strings.HasPrefix(ct, "text/event-stream"):
		w.WriteHeader(resp.StatusCode)
		streamWithReceipt(w, resp.Body, id, receipt)
	default:
		raw, _ := io.ReadAll(resp.Body)
		out := withReceipt(raw, id, receipt)
		w.Header().Set("Content-Length", strconv.Itoa(len(out)))
		w.WriteHeader(resp.StatusCode)
		_, _ = w.Write(out)
	}
}

func singleJoin(a, b string) string {
	switch {
	case a == "" || a == "/":
		return b
	case strings.HasSuffix(a, "/") && strings.HasPrefix(b, "/"):
		return a + b[1:]
	case !strings.HasSuffix(a, "/") && !strings.HasPrefix(b, "/"):
		return a + "/" + b
	}
	return a + b
}

// withReceipt puts the receipt in result._meta.agentTrustReceipt of the JSON-RPC answer to the call, if raw is one.
func withReceipt(raw []byte, id any, receipt string) []byte {
	v, err := DecodeJSON(raw)
	if err != nil {
		return raw
	}
	o, _ := v.(map[string]any)
	res, _ := o["result"].(map[string]any)
	if o == nil || res == nil || !sameID(o["id"], id) {
		return raw
	}
	meta, _ := res["_meta"].(map[string]any)
	if meta == nil {
		meta = map[string]any{}
		res["_meta"] = meta
	}
	meta["agentTrustReceipt"] = receipt
	out, err := json.Marshal(o)
	if err != nil {
		return raw
	}
	return out
}

func sameID(a, b any) bool {
	ja, _ := json.Marshal(a)
	jb, _ := json.Marshal(b)
	return bytes.Equal(ja, jb)
}

// streamWithReceipt relays a server-sent event stream, adding the receipt to the event that answers the call.
func streamWithReceipt(w http.ResponseWriter, body io.Reader, id any, receipt string) {
	fl, _ := w.(http.Flusher)
	sc := bufio.NewScanner(body)
	sc.Buffer(make([]byte, 64*1024), 8<<20)
	for sc.Scan() {
		line := sc.Text()
		if rest, ok := strings.CutPrefix(line, "data:"); ok {
			payload := strings.TrimPrefix(rest, " ")
			if out := withReceipt([]byte(payload), id, receipt); !bytes.Equal(out, []byte(payload)) {
				line = "data: " + string(out)
			}
		}
		_, _ = io.WriteString(w, line+"\n")
		if line == "" && fl != nil {
			fl.Flush()
		}
	}
	if fl != nil {
		fl.Flush()
	}
}

// ToolRule says how the guard qualifies one tool: its intent, and where its amount and currency are in the arguments.
// Amount, Currency and Payee are dot paths into the arguments; a Currency starting with "=" is a fixed currency.
// Payee is compared exactly with a mandate's payees (Draft 0.4): publish the form your tool uses.
type ToolRule struct {
	Name     string `json:"name"`
	Intent   string `json:"intent"`
	Amount   string `json:"amount,omitempty"`
	Currency string `json:"currency,omitempty"`
	Payee    string `json:"payee,omitempty"`
}

// ClassifyByRules returns a classifier from a list of tool rules. A tool that is not listed has no intent: the policy's
// "*" rule decides, or the call is refused.
func ClassifyByRules(rules []ToolRule) func(string, map[string]any) Action {
	byName := map[string]ToolRule{}
	for _, r := range rules {
		byName[r.Name] = r
	}
	field := func(args map[string]any, path string) any {
		var cur any = args
		for _, k := range strings.Split(path, ".") {
			m, ok := cur.(map[string]any)
			if !ok {
				return nil
			}
			cur = m[k]
		}
		return cur
	}
	return func(tool string, args map[string]any) Action {
		r, ok := byName[tool]
		if !ok {
			return Action{}
		}
		a := Action{Intent: r.Intent}
		if r.Amount != "" {
			if n, ok := integer(field(args, r.Amount)); ok && n >= 0 {
				a.Amount = &n
			}
		}
		if c, ok := strings.CutPrefix(r.Currency, "="); ok {
			a.Currency = c
		} else if r.Currency != "" {
			a.Currency, _ = field(args, r.Currency).(string)
		}
		if r.Payee != "" {
			a.Payee, _ = field(args, r.Payee).(string)
		}
		return a
	}
}
