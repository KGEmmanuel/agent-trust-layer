package main

// Full mode of atl-edge: every request verified in all ten steps of clause 8.1, in front of an application in any
// language. Set by ATL_EDGE_CONFIG (a JSON file) or ATL_EDGE_CONFIG_JSON:
//
//	{ "origin": "https://shop.example", "upstream": "http://app.internal:8080",
//	  "trustAnchors": ["did:key:..."], "minAnchors": 1, "principalIssuers": ["did:key:..."],
//	  "policy": { "search": { "minLevel": 1 }, "book": { "minLevel": 2 }, "*": { "minLevel": 0 } },
//	  "routes": [ { "method": "POST", "path": "/reservations", "intent": "book", "amount": "amount", "currency": "currency", "payee": "hotel" },
//	              { "method": "GET", "path": "/search", "intent": "search" } ],
//	  "revoked": ["did:key:..."], "revocationFeed": { "url": "...", "issuer": "did:key:..." },
//	  "ledger": { "url": "..." }, "receiptOnRefuse": false, "maxBody": 1048576 }
//
// Routes say what each request does (5.4 b): see atl.RouteRule. The application learns the level, agent, operator and
// intent from the Atl-Edge-* request headers, and says it did NOT carry an action out by answering
// Atl-Action: not-performed; the spend is then given back and no receipt is issued.
//
// Secrets never go in the file: ATL_EDGE_RECEIPT_SEED (32 octets, base64url), ATL_EDGE_LEDGER_KEY, ATL_EDGE_REDIS_URL
// (several copies then share nonces, mandate consumption and the values sent by digest; without it, run ONE copy).

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/KGEmmanuel/agent-trust-layer/edge/atl"
)

type fullConfig struct {
	Origin           string              `json:"origin"`
	Upstream         string              `json:"upstream"`
	TrustAnchors     []string            `json:"trustAnchors"`
	MinAnchors       int                 `json:"minAnchors"`
	PrincipalIssuers []string            `json:"principalIssuers"`
	Policy           map[string]atl.Rule `json:"policy"`
	Routes           []atl.RouteRule     `json:"routes"`
	Revoked          []string            `json:"revoked"`
	ReceiptOnRefuse  bool                `json:"receiptOnRefuse"`
	MaxBody          int64               `json:"maxBody"`
	WebBotAuthKeys   json.RawMessage     `json:"webBotAuthKeys"`
	RevocationFeed   *struct {
		URL           string `json:"url"`
		Issuer        string `json:"issuer"`
		RefreshSecond int    `json:"refreshSeconds"`
	} `json:"revocationFeed"`
	Ledger *struct {
		URL string `json:"url"`
	} `json:"ledger"`
}

// fullConfigRaw returns the full-mode configuration when one is given, or nil for the default mode (steps 1 to 5).
func fullConfigRaw() []byte {
	if raw := os.Getenv("ATL_EDGE_CONFIG_JSON"); raw != "" {
		return []byte(raw)
	}
	if path := os.Getenv("ATL_EDGE_CONFIG"); path != "" {
		raw, err := os.ReadFile(path)
		if err != nil {
			log.Fatal("configuration: ", err)
		}
		return raw
	}
	return nil
}

// parseFullConfig refuses a configuration that would start and not protect: a route whose intent has no rule would be
// decided by nothing, and a rule with no level cannot be satisfied.
func parseFullConfig(raw []byte) (fullConfig, error) {
	var c fullConfig
	if err := json.Unmarshal(raw, &c); err != nil {
		return c, err
	}
	u, err := url.Parse(c.Upstream)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return c, fmt.Errorf("upstream must be an absolute URL")
	}
	if c.Origin == "" {
		return c, fmt.Errorf("origin is required")
	}
	if len(c.Policy) == 0 {
		return c, fmt.Errorf("a policy is required")
	}
	for intent, rule := range c.Policy {
		if rule.MinLevel == nil {
			return c, fmt.Errorf("policy %q: minLevel is required", intent)
		}
	}
	if len(c.Routes) == 0 {
		return c, fmt.Errorf("routes are required: they say what each request does (5.4 b)")
	}
	_, star := c.Policy["*"]
	for i, r := range c.Routes {
		if r.Path == "" || r.Intent == "" {
			return c, fmt.Errorf("route %d: path and intent are required", i)
		}
		if _, ok := c.Policy[r.Intent]; !ok && !star {
			return c, fmt.Errorf("route %d: intent %q has no rule in the policy", i, r.Intent)
		}
	}
	if len(c.TrustAnchors) == 0 {
		return c, fmt.Errorf("trustAnchors is required: without one no operator is accepted")
	}
	return c, nil
}

