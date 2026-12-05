package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf16"
)

// The binding of ATL to Model Context Protocol tool calls (specification, Annex G), with all ten steps of clause 8.1:
// what a tool server, or a proxy in front of it, needs to decide on a "tools/call" request. The steps, the refusal
// reasons and the decisions follow the JavaScript reference verifier exactly; the published MCP test vectors check it.
//
// Levels L3 and L4 are not implemented: a call claiming them is evaluated as L2 at most.

const (
	mcpMethod = "tools/call"
	maxLevel  = 2 // highest level this implementation can establish
	maxChain  = 8 // longest chain of derived mandates followed
)

var useRank = map[string]int{"single": 0, "budget": 1, "repeat": 2}

// Rule of a relying party's policy for one intent (7.2). MinLevel absent means the intent has no usable rule.
type Rule struct {
	MinLevel *int           `json:"minLevel"`
	Confirm  bool           `json:"confirm,omitempty"`
	Limits   map[string]any `json:"limits,omitempty"`
}

// Action is how the relying party ITSELF qualifies what a tool call does (5.4 b).
type Action struct {
	Intent   string
	Amount   *int64
	Currency string
	Payee    string // the beneficiary, in the exact form the relying party publishes; "" when the action has none (5.4 c)
}

// scopeTerms are the terms a scope entry may carry (5.3). Draft 0.4 adds payees. A mandate with any other term is
// refused: a limit this verifier does not implement would otherwise be silently ignored.
var scopeTerms = map[string]bool{"intent": true, "maxAmount": true, "currency": true, "payees": true}

// MandateRevocationPrefix starts the entry that revokes one mandate in a revocation list (proposed for Draft 0.5,
// spec/proposals/0.5-mandate-revocation.md). The entry names the issuer of the mandate and its identifier: an identifier
// is unique only for its issuer, so one principal cannot revoke another's mandate by reusing its identifier.
const MandateRevocationPrefix = "urn:atl:mandate:"

// MandateRevocationID is the revocation-list entry of the mandate with this issuer and identifier. Config.Revoked is
// asked about it for every mandate of a chain, so that revoking a mandate revokes every mandate derived from it.
func MandateRevocationID(issuer, jti string) string {
	return MandateRevocationPrefix + issuer + ":" + jti
}

// MaxPayees is the most payees one scope entry may name.
const MaxPayees = 16

// Consumption is what accepting an action spends on one mandate of a derivation chain (5.3).
type Consumption struct {
	JTI, Use, Intent string
	Amount           int64
	Max              *int64
	Exp              int64
}

// MandateStore records what each mandate has been used for. Consume applies every entry or none, atomically, and
// returns false when the chain no longer covers the action. An error means the store could not answer: the call is
// refused. Use RedisStore instead of MemoryMandateStore when several processes verify for one relying party.
type MandateStore interface {
	Consume(entries []Consumption, now int64) (bool, error)
}

type mandateState struct {
	used  int
	spent map[string]int64
	exp   int64
}

// recordedSpend is what one accepted call cost, kept until its mandates expire so that it can be given back.
type recordedSpend struct {
	entries []Consumption
	exp     int64
}

// MemoryMandateStore keeps consumption in memory, for one process.
type MemoryMandateStore struct {
	mu     sync.Mutex
	state  map[string]*mandateState
	spends map[string]recordedSpend // by the identifier of the spend (release.go)
}

func NewMemoryMandateStore() *MemoryMandateStore {
	return &MemoryMandateStore{state: map[string]*mandateState{}}
}

func (s *MemoryMandateStore) Consume(entries []Consumption, now int64) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.consumeLocked(entries, now), nil
}

func (s *MemoryMandateStore) consumeLocked(entries []Consumption, now int64) bool {
	for k, st := range s.state {
		if st.exp < now {
			delete(s.state, k)
		}
	}
	rows := make([]*mandateState, len(entries))
	for i, e := range entries {
		st := s.state[e.JTI]
		if st == nil {
			st = &mandateState{spent: map[string]int64{}, exp: e.Exp}
		}
		rows[i] = st
		if e.Use == "single" && st.used > 0 {
			return false
		}
		if e.Use == "budget" && e.Max != nil && st.spent[e.Intent]+e.Amount > *e.Max {
			return false
		}
	}
	for i, e := range entries {
		st := rows[i]
		st.used++
		if e.Use == "budget" && e.Max != nil {
			st.spent[e.Intent] += e.Amount
		}
		s.state[e.JTI] = st
	}
	return true
}

