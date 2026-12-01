package atl

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// Every refusal the edge produces on the published vectors belongs to one of steps 1 to 5, so no refusal goes uncounted.
func TestEveryEdgeRefusalHasAStep(t *testing.T) {
	f := loadVectors(t)
	seen := map[string]int{}
	for _, vec := range f.Vectors {
		v, _ := NewVerifier(configFromVectors(t, f))
		var body []byte
		if vec.Request.Body != nil {
			body = []byte(*vec.Request.Body)
		}
		got := v.Verify(Request{Method: vec.Request.Method, URL: vec.Request.URL, Headers: lower(vec.Request.Headers), Body: body})
		if got.Decision == "pass" {
			continue
		}
		seen[got.Reason]++
		if s := StepOf(got.Reason); s < 1 || s > 5 {
			t.Errorf("%s: refusal %q has no step", vec.Name, got.Reason)
		}
	}
	if len(seen) < 6 { // control: the vectors must exercise several refusal codes
		t.Errorf("control: only %d refusal codes exercised: %v", len(seen), seen)
	}
}

func TestStatsCountWhatTheEdgeDid(t *testing.T) {
	f := loadVectors(t)
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	defer up.Close()
	u, _ := url.Parse(up.URL)
	v, _ := NewVerifier(configFromVectors(t, f))
	view := func(edge *httptest.Server) (int, StatsView) {
		res, err := http.Get(edge.URL + "/.well-known/atl-edge/stats")
		if err != nil {
			t.Fatal(err)
		}
		var s StatsView
		b, _ := io.ReadAll(res.Body)
		_ = json.Unmarshal(b, &s)
		return res.StatusCode, s
	}

	// Not published unless asked.
	private := httptest.NewServer(NewProxy(v, ProxyConfig{Upstream: u}))
	defer private.Close()
	if code, _ := view(private); code == 200 {
		t.Error("stats published without PublicStats")
	}

	stats := NewStats(time.Unix(f.Now, 0))
	edge := httptest.NewServer(NewProxy(v, ProxyConfig{Upstream: u, RequireL1: []string{"/search"}, Stats: stats, PublicStats: true}))
	defer edge.Close()
	do := func(method, path string, headers map[string]string, body string) int {
		req, _ := http.NewRequest(method, edge.URL+path, strings.NewReader(body))
		for k, val := range headers {
			req.Header.Set(k, val)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode
	}
	vec := func(name string) (string, string, map[string]string, string) {
		for _, x := range f.Vectors {
			if x.Name == name {
				b := ""
				if x.Request.Body != nil {
					b = *x.Request.Body
				}
				return x.Request.Method, x.Request.URL, x.Request.Headers, b
			}
		}
		t.Fatalf("vector %s not found", name)
		return "", "", nil, ""
	}

	do("GET", "/rooms/1", nil, "")       // level 0, passed
	do("GET", "/search?q=x", nil, "")    // level 1 required here: refused, step 9
	m, p, h, b := vec("tampered-header") // altered after signing: step 3
	do(m, p, h, b)
	m, p, h, b = vec("l2-book") // a valid agent: passed at level 1, as the edge cannot go above
	do(m, p, h, b)
	do(m, p, h, b) // the same request again: a replay, step 2

	code, s := view(edge)
	if code != 200 {
		t.Fatalf("stats: %d", code)
	}
	want := StatsView{Requests: 5, Passed: map[string]int64{"level0": 1, "level1": 1}, Refused: map[string]int64{"step1": 0, "step2": 1, "step3": 1, "step4": 0, "step5": 0, "step9": 1}, RefusedTotal: 3}
	if s.Requests != want.Requests || s.RefusedTotal != want.RefusedTotal {
		t.Errorf("totals: got %+v", s)
	}
	for k, n := range want.Passed {
		if s.Passed[k] != n {
			t.Errorf("passed %s: got %d, want %d", k, s.Passed[k], n)
		}
	}
	for k, n := range want.Refused {
		if s.Refused[k] != n {
			t.Errorf("refused %s: got %d, want %d", k, s.Refused[k], n)
		}
	}
	// Reading the stats is not itself counted.
	if _, again := view(edge); again.Requests != 5 {
		t.Errorf("reading the stats was counted: %d", again.Requests)
	}
}
