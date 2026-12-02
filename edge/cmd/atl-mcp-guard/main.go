// atl-mcp-guard: an ATL verifier in front of an MCP server (specification, Annex G). Every tools/call is checked in full,
// steps 1 to 10 of clause 8.1, before it reaches the server; refused calls never do; accepted calls come back with a
// signed receipt. Every other message passes through unchanged.
//
//	atl-mcp-guard                    serve, with the configuration below
//	atl-mcp-guard verify-json <file> decide on a list of tool calls and print the decisions (interop, tests)
//
// Configuration: a JSON file named by ATL_MCP_GUARD_CONFIG (default ./atl-mcp-guard.json), or the JSON itself in
// ATL_MCP_GUARD_CONFIG_JSON:
//
//	{ "origin": "https://tools.example",        the PUBLIC origin agents address; never taken from the request
//	  "upstream": "http://127.0.0.1:3000",      the MCP server behind the guard
//	  "trustAnchors": ["did:key:..."], "minAnchors": 1, "principalIssuers": ["did:key:..."],
//	  "policy": { "balance": { "minLevel": 1 }, "transfer": { "minLevel": 2 }, "*": { "minLevel": 3 } },
//	  "tools": [ { "name": "transfer", "intent": "transfer", "amount": "amount", "currency": "currency" } ],
//	  "revoked": ["did:key:..."], "receiptOnRefuse": false, "maxBody": 1048576 }
//
// The key that signs receipts is never in the file: ATL_MCP_GUARD_RECEIPT_SEED, 32 octets in base64url. Without it a
// key is drawn at start, and receipts change issuer at every restart. PORT: listening port (default 8080).
package main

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

type fileConfig struct {
	Origin           string              `json:"origin"`
	Upstream         string              `json:"upstream"`
	TrustAnchors     []string            `json:"trustAnchors"`
	MinAnchors       int                 `json:"minAnchors"`
	PrincipalIssuers []string            `json:"principalIssuers"`
	Policy           map[string]atl.Rule `json:"policy"`
	Tools            []atl.ToolRule      `json:"tools"`
	Revoked          []string            `json:"revoked"`
	ReceiptOnRefuse  bool                `json:"receiptOnRefuse"`
	MaxBody          int64               `json:"maxBody"`
}

func loadConfig() fileConfig {
	raw := []byte(os.Getenv("ATL_MCP_GUARD_CONFIG_JSON"))
	if len(raw) == 0 {
		path := os.Getenv("ATL_MCP_GUARD_CONFIG")
		if path == "" {
			path = "atl-mcp-guard.json"
		}
		var err error
		if raw, err = os.ReadFile(path); err != nil {
			log.Fatal("configuration: ", err)
		}
	}
	var c fileConfig
	if err := json.Unmarshal(raw, &c); err != nil {
		log.Fatal("configuration: ", err)
	}
	if len(c.Policy) == 0 {
		log.Fatal("configuration: a policy is required")
	}
	return c
}

func receiptSeed() []byte {
	if s := os.Getenv("ATL_MCP_GUARD_RECEIPT_SEED"); s != "" {
		b, err := base64.RawURLEncoding.DecodeString(s)
		if err != nil || len(b) != 32 {
			log.Fatal("ATL_MCP_GUARD_RECEIPT_SEED must be 32 octets in base64url")
		}
		return b
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		log.Fatal(err)
	}
	log.Print("no ATL_MCP_GUARD_RECEIPT_SEED: receipts are signed with a key drawn at start, which changes at every restart")
	return b
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == "verify-json" {
		verifyJSON(os.Args[2])
		return
	}
	c := loadConfig()
	up, err := url.Parse(c.Upstream)
	if err != nil || up.Scheme == "" || up.Host == "" {
		log.Fatal("configuration: upstream must be an absolute URL")
	}
	revoked := map[string]bool{}
	for _, d := range c.Revoked {
		revoked[d] = true
	}
	v, err := atl.NewToolVerifier(atl.ToolConfig{
		Config:           atl.Config{Origin: c.Origin, TrustAnchors: c.TrustAnchors, MinAnchors: c.MinAnchors, Revoked: func(d string) bool { return revoked[d] }},
		PrincipalIssuers: c.PrincipalIssuers,
		Policy:           c.Policy,
		Classify:         atl.ClassifyByRules(c.Tools),
		ReceiptSeed:      receiptSeed(),
		ReceiptOnRefuse:  c.ReceiptOnRefuse,
	})
	if err != nil {
		log.Fatal("configuration: ", err)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	logger := log.New(os.Stderr, "atl-mcp-guard ", log.LstdFlags|log.LUTC)
	srv := &http.Server{Addr: ":" + port, Handler: atl.NewMCPGuard(v, atl.GuardConfig{Upstream: up, MaxBody: c.MaxBody, Logger: logger}), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second}
	log.Printf("atl-mcp-guard %s listening on :%s, origin %s, upstream %s, %d tools, receipts signed as %s", atl.Version, port, c.Origin, up.Host, len(c.Tools), v.ReceiptDID())
	log.Fatal(srv.ListenAndServe())
}

// verifyJSON decides on a list of tool calls with ONE verifier, in order, so that replays and spent mandates show.
// Input: { "now": n, "relyingParty": { origin, trustAnchors, principalIssuers, policy },
//
//	"calls": [ { "name", "message", "action": { intent, amount, currency } } ] }
func verifyJSON(path string) {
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
		} `json:"relyingParty"`
		Calls []struct {
			Name    string          `json:"name"`
			Message json.RawMessage `json:"message"`
			Action  struct {
				Intent   string `json:"intent"`
				Amount   *int64 `json:"amount"`
				Currency string `json:"currency"`
			} `json:"action"`
		} `json:"calls"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		log.Fatal(err)
	}
	var current atl.Action
	rp := in.RelyingParty
	v, err := atl.NewToolVerifier(atl.ToolConfig{
		Config:           atl.Config{Origin: rp.Origin, TrustAnchors: rp.TrustAnchors, Now: func() int64 { return in.Now }},
		PrincipalIssuers: rp.PrincipalIssuers,
		Policy:           rp.Policy,
		Classify:         func(string, map[string]any) atl.Action { return current },
	})
	if err != nil {
		log.Fatal(err)
	}
	out := map[string]atl.Decision{}
	for _, c := range in.Calls {
		current = atl.Action{Intent: c.Action.Intent, Amount: c.Action.Amount, Currency: c.Action.Currency}
		msg, err := atl.DecodeJSON(c.Message)
		if err != nil {
			log.Fatal(fmt.Errorf("%s: %w", c.Name, err))
		}
		out[c.Name] = v.VerifyToolCall(msg)
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}