func runFull(raw []byte) {
	c, err := parseFullConfig(raw)
	if err != nil {
		log.Fatal("configuration: ", err)
	}
	up, _ := url.Parse(c.Upstream)
	keys, err := wbaKeys(string(c.WebBotAuthKeys))
	if err != nil && len(c.WebBotAuthKeys) > 0 {
		log.Fatal("configuration: webBotAuthKeys: ", err)
	}
	revoked := map[string]bool{}
	for _, d := range c.Revoked {
		revoked[d] = true
	}
	isRevoked := func(d string) bool { return revoked[d] }
	var fresh func(int64) bool
	feedName := "static list only"
	if f := c.RevocationFeed; f != nil {
		feed, err := atl.NewRevocationFeed(f.URL, f.Issuer)
		if err != nil {
			log.Fatal("configuration: ", err)
		}
		if err := feed.Refresh(time.Now().Unix()); err != nil {
			log.Printf("revocation feed: first fetch failed: %v; requests at level 2 and above are refused until it succeeds", err)
		}
		every := time.Duration(f.RefreshSecond) * time.Second
		if every <= 0 {
			every = 5 * time.Minute
		}
		go feed.Run(every, nil, log.Printf)
		isRevoked = func(d string) bool { return revoked[d] || feed.Revoked(d) }
		fresh = feed.Fresh
		feedName = "fetched from " + f.URL
	}
	var nonces atl.NonceStore
	var mandates atl.MandateStore
	var held atl.HeldStore
	storeName := "in memory (one process)"
	if u := os.Getenv("ATL_EDGE_REDIS_URL"); u != "" {
		prefix := os.Getenv("ATL_EDGE_REDIS_PREFIX")
		if prefix == "" {
			prefix = "atl-edge:" + c.Origin
		}
		s, err := atl.NewRedisStore(u, prefix)
		if err != nil {
			log.Fatal("shared store: ", err) // the error names the failure, never the URL or its password
		}
		nonces, mandates, held, storeName = s, s, s, "shared in Redis"
	} else {
		log.Print("no ATL_EDGE_REDIS_URL: nonces, mandates and values sent by digest are kept in memory; run ONE copy of the edge")
	}
	receiptSeed := make([]byte, 32)
	if s := os.Getenv("ATL_EDGE_RECEIPT_SEED"); s != "" {
		if receiptSeed, err = base64.RawURLEncoding.DecodeString(s); err != nil || len(receiptSeed) != 32 {
			log.Fatal("ATL_EDGE_RECEIPT_SEED must be 32 octets in base64url")
		}
	} else {
		if _, err := rand.Read(receiptSeed); err != nil {
			log.Fatal(err)
		}
		log.Print("no ATL_EDGE_RECEIPT_SEED: receipts are signed with a key drawn at start, which changes at every restart")
	}
	v, err := atl.NewToolVerifier(atl.ToolConfig{
		Config:           atl.Config{Origin: c.Origin, TrustAnchors: c.TrustAnchors, MinAnchors: c.MinAnchors, WBAKeys: keys, Revoked: isRevoked, RevocationFresh: fresh, Nonces: nonces},
		PrincipalIssuers: c.PrincipalIssuers,
		Policy:           c.Policy,
		ClassifyRequest:  atl.ClassifyByRoutes(c.Routes),
		ReceiptSeed:      receiptSeed,
		ReceiptOnRefuse:  c.ReceiptOnRefuse,
		Mandates:         mandates,
		Held:             held,
	})
	if err != nil {
		log.Fatal("configuration: ", err)
	}
	gc := atl.HTTPGuardConfig{Upstream: up, MaxBody: c.MaxBody, Logger: log.New(os.Stderr, "atl-edge ", log.LstdFlags|log.LUTC)}
	ledgerName := "not sent"
	if c.Ledger != nil {
		key := os.Getenv("ATL_EDGE_LEDGER_KEY")
		if c.Ledger.URL == "" || key == "" {
			log.Fatal("configuration: a ledger needs its url, and ATL_EDGE_LEDGER_KEY")
		}
		gc.OnReceipt = atl.NewLedgerSink(c.Ledger.URL, key, log.Printf).Submit
		ledgerName = "appended at " + c.Ledger.URL
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	srv := &http.Server{Addr: ":" + port, Handler: atl.NewHTTPGuard(v, gc), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second}
	log.Printf("atl-edge %s FULL mode (steps 1 to 10) listening on :%s, origin %s, upstream %s, %d routes, receipts signed as %s; state %s; revocation %s; receipts %s", atl.Version, port, c.Origin, up.Host, len(c.Routes), v.ReceiptDID(), storeName, feedName, ledgerName)
	log.Fatal(srv.ListenAndServe())
}