// ToolConfig of a relying party that verifies MCP tool calls in full.
type ToolConfig struct {
	Config                                                         // origin, trust anchors, revocation, clock
	PrincipalIssuers []string                                      // DIDs of the services whose principal proofs are accepted
	Policy           map[string]Rule                               // by intent, "*" as fallback (7.2)
	Classify         func(tool string, args map[string]any) Action // how the relying party qualifies a tool call (5.4 b)
	// ClassifyRequest is how the relying party qualifies an HTTP request (5.4 b), for VerifyRequest. One of Classify and
	// ClassifyRequest is required; a binding whose function is absent refuses everything.
	ClassifyRequest func(r Request) Action
	ReceiptSeed     []byte       // 32 octets: the key that signs receipts (8.3); none, no receipts
	ReceiptOnRefuse bool         // also receipt refusals (default false: an exhaustion vector)
	Mandates        MandateStore // default: in memory
	Held            HeldStore    // values an agent may send by digest; default: in memory
}

// Decision of clause 8.2 for one tool call.
type Decision struct {
	Decision   string         `json:"decision"` // accept, accept-with-limits, confirm, refuse
	Level      int            `json:"level"`
	Reason     string         `json:"reason,omitempty"` // for the relying party's logs only; never sent to the agent
	Required   *int           `json:"required"`
	Intent     string         `json:"intent,omitempty"`
	Agent      string         `json:"agent,omitempty"`
	Operator   string         `json:"operator,omitempty"`
	Identified bool           `json:"identified"`
	Via        string         `json:"via,omitempty"`
	Receipt    string         `json:"receipt,omitempty"`
	Limits     map[string]any `json:"limits,omitempty"`
	Detail     string         `json:"detail,omitempty"`
	// Inline: the members to send inline, when the refusal is for a digest this relying party does not hold. Unlike
	// Reason it may be relayed to the agent: it names what to resend, not which verification failed.
	Inline []string `json:"inline,omitempty"`
	// spent is what accepting the call consumed, kept so that it can be given back if the action is known not to have
	// taken place (ToolVerifier.Release). Nil when nothing was spent.
	spent *spending
}

// ToolVerifier verifies MCP tool calls. Build one per relying party and keep it: it remembers nonces, operator bundles
// and spent mandates.
type ToolVerifier struct {
	*Verifier
	tc         ToolConfig
	issuers    map[string]bool
	receiptKey ed25519.PrivateKey
	receiptDID string
	receiptKID string
}

// NewToolVerifier checks the configuration and returns a verifier.
func NewToolVerifier(tc ToolConfig) (*ToolVerifier, error) {
	if tc.Classify == nil && tc.ClassifyRequest == nil {
		return nil, errors.New("classify is required: the relying party qualifies each action itself (5.4 b)")
	}
	v, err := NewVerifier(tc.Config)
	if err != nil {
		return nil, err
	}
	if tc.Mandates == nil {
		tc.Mandates = NewMemoryMandateStore()
	}
	if tc.Held == nil {
		tc.Held = NewMemoryHeldStore()
	}
	t := &ToolVerifier{Verifier: v, tc: tc, issuers: map[string]bool{}}
	for _, i := range tc.PrincipalIssuers {
		t.issuers[i] = true
	}
	if tc.ReceiptSeed != nil {
		if len(tc.ReceiptSeed) != ed25519.SeedSize {
			return nil, errors.New("the receipt seed must be 32 octets")
		}
		t.receiptKey = ed25519.NewKeyFromSeed(tc.ReceiptSeed)
		t.receiptDID = DIDFromPublic(t.receiptKey.Public().(ed25519.PublicKey))
		t.receiptKID = t.receiptDID + "#" + strings.TrimPrefix(t.receiptDID, "did:key:")
	}
	return t, nil
}

// ReceiptDID is the identifier receipts are signed under, or "" when no receipt key is configured.
func (t *ToolVerifier) ReceiptDID() string { return t.receiptDID }

// DIDFromPublic is the did:key of an Ed25519 public key.
func DIDFromPublic(k ed25519.PublicKey) string {
	return "did:key:z" + base58Encode(append([]byte{0xed, 0x01}, k...))
}

