package atl

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

// The proxy in front of a recording upstream, fed with the published vectors.
func TestProxy(t *testing.T) {
	f := loadVectors(t)
	var seen []http.Header
	var bodies []string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		seen, bodies = append(seen, r.Header.Clone()), append(bodies, string(b))
		w.WriteHeader(299)
	}))
	defer up.Close()
	u, _ := url.Parse(up.URL)
	v, _ := NewVerifier(configFromVectors(t, f))
	edge := httptest.NewServer(NewProxy(v, ProxyConfig{Upstream: u, RequireL1: []string{"/search"}}))
	defer edge.Close()

	send := func(name string, extra map[string]string) *http.Response {
		for _, vec := range f.Vectors {
			if vec.Name != name {
				continue
			}
			var body io.Reader
			if vec.Request.Body != nil {
				body = strings.NewReader(*vec.Request.Body)
			}
			req, _ := http.NewRequest(vec.Request.Method, edge.URL+vec.Request.URL, body)
			for k, val := range vec.Request.Headers {
				req.Header.Set(k, val)
			}
			for k, val := range extra {
				req.Header.Set(k, val)
			}
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			return res
		}
		t.Fatalf("vector %s not found", name)
		return nil
	}

	// A verified agent passes, with the level the edge established, and its body reaches the upstream intact.
	if res := send("l2-book", map[string]string{HeaderLevel: "4", HeaderAgent: "did:example:forged"}); res.StatusCode != 299 {
		t.Fatalf("verified request: %d", res.StatusCode)
	}
	h := seen[len(seen)-1]
	if h.Get(HeaderLevel) != "1" || h.Get(HeaderClaimed) != "2" || h.Get(HeaderIdentified) != "true" || !strings.HasPrefix(h.Get(HeaderAgent), "did:key:") || !strings.Contains(bodies[len(bodies)-1], "28000") {
		t.Errorf("forwarded headers or body: %v %q", h, bodies[len(bodies)-1])
	}
	// A forged header is refused at the edge and never reaches the upstream.
	before := len(seen)
	if res := send("tampered-header", nil); res.StatusCode != 403 || len(seen) != before {
		t.Errorf("tampered header: %d, upstream reached %v", res.StatusCode, len(seen) != before)
	}
	// No header: L0, passed on, with what a caller claimed about itself removed.
	if res := send("l0-read", map[string]string{HeaderLevel: "1", HeaderIdentified: "true"}); res.StatusCode != 299 {
		t.Fatalf("anonymous read: %d", res.StatusCode)
	}
	if h := seen[len(seen)-1]; h.Get(HeaderLevel) != "0" || h.Get(HeaderIdentified) != "false" || h.Get(HeaderAgent) != "" {
		t.Errorf("anonymous request kept forged headers: %v", h)
	}
	// A path that requires L1 refuses an anonymous request and says which level it needs.
	req, _ := http.NewRequest("GET", edge.URL+"/search?q=lyon", nil)
	res, _ := http.DefaultClient.Do(req)
	if res.StatusCode != 403 || res.Header.Get("Agent-Trust-Required") != "level=1" {
		t.Errorf("require L1: %d %q", res.StatusCode, res.Header.Get("Agent-Trust-Required"))
	}
	// The edge describes itself.
	res, _ = http.Get(edge.URL + "/.well-known/atl-edge")
	if b, _ := io.ReadAll(res.Body); res.StatusCode != 200 || !strings.Contains(string(b), `"atlVersion":"0.3"`) {
		t.Errorf("well-known: %d %s", res.StatusCode, b)
	}
}

// The edge says which member to send inline when it refuses a request for an operator digest it does not hold, in a
// response field and nowhere else; a relying party that declines to say it answers as for any refusal.
func TestProxyInlineHint(t *testing.T) {
	f := loadVectors(t)
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(299) }))
	defer up.Close()
	u, _ := url.Parse(up.URL)
	var byDigest, forged *http.Request
	for _, vec := range f.Vectors {
		make := func() *http.Request {
			req, _ := http.NewRequest(vec.Request.Method, vec.Request.URL, nil)
			for k, val := range vec.Request.Headers {
				req.Header.Set(k, val)
			}
			return req
		}
		if strings.Contains(vec.Request.Headers["agent-trust"], "operator-digest=") && vec.Request.Body == nil && byDigest == nil {
			byDigest = make()
		}
		if vec.ExpectEdge.Reason != nil && *vec.ExpectEdge.Reason == "bad-signature" && vec.Request.Body == nil && forged == nil {
			forged = make()
		}
	}
	if byDigest == nil || forged == nil {
		t.Fatal("control: the vectors hold no request by operator digest, or no forged one")
	}
	ask := func(cfg Config, req *http.Request) (*http.Response, string) {
		v, _ := NewVerifier(cfg)
		edge := httptest.NewServer(NewProxy(v, ProxyConfig{Upstream: u}))
		defer edge.Close()
		out, _ := http.NewRequest(req.Method, edge.URL+req.URL.RequestURI(), nil)
		out.Header = req.Header.Clone()
		res, err := http.DefaultClient.Do(out)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		return res, strings.TrimSpace(string(b))
	}
	cfg := configFromVectors(t, f)
	res, body := ask(cfg, byDigest)
	if res.StatusCode != http.StatusForbidden || res.Header.Get(InlineHeader) != "operator" || body != `{"error":"refused"}` {
		t.Fatalf("operator digest not held: %d, %s %q, body %s", res.StatusCode, InlineHeader, res.Header.Get(InlineHeader), body)
	}
	if res, _ := ask(cfg, forged); res.StatusCode != http.StatusForbidden || res.Header.Get(InlineHeader) != "" {
		t.Fatalf("a forged request got a hint: %q", res.Header.Get(InlineHeader))
	}
	cfg.NoInlineHint = true
	if res, body := ask(cfg, byDigest); res.StatusCode != http.StatusForbidden || res.Header.Get(InlineHeader) != "" || body != `{"error":"refused"}` {
		t.Fatalf("a relying party that declines to hint: %q, body %s", res.Header.Get(InlineHeader), body)
	}
}
