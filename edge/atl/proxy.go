package atl

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// The edge as a reverse proxy (Annex F): it performs steps 1 to 5 in front of an application, refuses what does not
// verify, and passes the rest on with the level it established in headers the application can trust, because the edge
// removes any such header a caller sends.

// Header names the edge sets on the requests it passes on.
const (
	HeaderLevel      = "Atl-Edge-Level"
	HeaderIdentified = "Atl-Edge-Identified"
	HeaderAgent      = "Atl-Edge-Agent"
	HeaderOperator   = "Atl-Edge-Operator"
	HeaderVia        = "Atl-Edge-Via"
	HeaderClaimed    = "Atl-Edge-Claimed-Level"
)

// ProxyConfig of the edge.
type ProxyConfig struct {
	Upstream  *url.URL // where verified requests go
	RequireL1 []string // path prefixes where an unidentified request is refused
	MaxBody   int64    // octets of request body read (default 1 MiB)
	// Stats, if set, counts what the edge passes and refuses. PublicStats publishes the totals at
	// /.well-known/atl-edge/stats; they say nothing of any single request.
	Stats       *Stats
	PublicStats bool
}

// NewProxy returns the handler of the edge.
func NewProxy(v *Verifier, pc ProxyConfig) http.Handler {
	if pc.MaxBody <= 0 {
		pc.MaxBody = 1 << 20
	}
	stats := pc.Stats
	if stats == nil {
		stats = NewStats(time.Now())
	}
	rp := httputil.NewSingleHostReverseProxy(pc.Upstream)
	direct := rp.Director
	rp.Director = func(r *http.Request) { direct(r); r.Host = pc.Upstream.Host }
	send := func(w http.ResponseWriter, status int, body any, extra map[string]string) {
		for k, val := range extra {
			w.Header().Set(k, val)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/.well-known/atl-edge" && r.Method == http.MethodGet {
			send(w, http.StatusOK, map[string]any{"software": "atl-edge", "atlVersion": Version, "origin": v.cfg.Origin, "steps": "1-5", "maxLevel": 1}, nil)
			return
		}
		if r.URL.Path == "/.well-known/atl-edge/stats" && r.Method == http.MethodGet && pc.PublicStats {
			send(w, http.StatusOK, stats.View(), map[string]string{"Cache-Control": "no-store"})
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, pc.MaxBody+1))
		if err != nil {
			stats.refuse(1)
			send(w, http.StatusBadRequest, map[string]string{"error": "refused"}, nil)
			return
		}
		if int64(len(body)) > pc.MaxBody {
			stats.refuse(1)
			send(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "refused"}, nil)
			return
		}
		h := map[string]string{}
		for k, vals := range r.Header {
			h[strings.ToLower(k)] = strings.Join(vals, ", ")
		}
		res := v.Verify(Request{Method: r.Method, URL: r.URL.RequestURI(), Headers: h, Body: body})
		// Never trust these from a caller.
		for _, k := range []string{HeaderLevel, HeaderIdentified, HeaderAgent, HeaderOperator, HeaderVia, HeaderClaimed} {
			r.Header.Del(k)
		}
		if res.Decision != "pass" {
			// As at the application: say nothing of which check failed (8.2). Only the totals count it.
			stats.refuse(StepOf(res.Reason))
			var hint map[string]string
			if len(res.Inline) > 0 {
				hint = map[string]string{InlineHeader: strings.Join(res.Inline, ", ")}
			}
			send(w, http.StatusForbidden, map[string]string{"error": "refused"}, hint)
			return
		}
		if res.Level < 1 {
			for _, p := range pc.RequireL1 {
				if strings.HasPrefix(r.URL.Path, p) {
					stats.refuse(9)
					send(w, http.StatusForbidden, map[string]string{"error": "refused"}, map[string]string{"Agent-Trust-Required": "level=1"})
					return
				}
			}
		}
		stats.pass(res.Level)
		r.Header.Set(HeaderLevel, strconv.Itoa(res.Level))
		r.Header.Set(HeaderIdentified, strconv.FormatBool(res.Identified))
		if res.Identified {
			r.Header.Set(HeaderAgent, res.Agent)
			r.Header.Set(HeaderOperator, res.Operator)
			r.Header.Set(HeaderVia, res.Via)
			r.Header.Set(HeaderClaimed, strconv.Itoa(res.Claimed))
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		rp.ServeHTTP(w, r)
	})
}
