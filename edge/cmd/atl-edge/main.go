// atl-edge: an Agent Trust Layer verifier that runs in front of a site (Annex F of draft ATL-0001/D0.3).
//
// With ATL_EDGE_CONFIG or ATL_EDGE_CONFIG_JSON set it runs in FULL mode, all ten steps (full.go). Otherwise:
//
// It performs steps 1 to 5 of clause 8.1 - signature, freshness, replay, operator, revocation - and passes verified
// requests to the application with the level it established. Mandates are left to the application, which alone knows
// what a request does.
//
// Environment:
//
//	ATL_EDGE_ORIGIN         public origin agents address, e.g. https://shop.example (required)
//	ATL_EDGE_UPSTREAM       where verified requests go, e.g. http://app.internal:8080 (required)
//	ATL_EDGE_TRUST_ANCHORS  DIDs of the accepted trust anchors, comma-separated
//	ATL_EDGE_MIN_ANCHORS    distinct anchors an operator needs (default 1)
//	ATL_EDGE_REQUIRE_L1     path prefixes where an unidentified request is refused, comma-separated
//	ATL_EDGE_STATELESS_L1   "true" to keep no nonces for safe L1 requests of at most 60 s
//	ATL_EDGE_REVOKED        revoked agent or operator DIDs, comma-separated
//	ATL_EDGE_WBA_KEYS       JSON {"<JWK thumbprint>": {"x": "<key, base64url>", "operator": "<name>"}} for Web Bot Auth
//	PORT                    listening port (default 8080)
//
// For tests across implementations: atl-edge verify-json <file> reads {"now", "relyingParty", "requests": [...]} and
// prints one result per request. atl-edge verify-full-json <file> does the same with the full verification (steps 1 to
// 10) a Go application performs behind the edge, each request coming with the action the relying party says it does.
package main

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/KGEmmanuel/agent-trust-layer/edge/atl"
)

func list(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func wbaKeys(raw string) (map[string]atl.WBAKey, error) {
	keys := map[string]atl.WBAKey{}
	if raw == "" {
		return keys, nil
	}
	var m map[string]map[string]string
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return nil, err
	}
	for jkt, k := range m {
		x, err := base64.RawURLEncoding.DecodeString(k["x"])
		if err != nil || len(x) != ed25519.PublicKeySize {
			return nil, fmt.Errorf("bad Web Bot Auth key %s", jkt)
		}
		keys[jkt] = atl.WBAKey{Public: ed25519.PublicKey(x), Operator: k["operator"]}
	}
	return keys, nil
}