func base58Encode(b []byte) string {
	n := new(big.Int).SetBytes(b)
	var out []byte
	mod, base := new(big.Int), big.NewInt(58)
	for n.Sign() > 0 {
		n.DivMod(n, base, mod)
		out = append(out, b58Alphabet[mod.Int64()])
	}
	for _, c := range b {
		if c != 0 {
			break
		}
		out = append(out, '1')
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return string(out)
}

// ArgumentsDigest is base64url(SHA-256(JCS(arguments))), with {} for absent arguments (Annex G).
func ArgumentsDigest(args any) (string, error) {
	if args == nil {
		args = map[string]any{}
	}
	c, err := Canonicalize(args)
	if err != nil {
		return "", err
	}
	h := sha256.Sum256(c)
	return base64.RawURLEncoding.EncodeToString(h[:]), nil
}

// MCPSigningInput is the exact octets an agent signs: the JCS of method, tool, audience and every member of agentTrust
// except the signature (Annex G).
func MCPSigningInput(tool, audience string, agentTrust map[string]any) ([]byte, error) {
	o := map[string]any{"method": mcpMethod, "tool": tool, "audience": audience}
	for k, v := range agentTrust {
		if k != "signature" {
			o[k] = v
		}
	}
	return Canonicalize(o)
}

// integer reads a JSON number that is an integer, as ECMAScript's Number.isInteger does.
func integer(v any) (int64, bool) {
	var f float64
	switch x := v.(type) {
	case json.Number:
		var err error
		if f, err = strconv.ParseFloat(string(x), 64); err != nil {
			return 0, false
		}
	case float64:
		f = x
	default:
		return 0, false
	}
	if math.IsInf(f, 0) || math.IsNaN(f) || f != math.Trunc(f) || math.Abs(f) > 1<<62 {
		return 0, false
	}
	return int64(f), true
}

func nonEmpty(v any) (string, bool) {
	s, ok := v.(string)
	return s, ok && s != ""
}

type toolCtx struct {
	claimed, level int
	agent, op, via string
	identified     bool
	provenance     []string
	requestDigest  string
	consumption    []Consumption
}

type members struct {
	version, agentID, operator, principal, mandate, intent string
	hasIntent                                              bool
	opDigest, mandateDigest, principalDigest               []byte
	level                                                  any
	provenance                                             []string
}

// VerifyToolCall decides on a JSON-RPC "tools/call" request, given as DecodeJSON returns it. When the decision carries a
// receipt, the server returns it in result._meta.agentTrustReceipt.
func (t *ToolVerifier) VerifyToolCall(message any) Decision {
	now := t.cfg.Now()
	ctx := &toolCtx{}
	action := Action{}
	err := func() error {
		msg, _ := message.(map[string]any)
		params, _ := msg["params"].(map[string]any)
		if msg == nil || msg["method"] != mcpMethod || params == nil {
			return refuse("malformed", "not a tools/call request")
		}
		name, okName := nonEmpty(params["name"])
		rawArgs, hasArgs := params["arguments"]
		args, okArgs := rawArgs.(map[string]any)
		if !okName || (hasArgs && !okArgs) {
			return refuse("malformed", "tool name or arguments")
		}
		if args == nil {
			args = map[string]any{}
		}
		if t.tc.Classify == nil {
			// Without it the action would have no intent, and the fallback rule of the policy would decide for every call.
			return refuse("no-policy", "Classify is not configured")
		}
		action = t.tc.Classify(name, args)
		return t.checkMCP(msg, params, name, rawArgs, hasArgs, now, action, ctx)
	}()
	return t.decide(ctx, action, err, now)
}

func (t *ToolVerifier) checkMCP(msg, params map[string]any, name string, rawArgs any, hasArgs bool, now int64, action Action, ctx *toolCtx) error {
	meta, _ := params["_meta"].(map[string]any)
	at, ok := meta["agentTrust"].(map[string]any)
	if !ok {
		return nil // no ATL members: an anonymous call, level L0
	}
	ctx.via = "atl-mcp"
	if n, err := jsLength(at); err != nil || n > maxHeader {
		return refuse("too-large", "")
	}
	str := func(k string) (string, bool, error) {
		v, present := at[k]
		if !present {
			return "", false, nil
		}
		s, ok := nonEmpty(v)
		if !ok {
			return "", false, refuse("malformed", "member "+k+" has the wrong type")
		}
		return s, true, nil
	}
	b64 := func(k string, size int) ([]byte, error) {
		s, present, err := str(k)
		if err != nil || !present {
			return nil, err
		}
		if !reB64URL(s) {
			return nil, refuse("malformed", "member "+k+" is not base64url")
		}
		b, err := base64.RawURLEncoding.DecodeString(s)
		if err != nil || (size > 0 && len(b) != size) {
			return nil, refuse("malformed", "member "+k+" has the wrong length")
		}
		return b, nil
	}
	m := members{level: at["trustLevel"]}
	if p, present := at["provenance"]; present {
		list, ok := p.([]any)
		if !ok || len(list) == 0 || len(list) > 16 {
			return refuse("malformed", "member provenance")
		}
		for _, e := range list {
			s, ok := nonEmpty(e)
			if !ok || !reB64URL(s) {
				return refuse("malformed", "member provenance")
			}
			b, err := base64.RawURLEncoding.DecodeString(s)
			if err != nil {
				return refuse("malformed", "member provenance")
			}
			m.provenance = append(m.provenance, base64.StdEncoding.EncodeToString(b))
		}
	}
	var err error
	for _, f := range []struct {
		k string
		p *string
	}{{"atlVersion", &m.version}, {"agentId", &m.agentID}, {"operator", &m.operator}} {
		if *f.p, _, err = str(f.k); err != nil {
			return err
		}
	}
	if m.opDigest, err = b64("operatorDigest", 32); err != nil {
		return err
	}
	if m.principal, _, err = str("principal"); err != nil {
		return err
	}
	if m.mandate, _, err = str("mandate"); err != nil {
		return err
	}
	if m.principalDigest, err = b64("principalDigest", 32); err != nil {
		return err
	}
	if m.mandateDigest, err = b64("mandateDigest", 32); err != nil {
		return err
	}
	if (m.mandate != "" && m.mandateDigest != nil) || (m.principal != "" && m.principalDigest != nil) {
		return refuse("malformed", "a member is given both inline and by digest")
	}
	if m.intent, m.hasIntent, err = str("intent"); err != nil {
		return err
	}
	// The members common to both bindings (6.2)
	level, isInt := integer(m.level)
	if m.version == "" || m.agentID == "" || !isInt || (m.operator == "" && m.opDigest == nil) || (m.operator != "" && m.opDigest != nil) {
		return refuse("malformed", "a required member is absent, or the operator is given twice")
	}
	if m.version != Version {
		return refuse("unsupported-version", m.version)
	}
	if level < 1 || level > 4 {
		return refuse("malformed", "trust-level out of range")
	}
	ctx.claimed, ctx.agent, ctx.provenance = int(level), m.agentID, m.provenance
	rd, err := Canonicalize(map[string]any{"method": msg["method"], "params": params})
	if err != nil {
		return refuse("malformed", err.Error())
	}
	h := sha256.Sum256(rd)
	ctx.requestDigest = base64.StdEncoding.EncodeToString(h[:])
	nonce, ok := nonEmpty(at["nonce"])
	if !ok {
		return refuse("malformed", "nonce required")
	}
	sig, err := b64("signature", 64)
	if err != nil {
		return err
	}
	if sig == nil {
		return refuse("malformed", "signature absent")
	}
	// Step 2 — freshness (6.4)
	created, okC := integer(at["created"])
	expires, okE := integer(at["expires"])
	if !okC || !okE {
		return refuse("malformed", "created and expires must be integers")
	}
	if err := checkFreshness(created, expires, now, maxValidity); err != nil {
		return err
	}
	// Step 3 — signature over the JCS of method, tool, audience and members; the arguments are covered by their digest
	key, err := ResolveDID(m.agentID)
	if err != nil {
		return refuse("unresolvable-agent", err.Error())
	}
	var argsValue any
	if hasArgs {
		argsValue = rawArgs
	}
	want, err := ArgumentsDigest(argsValue)
	if err != nil {
		return refuse("malformed", err.Error())
	}
	if got, _ := at["argumentsDigest"].(string); got != want {
		return refuse("bad-digest", "")
	}
	input, err := MCPSigningInput(name, t.cfg.Origin, at)
	if err != nil {
		return refuse("malformed", err.Error())
	}
	if !ed25519.Verify(key, input, sig) {
		return refuse("bad-signature", "")
	}
	// The nonce is recorded only once the signature has verified, so that forged calls cannot burn nonces.
	if err := t.addNonce(m.agentID+"#mcp", nonce, expires, now); err != nil {
		return err
	}
	return t.afterSignature(m, Thumbprint(key), now, action, ctx)
}

// afterSignature performs steps 4 to 10 once the agent's signature has verified.
func (t *ToolVerifier) afterSignature(m members, jkt string, now int64, action Action, ctx *toolCtx) error {
	// Step 4 — operator, inline or by digest of a bundle already held (5.2)
	bundle := m.operator
	if bundle == "" {
		t.mu.Lock()
		bundle = t.operators[hex.EncodeToString(m.opDigest)]
		t.mu.Unlock()
		if bundle == "" {
			// Another process of this relying party may have seen it inline: ask the store they share.
			var err error
			if bundle, err = t.heldFor(HeldOperator, m.opDigest, now); err != nil {
				return err
			}
			if bundle == "" {
				return refuseInline("operator-unknown", "send the operator attestation inline once", HeldOperator)
			}
		}
	}
	op, err := t.operatorOf(bundle, m.agentID, jkt, now)
	if err != nil {
		return err
	}
	ctx.op = op
	if m.operator != "" {
		t.mu.Lock()
		if len(t.operators) >= 10000 {
			t.operators = map[string]string{}
		}
		h := sha256.Sum256([]byte(bundle))
		_, known := t.operators[hex.EncodeToString(h[:])]
		t.operators[hex.EncodeToString(h[:])] = bundle
		t.mu.Unlock()
		if !known {
			// Kept for a day for the other processes; it is verified again, dates included, each time it is used.
			t.hold(HeldOperator, bundle, now+86400, now)
		}
	}
	ctx.identified = true
	// Step 5 — revocation (5.2)
	if t.cfg.Revoked(m.agentID) || t.cfg.Revoked(op) {
		return refuse("revoked", "")
	}
	ctx.level = 1
	// 5.4 b: the action, as the relying party qualifies it, corresponds to the declared intent.
	if m.hasIntent && m.intent != action.Intent {
		return refuse("intent-mismatch", "")
	}
	if ctx.claimed < 2 {
		return nil
	}
	// 5.2: a revocation list older than its stated lifetime, which could not be refreshed, refuses L2 and above.
	if t.cfg.RevocationFresh != nil && !t.cfg.RevocationFresh(now) {
		return refuse("revocation-stale", "the revocation list is older than its stated lifetime")
	}
	// Steps 6 to 8 — mandate, principal, intent (L2 and above)
	if (m.mandate == "" && m.mandateDigest == nil) || (m.principal == "" && m.principalDigest == nil) || m.intent == "" {
		return refuse("malformed", "level 2 and above needs mandate, principal and intent")
	}
	// By digest (proposed for Draft 0.5): the value this relying party already holds. It is then verified below exactly
	// as if it had arrived inline.
	mandateText, principalText := m.mandate, m.principal
	// Both are looked up before refusing, so that the hint names every member to resend and one retry is enough.
	var unknown []string
	if mandateText == "" {
		if mandateText, err = t.heldFor(HeldMandate, m.mandateDigest, now); err != nil {
			return err
		}
		if mandateText == "" {
			unknown = append(unknown, HeldMandate)
		}
	}
	if principalText == "" {
		if principalText, err = t.heldFor(HeldPrincipal, m.principalDigest, now); err != nil {
			return err
		}
		if principalText == "" {
			unknown = append(unknown, HeldPrincipal)
		}
	}
	if len(unknown) > 0 {
		return refuseInline(unknown[0]+"-unknown", "send inline once: "+strings.Join(unknown, ", "), unknown...)
	}
	chain, err := t.mandateChain(mandateText, now, 0)
	if err != nil {
		return err
	}
	// A mandate its principal (or a holder up the chain) has revoked is refused, and so is every mandate derived from it.
	for _, x := range chain {
		if t.cfg.Revoked(MandateRevocationID(x.iss, x.jti)) {
			return refuse("revoked", "mandate revoked")
		}
	}
	md := chain[len(chain)-1]
	if md.sub != m.agentID {
		return refuse("mandate-invalid", "mandate names another agent")
	}
	if md.jkt != jkt {
		return refuse("mandate-invalid", "mandate is bound to another key")
	}
	if md.aud != t.cfg.Origin {
		return refuse("wrong-audience", "")
	}
	proof, err := t.token(principalText, "atl-principal-proof", "principal-invalid")
	if err != nil {
		return err
	}
	pIss, _ := proof["iss"].(string)
	if !t.issuers[pIss] {
		return refuse("principal-invalid", "issuer not accepted")
	}
	if proof["sub"] != md.principal || proof["attr"] != "verified-principal" {
		return refuse("principal-invalid", "proof is not about the principal of the mandate")
	}
	if proof["aud"] != t.cfg.Origin {
		return refuse("principal-invalid", "proof issued for another relying party")
	}
	proofExp, ok := intClaim(proof["exp"])
	if !ok || now > proofExp {
		return refuse("principal-invalid", "proof expired")
	}
	// Both verified for this agent and this relying party: they are kept, until they expire, so that the agent may
	// designate them by digest from now on. What the rest of the call does (its amount, its payee) plays no part.
	if m.mandate != "" {
		exp := chain[0].exp
		for _, c := range chain {
			exp = min(exp, c.exp)
		}
		t.hold(HeldMandate, m.mandate, exp, now)
	}
	if m.principal != "" {
		t.hold(HeldPrincipal, m.principal, proofExp, now)
	}
	entry := md.scopeFor(m.intent)
	if entry == nil {
		return refuse("out-of-scope", "") // 5.4 a
	}
	if entry.max != nil { // 5.4 c
		if action.Amount == nil || *action.Amount < 0 {
			return refuse("limit-unverifiable", "the mandate sets a limit and the action has no amount")
		}
		if action.Currency != entry.currency || *action.Amount > *entry.max {
			return refuse("limit-exceeded", "")
		}
	}
	if entry.payees != nil { // 5.4 c: the payee, as the relying party qualifies it, is one the principal named
		if action.Payee == "" {
			return refuse("limit-unverifiable", "the mandate names payees and the action has none")
		}
		if !slices.Contains(entry.payees, action.Payee) {
			return refuse("payee-not-allowed", "")
		}
	}
	// What accepting this action will consume, on every mandate of the chain (5.3).
	var amount int64
	if action.Amount != nil {
		amount = *action.Amount
	}
	for _, x := range chain {
		c := Consumption{JTI: x.jti, Use: x.use, Intent: m.intent, Amount: amount, Exp: x.exp}
		if s := x.scopeFor(m.intent); s != nil {
			c.Max = s.max
		}
		ctx.consumption = append(ctx.consumption, c)
	}
	ctx.level = min(ctx.claimed, maxLevel)
	return nil
}

func (t *ToolVerifier) token(text, typ, code string) (map[string]any, error) {
	claims, got, err := VerifyToken(text)
	if err != nil {
		return nil, refuse(code, err.Error())
	}
	if got != typ {
		return nil, refuse(code, "token type is "+got)
	}
	return claims, nil
}

type scopeEntry struct {
	intent, currency string
	max              *int64
	payees           []string // nil when the entry names no payee
}

// parsePayees reads a scope entry's payees: 1 to MaxPayees distinct non-empty strings of at most 256 characters.
func parsePayees(v any) ([]string, bool) {
	list, ok := v.([]any)
	if !ok || len(list) == 0 || len(list) > MaxPayees {
		return nil, false
	}
	out := make([]string, 0, len(list))
	for _, x := range list {
		s, ok := x.(string)
		if !ok || s == "" || len(utf16.Encode([]rune(s))) > 256 || slices.Contains(out, s) {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

type mandate struct {
	sub, jkt, aud, jti, use, iss, principal string
	scope                                   []scopeEntry
	nbf, exp, depth                         int64
}

func (m *mandate) scopeFor(intent string) *scopeEntry {
	for i := range m.scope {
		if m.scope[i].intent == intent {
			return &m.scope[i]
		}
	}
	return nil
}

// mandateChain returns the chain from the mandate signed by the principal down to the one presented (5.3).
func (t *ToolVerifier) mandateChain(text string, now int64, n int) ([]*mandate, error) {
	if n >= maxChain {
		return nil, refuse("mandate-invalid", "derivation chain too long")
	}
	c, err := t.token(text, "atl-mandate", "mandate-invalid")
	if err != nil {
		return nil, err
	}
	m := &mandate{}
	var ok bool
	bad := refuse("mandate-invalid", "missing or malformed term")
	cnf, _ := c["cnf"].(map[string]any)
	m.sub, ok = nonEmpty(c["sub"])
	if !ok {
		return nil, bad
	}
	if m.jkt, ok = nonEmpty(cnf["jkt"]); !ok {
		return nil, bad
	}
	if m.aud, ok = nonEmpty(c["aud"]); !ok {
		return nil, bad
	}
	if m.jti, ok = nonEmpty(c["jti"]); !ok {
		return nil, bad
	}
	if m.use, _ = c["use"].(string); useRank[m.use] == 0 && m.use != "single" {
		return nil, bad
	}
	scope, _ := c["scope"].([]any)
	if len(scope) == 0 {
		return nil, bad
	}
	for _, s := range scope {
		so, _ := s.(map[string]any)
		intent, ok := nonEmpty(so["intent"])
		if so == nil || !ok {
			return nil, bad
		}
		for k := range so {
			if !scopeTerms[k] {
				return nil, bad
			}
		}
		e := scopeEntry{intent: intent}
		if p, present := so["payees"]; present {
			if e.payees, ok = parsePayees(p); !ok {
				return nil, bad
			}
		}
		if mx, present := so["maxAmount"]; present && mx != nil {
			v, okI := intClaim(mx)
			cur, okC := nonEmpty(so["currency"])
			if !okI || v < 0 || !okC {
				return nil, bad
			}
			e.max, e.currency = &v, cur
		} else {
			e.currency, _ = so["currency"].(string)
		}
		m.scope = append(m.scope, e)
	}
	var okN, okE bool
	m.nbf, okN = intClaim(c["nbf"])
	m.exp, okE = intClaim(c["exp"])
	if !okN || !okE {
		return nil, bad
	}
	if d, present := c["depth"]; present && d != nil {
		if m.depth, ok = intClaim(d); !ok || m.depth < 0 {
			return nil, bad
		}
	}
	m.iss, _ = c["iss"].(string)
	if now < m.nbf || now > m.exp {
		return nil, refuse("mandate-expired", "")
	}
	parentRaw, hasParent := c["parent"]
	if !hasParent {
		m.principal = m.iss
		return []*mandate{m}, nil
	}
	parentText, _ := parentRaw.(string)
	chain, err := t.mandateChain(parentText, now, n+1)
	if err != nil {
		return nil, err
	}
	parent := chain[len(chain)-1]
	if m.iss != parent.sub {
		return nil, refuse("mandate-invalid", "derived mandate not issued by the holder of its parent")
	}
	if parent.depth <= 0 || m.depth >= parent.depth {
		return nil, refuse("mandate-widened", "sub-delegation depth")
	}
	if m.nbf < parent.nbf || m.exp > parent.exp {
		return nil, refuse("mandate-widened", "validity period")
	}
	if m.aud != parent.aud {
		return nil, refuse("mandate-widened", "audience")
	}
	if useRank[m.use] > useRank[parent.use] {
		return nil, refuse("mandate-widened", "use")
	}
	for _, s := range m.scope {
		p := parent.scopeFor(s.intent)
		if p == nil {
			return nil, refuse("mandate-widened", "intent "+s.intent)
		}
		if p.max != nil && (s.max == nil || *s.max > *p.max || s.currency != p.currency) {
			return nil, refuse("mandate-widened", "limit of "+s.intent)
		}
		if p.payees != nil && (s.payees == nil || slices.ContainsFunc(s.payees, func(x string) bool { return !slices.Contains(p.payees, x) })) {
			return nil, refuse("mandate-widened", "payees of "+s.intent)
		}
	}
	m.principal = parent.principal
	return append(chain, m), nil
}

// decide applies the policy once the verification is done (8.2), consumes the mandate last, and signs the receipt (8.3).
func (t *ToolVerifier) decide(ctx *toolCtx, action Action, err error, now int64) Decision {
	d := Decision{Decision: "refuse", Level: ctx.level, Intent: action.Intent, Agent: ctx.agent, Operator: ctx.op, Identified: ctx.identified, Via: ctx.via}
	rule, ok := t.tc.Policy[action.Intent]
	if !ok {
		rule, ok = t.tc.Policy["*"]
	}
	switch {
	case err != nil:
		var rf *refusal
		if !errors.As(err, &rf) {
			rf = &refusal{code: "malformed", detail: err.Error()}
		}
		d.Level, d.Reason, d.Detail = 0, rf.code, rf.detail
		if !t.cfg.NoInlineHint {
			d.Inline = rf.inline
		}
	case !ok || rule.MinLevel == nil:
		d.Reason = "no-policy"
	case ctx.level < *rule.MinLevel:
		req := *rule.MinLevel
		d.Reason, d.Required = "insufficient-level", &req
	// Everything else passed: only now is the mandate spent, all mandates of the chain or none (5.3).
	case ctx.consumption != nil && !t.spend(ctx.consumption, now, &d):
		// spend has set the reason: the chain no longer covers the action, or the store could not answer
	case rule.Confirm:
		d.Decision = "confirm"
	case rule.Limits != nil:
		d.Decision, d.Limits = "accept-with-limits", rule.Limits
	default:
		d.Decision = "accept"
	}
	if d.Decision == "refuse" {
		d.spent = nil // nothing was spent, or the spend itself was refused
	}
	if t.receiptKey != nil && ctx.claimed >= 2 && ctx.requestDigest != "" && (d.Decision != "refuse" || t.tc.ReceiptOnRefuse) {
		d.Receipt = t.signReceipt(ctx, d, now)
	}
	return d
}

func (t *ToolVerifier) signReceipt(ctx *toolCtx, d Decision, now int64) string {
	enc := func(v any) string {
		b, _ := json.Marshal(v)
		return base64.RawURLEncoding.EncodeToString(b)
	}
	prev := ctx.provenance
	if prev == nil {
		prev = []string{}
	}
	header := struct {
		Alg string `json:"alg"`
		Typ string `json:"typ"`
		Kid string `json:"kid"`
	}{"EdDSA", "atl-receipt+jwt", t.receiptKID}
	claims := struct {
		Request  string   `json:"request"`
		Decision string   `json:"decision"`
		Level    int      `json:"level"`
		Time     int64    `json:"time"`
		Prev     []string `json:"prev"`
		Iss      string   `json:"iss"`
	}{ctx.requestDigest, d.Decision, d.Level, now, prev, t.receiptDID}
	input := enc(header) + "." + enc(claims)
	return input + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(t.receiptKey, []byte(input)))
}

// MCPRefusal is the JSON-RPC answer to a tool call that is not accepted: code -32001, "refused" or
// "confirmation-required", and the required level when that is the cause. It never says which verification failed (8.2).
func MCPRefusal(id any, d Decision) map[string]any {
	e := map[string]any{"code": -32001, "message": "refused"}
	if d.Decision == "confirm" {
		e["message"] = "confirmation-required"
	}
	data := map[string]any{}
	if d.Required != nil {
		data["requiredLevel"] = *d.Required
	}
	if len(d.Inline) > 0 {
		data["inline"] = d.Inline
	}
	if len(data) > 0 {
		e["data"] = data
	}
	return map[string]any{"jsonrpc": "2.0", "id": id, "error": e}
}

// spend consumes the mandate chain. False, with the reason set on d, when the chain does not cover the action or the
// store cannot answer: a shared store that is down refuses the call rather than let a mandate be spent twice.
func (t *ToolVerifier) spend(entries []Consumption, now int64, d *Decision) bool {
	var ok bool
	var err error
	// A store that can give a spend back records this one under an identifier drawn for it (release.go).
	if r, can := t.tc.Mandates.(MandateReleaser); can {
		if id := newSpendID(); id != "" {
			if ok, err = r.ConsumeFor(id, entries, now); ok && err == nil {
				d.spent = &spending{id: id, entries: entries}
			}
		} else {
			ok, err = t.tc.Mandates.Consume(entries, now)
		}
	} else {
		ok, err = t.tc.Mandates.Consume(entries, now)
	}
	if ok && err == nil && d.spent == nil {
		d.spent = &spending{entries: entries} // spent, with no record: it cannot be given back
	}
	if err != nil {
		d.Level, d.Reason, d.Detail = 0, "store-unavailable", err.Error()
		return false
	}
	if !ok {
		d.Level, d.Reason = 0, "mandate-exhausted"
	}
	return ok
}
