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
	// ProtocolErrorsRelease makes the guard treat the four JSON-RPC errors that mean "this request was not carried out"
	// (-32700, -32600, -32601, -32602) as the server's statement that the action did not take place, and give the spend
	// back. It lets a server that was never changed for ATL release a mandate when it rejects a call before running it.
	// Off by default: it is right only for a server that uses those codes as JSON-RPC and MCP define them, and never
	// after it has acted. A tool error (a result with isError) and every other error stay spent either way.
	ProtocolErrorsRelease bool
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
// It reports whether the spend was given back. w is nil when the response headers have already left (an event stream).
func (g *guard) release(w http.ResponseWriter, d Decision, why string) bool {
	if !d.Spent() {
		return false
	}
	ok, err := g.v.Release(d)
	if ok && w != nil {
		w.Header().Set(Released, "?1")
	}
	if g.gc.Logger != nil {
		g.gc.Logger.Printf("tools/call release=%t cause=%s intent=%s agent=%s error=%v", ok, why, d.Intent, d.Agent, err)
	}
	return ok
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
	headerSays := resp.Header.Get(ActionOutcome) == NotPerformed
	if !headerSays && strings.HasPrefix(resp.Header.Get("Content-Type"), "text/event-stream") {
		// An event stream: its headers leave before the answer exists, so the outcome is settled when the event that
		// answers the call arrives, and it is written in that event (never in a header).
		w.WriteHeader(resp.StatusCode)
		g.streamSettled(w, resp.Body, id, *d, issue)
		return
	}
	raw, _ := io.ReadAll(resp.Body)
	out := raw
	if headerSays || g.answerSaysNotPerformed(raw, id) {
		// Nothing took place: no receipt for it, on the answer or in the ledger.
		if g.release(w, *d, NotPerformed) {
			out = markAnswer(raw, id, MetaReleased, true)
		}
	} else {
		issue()
		out = unmarkAnswer(raw, id, MetaReleased) // that word is the guard's to say, never the server's
		if receipt != "" {
			w.Header().Set("Agent-Trust-Receipt", `"`+receipt+`"`)
			out = withReceipt(out, id, receipt)
		}
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(out)))
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(out)
}

// The same two statements inside a JSON-RPC answer, for servers and transports that have no HTTP headers to set (an MCP
// tool that only builds its result, a stdio transport). MetaAction is the SERVER's: in result._meta of a result, or in
// error.data of an error, with the value NotPerformed. MetaReleased is the RELYING PARTY's, set to true in the same
// place when it gave the spend back.
const (
	MetaAction   = "agentTrustAction"
	MetaReleased = "agentTrustReleased"
)

// AnswerNotPerformed reports whether a JSON-RPC answer carries the server's own statement that it did NOT carry the call
// out. It is what a relying party on any transport reads before calling ToolVerifier.Release. An answer that is merely
// an error (a JSON-RPC error, or a result with isError) says nothing: the tool may have failed after acting.
func AnswerNotPerformed(answer map[string]any) bool {
	if res, _ := answer["result"].(map[string]any); res != nil {
		meta, _ := res["_meta"].(map[string]any)
		return meta[MetaAction] == NotPerformed
	}
	if e, _ := answer["error"].(map[string]any); e != nil {
		data, _ := e["data"].(map[string]any)
		return data[MetaAction] == NotPerformed
	}
	return false
}

// protocolRefusal reports whether a JSON-RPC answer is one of the four errors JSON-RPC 2.0 defines for a request that was
// not carried out at all: parse error, invalid request, method not found, invalid params. MCP uses them the same way
// (an unknown tool, malformed arguments), and reports a tool that ran and failed in a result instead.
func protocolRefusal(answer map[string]any) bool {
	e, _ := answer["error"].(map[string]any)
	if e == nil {
		return false
	}
	code, _ := json.Marshal(e["code"])
	switch string(code) {
	case "-32700", "-32600", "-32601", "-32602":
		return true
	}
	return false
}