func verifyJSON(path string) {
	raw, err := os.ReadFile(path)
	if err != nil {
		log.Fatal(err)
	}
	var in struct {
		Now          int64 `json:"now"`
		RelyingParty struct {
			Origin         string          `json:"origin"`
			TrustAnchors   []string        `json:"trustAnchors"`
			WebBotAuthKeys json.RawMessage `json:"webBotAuthKeys"`
		} `json:"relyingParty"`
		Requests []struct {
			Name    string            `json:"name"`
			Method  string            `json:"method"`
			URL     string            `json:"url"`
			Headers map[string]string `json:"headers"`
			Body    *string           `json:"body"`
		} `json:"requests"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		log.Fatal(err)
	}
	keys, err := wbaKeys(string(in.RelyingParty.WebBotAuthKeys))
	if err != nil && len(in.RelyingParty.WebBotAuthKeys) > 0 {
		log.Fatal(err)
	}
	out := map[string]atl.Result{}
	for _, r := range in.Requests {
		v, err := atl.NewVerifier(atl.Config{Origin: in.RelyingParty.Origin, TrustAnchors: in.RelyingParty.TrustAnchors, WBAKeys: keys, Now: func() int64 { return in.Now }})
		if err != nil {
			log.Fatal(err)
		}
		h := map[string]string{}
		for k, val := range r.Headers {
			h[strings.ToLower(k)] = val
		}
		var body []byte
		if r.Body != nil {
			body = []byte(*r.Body)
		}
		out[r.Name] = v.Verify(atl.Request{Method: r.Method, URL: r.URL, Headers: h, Body: body})
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}

// verifyFullJSON verifies a list of HTTP requests in full (steps 1 to 10), with ONE verifier for all of them, so that
// what it remembers (operator bundles, held values, spent mandates) is exercised. Each request comes with the action the
// relying party says it does. Receipts are signed with a fixed key: this is a test command.
func verifyFullJSON(path string) {
	raw, err := os.ReadFile(path)
	if err != nil {
		log.Fatal(err)
	}
	var in struct {
		Now          int64 `json:"now"`
		RelyingParty struct {
			Origin           string              `json:"origin"`
			TrustAnchors     []string            `json:"trustAnchors"`
			PrincipalIssuers []string            `json:"principalIssuers"`
			Policy           map[string]atl.Rule `json:"policy"`
			WebBotAuthKeys   json.RawMessage     `json:"webBotAuthKeys"`
		} `json:"relyingParty"`
		Requests []struct {
			Name    string            `json:"name"`
			Method  string            `json:"method"`
			URL     string            `json:"url"`
			Headers map[string]string `json:"headers"`
			Body    *string           `json:"body"`
			Action  struct {
				Intent   string `json:"intent"`
				Amount   *int64 `json:"amount"`
				Currency string `json:"currency"`
				Payee    string `json:"payee"`
			} `json:"action"`
		} `json:"requests"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		log.Fatal(err)
	}
	rp := in.RelyingParty
	keys, err := wbaKeys(string(rp.WebBotAuthKeys))
	if err != nil && len(rp.WebBotAuthKeys) > 0 {
		log.Fatal(err)
	}
	var current atl.Action
	v, err := atl.NewToolVerifier(atl.ToolConfig{
		Config:           atl.Config{Origin: rp.Origin, TrustAnchors: rp.TrustAnchors, WBAKeys: keys, Now: func() int64 { return in.Now }},
		PrincipalIssuers: rp.PrincipalIssuers,
		Policy:           rp.Policy,
		ClassifyRequest:  func(atl.Request) atl.Action { return current },
		ReceiptSeed:      []byte("atl-interop-test-receipt-key-32!"),
	})
	if err != nil {
		log.Fatal(err)
	}
	out := map[string]atl.Decision{}
	for _, r := range in.Requests {
		current = atl.Action{Intent: r.Action.Intent, Amount: r.Action.Amount, Currency: r.Action.Currency, Payee: r.Action.Payee}
		h := map[string]string{}
		for k, val := range r.Headers {
			h[strings.ToLower(k)] = val
		}
		var body []byte
		if r.Body != nil {
			body = []byte(*r.Body)
		}
		out[r.Name] = v.VerifyRequest(atl.Request{Method: r.Method, URL: r.URL, Headers: h, Body: body})
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == "verify-full-json" {
		verifyFullJSON(os.Args[2])
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "verify-json" {
		verifyJSON(os.Args[2])
		return
	}
	if raw := fullConfigRaw(); raw != nil {
		runFull(raw) // all ten steps: see full.go
		return
	}
	origin, upstream := os.Getenv("ATL_EDGE_ORIGIN"), os.Getenv("ATL_EDGE_UPSTREAM")
	up, err := url.Parse(upstream)
	if origin == "" || err != nil || up.Scheme == "" || up.Host == "" {
		log.Fatal("ATL_EDGE_ORIGIN and ATL_EDGE_UPSTREAM are required")
	}
	minAnchors, _ := strconv.Atoi(os.Getenv("ATL_EDGE_MIN_ANCHORS"))
	keys, err := wbaKeys(os.Getenv("ATL_EDGE_WBA_KEYS"))
	if err != nil {
		log.Fatal("ATL_EDGE_WBA_KEYS: ", err)
	}
	revoked := map[string]bool{}
	for _, d := range list(os.Getenv("ATL_EDGE_REVOKED")) {
		revoked[d] = true
	}
	isRevoked := func(d string) bool { return revoked[d] }
	// A revocation list fetched whole and cached (5.2). The edge establishes L1 at most, which 5.2 allows to accept
	// while the list is stale; the application, which completes L2, applies the stale rule.
	if feedURL, issuer := os.Getenv("ATL_EDGE_REVOCATION_URL"), os.Getenv("ATL_EDGE_REVOCATION_ISSUER"); feedURL != "" {
		feed, err := atl.NewRevocationFeed(feedURL, issuer)
		if err != nil {
			log.Fatal("ATL_EDGE_REVOCATION_URL: ", err)
		}
		if err := feed.Refresh(time.Now().Unix()); err != nil {
			log.Printf("revocation feed: first fetch failed: %v", err)
		}
		go feed.Run(5*time.Minute, nil, log.Printf)
		isRevoked = func(d string) bool { return revoked[d] || feed.Revoked(d) }
	}
	// Several copies of the edge share their nonces through Redis; without it, run one copy.
	var nonces atl.NonceStore
	if u := os.Getenv("ATL_EDGE_REDIS_URL"); u != "" {
		s, err := atl.NewRedisStore(u, "atl-edge:"+origin)
		if err != nil {
			log.Fatal("shared store: ", err)
		}
		nonces = s
	}
	v, err := atl.NewVerifier(atl.Config{
		Origin: origin, TrustAnchors: list(os.Getenv("ATL_EDGE_TRUST_ANCHORS")), MinAnchors: minAnchors,
		StatelessL1: os.Getenv("ATL_EDGE_STATELESS_L1") == "true", WBAKeys: keys, Revoked: isRevoked, Nonces: nonces,
	})
	if err != nil {
		log.Fatal(err)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	srv := &http.Server{Addr: ":" + port, Handler: atl.NewProxy(v, atl.ProxyConfig{Upstream: up, RequireL1: list(os.Getenv("ATL_EDGE_REQUIRE_L1")), PublicStats: os.Getenv("ATL_EDGE_STATS") == "public"}), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second}
	log.Printf("atl-edge %s listening on :%s, origin %s, upstream %s, %d anchors", atl.Version, port, origin, up.Host, len(list(os.Getenv("ATL_EDGE_TRUST_ANCHORS"))))
	log.Fatal(srv.ListenAndServe())
}