// answerOf returns the JSON-RPC answer to the call in raw, or nil when raw is not one.
func answerOf(raw []byte, id any) map[string]any {
	v, err := DecodeJSON(raw)
	if err != nil {
		return nil
	}
	o, _ := v.(map[string]any)
	if o == nil || !sameID(o["id"], id) || (o["result"] == nil && o["error"] == nil) {
		return nil
	}
	return o
}

func (g *guard) notPerformed(answer map[string]any) bool {
	return answer != nil && (AnswerNotPerformed(answer) || (g.gc.ProtocolErrorsRelease && protocolRefusal(answer)))
}

func (g *guard) answerSaysNotPerformed(raw []byte, id any) bool {
	return g.notPerformed(answerOf(raw, id))
}

// unmarkAnswer removes key from where markAnswer would set it; an answer that does not carry it is returned unchanged.
func unmarkAnswer(raw []byte, id any, key string) []byte {
	o := answerOf(raw, id)
	if o == nil {
		return raw
	}
	found := false
	if res, _ := o["result"].(map[string]any); res != nil {
		if meta, _ := res["_meta"].(map[string]any); meta != nil {
			if _, found = meta[key]; found {
				delete(meta, key)
			}
		}
	} else if e, _ := o["error"].(map[string]any); e != nil {
		if data, _ := e["data"].(map[string]any); data != nil {
			if _, found = data[key]; found {
				delete(data, key)
			}
		}
	}
	if !found {
		return raw
	}
	out, err := json.Marshal(o)
	if err != nil {
		return raw
	}
	return out
}

// markAnswer sets key in result._meta of the answer to the call, or in error.data when the answer is an error whose data
// is absent or an object. Anything else is returned unchanged.
func markAnswer(raw []byte, id any, key string, value any) []byte {
	o := answerOf(raw, id)
	if o == nil {
		return raw
	}
	if res, _ := o["result"].(map[string]any); res != nil {
		meta, _ := res["_meta"].(map[string]any)
		if meta == nil {
			meta = map[string]any{}
			res["_meta"] = meta
		}
		meta[key] = value
	} else if e, _ := o["error"].(map[string]any); e != nil {
		data, isObject := e["data"].(map[string]any)
		if e["data"] != nil && !isObject {
			return raw
		}
		if data == nil {
			data = map[string]any{}
			e["data"] = data
		}
		data[key] = value
	} else {
		return raw
	}
	out, err := json.Marshal(o)
	if err != nil {
		return raw
	}
	return out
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

// streamSettled relays a server-sent event stream and settles the call on the event that answers it: the receipt goes
// into that event and to OnReceipt, or, when the answer says the action was not performed, the spend is given back and
// the event says so. A stream that ends without answering leaves the call spent, with its receipt on the record: it was
// sent, and nothing says it did not run.
func (g *guard) streamSettled(w http.ResponseWriter, body io.Reader, id any, d Decision, issue func()) {
	fl, _ := w.(http.Flusher)
	sc := bufio.NewScanner(body)
	sc.Buffer(make([]byte, 64*1024), 8<<20)
	settled := false
	for sc.Scan() {
		line := sc.Text()
		if rest, ok := strings.CutPrefix(line, "data:"); ok && !settled {
			payload := []byte(strings.TrimPrefix(rest, " "))
			if answer := answerOf(payload, id); answer != nil {
				settled = true
				out := payload
				if g.notPerformed(answer) {
					if g.release(nil, d, NotPerformed) {
						out = markAnswer(payload, id, MetaReleased, true)
					}
				} else {
					issue()
					out = unmarkAnswer(payload, id, MetaReleased)
					if d.Receipt != "" {
						out = withReceipt(out, id, d.Receipt)
					}
				}
				line = "data: " + string(out)
			}
		}
		_, _ = io.WriteString(w, line+"\n")
		if line == "" && fl != nil {
			fl.Flush()
		}
	}
	if !settled {
		issue()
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
