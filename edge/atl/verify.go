package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Version of the specification this verifier implements.
const Version = "0.3"

const (
	maxValidity       = 300  // seconds between created and expires when replay is tracked (6.4)
	statelessValidity = 60   // the most a verifier that keeps no nonce may accept (6.4)
	maxSkew           = 60   // tolerance for a creation time in the future (6.4)
	maxHeader         = 8192 // octets of Agent-Trust accepted (6.1)
)

var supportedComponents = map[string]bool{"@method": true, "@target-uri": true, "@authority": true, "content-digest": true, "agent-trust": true, "signature-agent": true, "idempotency-key": true}

// WBAKey is a key registered for the IETF Web Bot Auth drafts, accepted as level L1.
type WBAKey struct {
	Public   ed25519.PublicKey
	Operator string
}

// Config of an edge verifier.
type Config struct {
	Origin       string            // the PUBLIC origin agents address, scheme://host[:port]; never taken from the request
	TrustAnchors []string          // DIDs of the trust anchors accepted
	MinAnchors   int               // distinct accepted anchors an operator needs (default 1)
	StatelessL1  bool              // keep no nonces for safe L1 requests of at most 60 s (6.4)
	Revoked      func(string) bool // answered from a list the operator of the edge holds (5.2)
	WBAKeys      map[string]WBAKey // by JWK thumbprint (the keyid of a Web Bot Auth signature)
	Now          func() int64
	Nonces       NonceStore // default: in memory, for one process; RedisStore when several share the work (6.4)
	// RevocationFresh says whether the revocation list held is within its stated lifetime (5.2). When it returns false,
	// requests at L2 and above are refused. Nil: the list is static configuration, always current.
	RevocationFresh func(now int64) bool
	// NoInlineHint keeps the relying party from saying, in a refusal caused by a digest it does not hold, which members
	// to send inline. Such a refusal then looks like any other, at the price of a blind retry by the agent.
	NoInlineHint bool
}

// NonceStore records the nonces already accepted, until the signature that carried them expires (6.4). Add returns false
// when the pair was already seen. An error means the store could not answer: the request is refused, never let through.
type NonceStore interface {
	Add(keyID, nonce string, expires, now int64) (bool, error)
}

// memoryNonces keeps nonces in this process only.
type memoryNonces struct {
	mu   sync.Mutex
	seen map[string]int64
}

func (m *memoryNonces) Add(keyID, nonce string, expires, now int64) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for k, exp := range m.seen {
		if exp < now-maxSkew {
			delete(m.seen, k)
		}
	}
	k := keyID + "\n" + nonce
	if _, ok := m.seen[k]; ok {
		return false, nil
	}
	m.seen[k] = expires
	return true, nil
}

// Request as the edge sees it. Headers: lower-case names, repeated fields joined with ", ".
type Request struct {
	Method  string
	URL     string // path and query, or an absolute URL
	Headers map[string]string
	Body    []byte
}

// Result of steps 1 to 5. Decision is "pass" or "refuse". A passed request is at Level 0 (no header) or 1.
type Result struct {
	Decision   string `json:"decision"`
	Level      int    `json:"level"`
	Reason     string `json:"reason,omitempty"`
	Claimed    int    `json:"claimed"`
	Identified bool   `json:"identified"`
	Agent      string `json:"agent,omitempty"`
	Operator   string `json:"operator,omitempty"`
	Via        string `json:"via,omitempty"`
	// Inline: the members to send inline, when the refusal is for a digest this relying party does not hold.
	Inline []string `json:"inline,omitempty"`
}

// Verifier performs steps 1 to 5 of clause 8.1. It opens no network connection. Build one and keep it: it remembers
// nonces and the operator attestations already verified.
type Verifier struct {
	cfg       Config
	anchors   map[string]bool
	mu        sync.Mutex
	operators map[string]string
}

// NewVerifier checks the configuration and returns a verifier.
func NewVerifier(cfg Config) (*Verifier, error) {
	u, err := url.Parse(cfg.Origin)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || (u.Path != "" && u.Path != "/") || u.RawQuery != "" {
		return nil, errors.New("origin must be scheme://host[:port] without a path")
	}
	cfg.Origin = strings.TrimSuffix(cfg.Origin, "/")
	if cfg.MinAnchors < 1 {
		cfg.MinAnchors = 1
	}
	if cfg.Revoked == nil {
		cfg.Revoked = func(string) bool { return false }
	}
	if cfg.Now == nil {
		cfg.Now = func() int64 { return time.Now().Unix() }
	}
	anchors := map[string]bool{}
	for _, a := range cfg.TrustAnchors {
		anchors[a] = true
	}
	if cfg.Nonces == nil {
		cfg.Nonces = &memoryNonces{seen: map[string]int64{}}
	}
	return &Verifier{cfg: cfg, anchors: anchors, operators: map[string]string{}}, nil
}

// inline names the members designated by digest that this relying party does not hold: see InlineHeader.
type refusal struct {
	code, detail string
	inline       []string
}

func (r *refusal) Error() string       { return r.code + ": " + r.detail }
func refuse(code, detail string) error { return &refusal{code: code, detail: detail} }
func refuseInline(code, detail string, inline ...string) error {
	return &refusal{code: code, detail: detail, inline: inline}
}

// InlineHeader is the response field in which a relying party may say, when it refuses a request because it does not
// hold a value designated by digest, which members to send inline: a list among "operator", "mandate" and "principal"
// (proposed for Draft 0.5, spec/proposals/0.5-by-digest.md). Over MCP the same list is `inline` in the data of the
// JSON-RPC error. It says what the relying party holds, and nothing about the request.
const InlineHeader = "Agent-Trust-Inline"

// LearnOperator makes an operator bundle known in advance, so that agents may send its digest from their first request.
func (v *Verifier) LearnOperator(bundle string) {
	h := sha256.Sum256([]byte(bundle))
	v.mu.Lock()
	v.operators[hex.EncodeToString(h[:])] = bundle
	v.mu.Unlock()
}

// addNonce records a nonce: nil when it is new, a refusal when it is a replay or when the store cannot answer.
func (v *Verifier) addNonce(keyID, nonce string, expires, now int64) error {
	fresh, err := v.cfg.Nonces.Add(keyID, nonce, expires, now)
	if err != nil {
		return refuse("store-unavailable", err.Error())
	}
	if !fresh {
		return refuse("replay", "")
	}
	return nil
}

// Verify performs steps 1 to 5. A request with no header passes at L0. A header that does not verify is refused, never
// passed as L0 (7.3).
func (v *Verifier) Verify(r Request) Result {
	res := Result{}
	var err error
	if _, ok := r.Headers["agent-trust"]; ok {
		res.Via = "atl"
		err = v.checkATL(r, &res)
	} else if _, ok := r.Headers["signature-agent"]; ok && len(v.cfg.WBAKeys) > 0 {
		err = v.checkWebBotAuth(r, &res)
	}
	if err != nil {
		var rf *refusal
		if !errors.As(err, &rf) {
			rf = &refusal{code: "malformed", detail: err.Error()}
		}
		res.Decision, res.Level, res.Reason = "refuse", 0, rf.code
		if !v.cfg.NoInlineHint {
			res.Inline = rf.inline
		}
		return res
	}
	res.Decision = "pass"
	return res
}

type sigInput struct {
	member     *Member
	sig        []byte
	components []string
	created    int64
	expires    int64
	nonce      string
	keyID      string
}

func (v *Verifier) parseSignature(h map[string]string, tag string, body []byte) (*sigInput, error) {
	inputs, err1 := ParseDictionary(h["signature-input"], false)
	sigs, err2 := ParseDictionary(h["signature"], false)
	if err1 != nil || err2 != nil {
		return nil, refuse("malformed", "signature fields")
	}
	var label string
	var input *Member
	for _, k := range inputs.Keys {
		m := inputs.Members[k]
		if t, _ := m.Params["tag"].(string); m.IsList && t == tag {
			label, input = k, m
			break
		}
	}
	if input == nil {
		return nil, refuse("malformed", `no signature with tag "`+tag+`"`)
	}
	sm := sigs.Members[label]
	if sm == nil || sm.IsList {
		return nil, refuse("malformed", "signature value absent")
	}
	sig, ok := sm.Value.([]byte)
	if !ok {
		return nil, refuse("malformed", "signature value absent")
	}
	s := &sigInput{member: input, sig: sig}
	seen := map[string]bool{}
	for _, it := range input.Items {
		c, ok := it.Value.(string)
		if !ok || !supportedComponents[c] || seen[c] {
			return nil, refuse("malformed", "unsupported or repeated covered component")
		}
		seen[c] = true
		s.components = append(s.components, c)
	}
	if len(body) > 0 && !seen["content-digest"] {
		return nil, refuse("not-covered", "content-digest")
	}
	var okC, okE bool
	s.created, okC = input.Params["created"].(int64)
	s.expires, okE = input.Params["expires"].(int64)
	s.keyID, _ = input.Params["keyid"].(string)
	if !okC || !okE || s.keyID == "" {
		return nil, refuse("malformed", "signature parameters")
	}
	if alg, present := input.Params["alg"]; present && alg != "ed25519" {
		return nil, refuse("unsupported-algorithm", "")
	}
	s.nonce, _ = input.Params["nonce"].(string)
	return s, nil
}

func checkFreshness(created, expires, now, max int64) error {
	if expires <= created || expires-created > max {
		return refuse("stale", "validity interval")
	}
	if now > expires {
		return refuse("stale", "expired")
	}
	if created > now+maxSkew {
		return refuse("stale", "created in the future")
	}
	return nil
}

// ContentDigest is the Content-Digest value of a body (RFC 9530, SHA-256).
func ContentDigest(body []byte) string {
	h := sha256.Sum256(body)
	return "sha-256=:" + base64.StdEncoding.EncodeToString(h[:]) + ":"
}

func authority(target string) string {
	u, err := url.Parse(target)
	if err != nil {
		return ""
	}
	host, port := strings.ToLower(u.Hostname()), u.Port()
	if port == "" || (u.Scheme == "https" && port == "443") || (u.Scheme == "http" && port == "80") {
		return host
	}
	return host + ":" + port
}

// SignatureBase is the signature base of RFC 9421 section 2.5.
func SignatureBase(method, target string, h map[string]string, components []string, paramsRaw string) (string, error) {
	var b strings.Builder
	for _, c := range components {
		switch {
		case c == "@method":
			b.WriteString(`"@method": ` + strings.ToUpper(method))
		case c == "@target-uri":
			b.WriteString(`"@target-uri": ` + target)
		case c == "@authority":
			b.WriteString(`"@authority": ` + authority(target))
		case strings.HasPrefix(c, "@"):
			return "", errors.New("unsupported derived component " + c)
		default:
			val, ok := h[c]
			if !ok {
				return "", errors.New(`covered field "` + c + `" is absent from the message`)
			}
			b.WriteString(`"` + c + `": ` + val)
		}
		b.WriteString("\n")
	}
	b.WriteString(`"@signature-params": ` + paramsRaw)
	return b.String(), nil
}

func (v *Verifier) checkSignature(r Request, s *sigInput, key ed25519.PublicKey) error {
	for _, c := range s.components {
		if c == "content-digest" && r.Headers["content-digest"] != ContentDigest(r.Body) {
			return refuse("bad-digest", "")
		}
	}
	target := r.URL
	if strings.HasPrefix(target, "/") {
		target = v.cfg.Origin + target
	}
	o := v.cfg.Origin
	if target != o && !strings.HasPrefix(target, o+"/") && !strings.HasPrefix(target, o+"?") {
		return refuse("wrong-target", "")
	}
	base, err := SignatureBase(r.Method, target, r.Headers, s.components, s.member.Raw)
	if err != nil {
		return refuse("malformed", err.Error())
	}
	if !ed25519.Verify(key, []byte(base), s.sig) {
		return refuse("bad-signature", "")
	}
	return nil
}

// httpChecked is what steps 1 to 3 establish for a request that carries the Agent-Trust field (6.1 to 6.4): its members,
// the thumbprint of the key that signed, and the digest a receipt will name. claimed and agent are set as soon as the
// members are well formed, so that a refusal at a later step still says who claimed what.
type httpChecked struct {
	m             members
	jkt           string
	claimed       int
	agent         string
	requestDigest string
}

// stepsOneToThree parses the Agent-Trust field and verifies the freshness and the signature of the request. The edge
// (Verifier.Verify) and the full verification (ToolVerifier.VerifyRequest) both start here.
func (v *Verifier) stepsOneToThree(r Request, now int64, c *httpChecked) error {
	// Step 1 — syntax, size and version (6.1, 6.2)
	if len(r.Headers["agent-trust"]) > maxHeader {
		return refuse("too-large", "")
	}
	d, err := ParseDictionary(r.Headers["agent-trust"], true)
	if err != nil {
		return refuse("malformed", err.Error())
	}
	get := func(name, kind string) (any, error) {
		m, ok := d.Members[name]
		if !ok {
			return nil, nil
		}
		bad := refuse("malformed", "member "+name+" has the wrong type")
		if kind == "byteslist" {
			if !m.IsList || len(m.Items) == 0 || len(m.Items) > 16 {
				return nil, bad
			}
			for _, it := range m.Items {
				if _, ok := it.Value.([]byte); !ok {
					return nil, bad
				}
			}
			return m.Items, nil
		}
		if m.IsList {
			return nil, bad
		}
		switch kind {
		case "string":
			if s, ok := m.Value.(string); ok && s != "" {
				return s, nil
			}
		case "int":
			if n, ok := m.Value.(int64); ok {
				return n, nil
			}
		case "bytes":
			if b, ok := m.Value.([]byte); ok {
				if b == nil {
					b = []byte{}
				}
				return b, nil
			}
		case "token":
			if t, ok := m.Value.(Token); ok && t != "" {
				return string(t), nil
			}
		}
		return nil, bad
	}
	vals := map[string]any{}
	for _, f := range [][2]string{{"atl-version", "string"}, {"agent-id", "string"}, {"trust-level", "int"}, {"operator", "string"}, {"operator-digest", "bytes"}, {"principal", "string"}, {"mandate", "string"}, {"intent", "token"}, {"principal-digest", "bytes"}, {"mandate-digest", "bytes"}, {"provenance", "byteslist"}} {
		x, err := get(f[0], f[1])
		if err != nil {
			return err
		}
		if x != nil {
			vals[f[0]] = x
		}
	}
	m := &c.m
	m.version, _ = vals["atl-version"].(string)
	m.agentID, _ = vals["agent-id"].(string)
	level, hasLevel := vals["trust-level"].(int64)
	var hasOp, hasDigest bool
	m.operator, hasOp = vals["operator"].(string)
	m.opDigest, hasDigest = vals["operator-digest"].([]byte)
	m.principal, _ = vals["principal"].(string)
	m.mandate, _ = vals["mandate"].(string)
	m.principalDigest, _ = vals["principal-digest"].([]byte)
	m.mandateDigest, _ = vals["mandate-digest"].([]byte)
	m.intent, m.hasIntent = vals["intent"].(string)
	if items, ok := vals["provenance"].([]Item); ok {
		for _, it := range items {
			m.provenance = append(m.provenance, base64.StdEncoding.EncodeToString(it.Value.([]byte)))
		}
	}
	if m.version == "" || m.agentID == "" || !hasLevel || hasOp == hasDigest {
		return refuse("malformed", "a required member is absent, or the operator is given twice")
	}
	if (m.mandate != "" && m.mandateDigest != nil) || (m.principal != "" && m.principalDigest != nil) {
		return refuse("malformed", "a member is given both inline and by digest")
	}
	for _, dg := range [][]byte{m.mandateDigest, m.principalDigest} {
		if dg != nil && len(dg) != sha256.Size {
			return refuse("malformed", "a digest is not a SHA-256 digest")
		}
	}
	if m.version != Version {
		return refuse("unsupported-version", m.version)
	}
	if level < 1 || level > 4 {
		return refuse("malformed", "trust-level out of range")
	}
	m.level = level
	c.claimed, c.agent = int(level), m.agentID
	// What a receipt names (8.3): the three fields that make the request this agent signed.
	rd := sha256.Sum256([]byte(r.Headers["agent-trust"] + "\n" + r.Headers["signature-input"] + "\n" + r.Headers["signature"]))
	c.requestDigest = base64.StdEncoding.EncodeToString(rd[:])

	s, err := v.parseSignature(r.Headers, "atl", r.Body)
	if err != nil {
		return err
	}
	covered := map[string]bool{}
	for _, comp := range s.components {
		covered[comp] = true
	}
	for _, comp := range []string{"@method", "@target-uri", "agent-trust"} {
		if !covered[comp] {
			return refuse("not-covered", comp)
		}
	}
	method := strings.ToUpper(r.Method)
	stateless := v.cfg.StatelessL1 && level == 1 && (method == "GET" || method == "HEAD")
	if !stateless && s.nonce == "" {
		return refuse("malformed", "nonce required")
	}
	// Step 2 — freshness
	max := int64(maxValidity)
	if stateless {
		max = statelessValidity
	}
	if err := checkFreshness(s.created, s.expires, now, max); err != nil {
		return err
	}
	// Step 3 — signature
	if kd, _, _ := strings.Cut(s.keyID, "#"); kd != m.agentID {
		return refuse("bad-signature", "keyid is not a verification method of the agent")
	}
	key, err := ResolveDID(s.keyID)
	if err != nil {
		return refuse("unresolvable-agent", err.Error())
	}
	if err := v.checkSignature(r, s, key); err != nil {
		return err
	}
	// The nonce is recorded only once the signature has verified, so that forged requests cannot burn nonces.
	if !stateless {
		if err := v.addNonce(s.keyID, s.nonce, s.expires, now); err != nil {
			return err
		}
	}
	c.jkt = Thumbprint(key)
	return nil
}

func (v *Verifier) checkATL(r Request, res *Result) error {
	now := v.cfg.Now()
	c := &httpChecked{}
	err := v.stepsOneToThree(r, now, c)
	res.Claimed, res.Agent = c.claimed, c.agent
	if err != nil {
		return err
	}
	agentID, operator, hasOp := c.m.agentID, c.m.operator, c.m.operator != ""
	// Step 4 — operator, inline or by digest of a bundle already held
	if !hasOp {
		v.mu.Lock()
		operator = v.operators[hex.EncodeToString(c.m.opDigest)]
		v.mu.Unlock()
		if operator == "" {
			return refuseInline("operator-unknown", "send the operator attestation inline once", HeldOperator)
		}
	}
	op, err := v.operatorOf(operator, agentID, c.jkt, now)
	if err != nil {
		return err
	}
	if hasOp {
		v.mu.Lock()
		if len(v.operators) >= 10000 {
			v.operators = map[string]string{}
		}
		h := sha256.Sum256([]byte(operator))
		v.operators[hex.EncodeToString(h[:])] = operator
		v.mu.Unlock()
	}
	res.Operator, res.Identified = op, true
	// Step 5 — revocation
	if v.cfg.Revoked(agentID) || v.cfg.Revoked(op) {
		return refuse("revoked", "")
	}
	res.Level = 1
	return nil
}

func (v *Verifier) operatorOf(bundle, agentID, jkt string, now int64) (string, error) {
	parts := strings.Split(bundle, "~")
	att, typ, err := VerifyToken(parts[0])
	if err != nil || typ != "atl-operator-attestation" {
		return "", refuse("operator-invalid", "operator attestation")
	}
	if att["sub"] != agentID {
		return "", refuse("operator-invalid", "attestation is for another agent")
	}
	cnf, _ := att["cnf"].(map[string]any)
	if cnf == nil || cnf["jkt"] != jkt {
		return "", refuse("operator-invalid", "attestation is for another key")
	}
	if exp, ok := intClaim(att["exp"]); !ok || now > exp {
		return "", refuse("operator-invalid", "attestation expired")
	}
	iss, _ := att["iss"].(string)
	accepted := map[string]bool{}
	rest := parts[1:]
	if len(rest) > 16 {
		rest = rest[:16]
	}
	for _, a := range rest {
		p, t, err := VerifyToken(a)
		if err != nil || t != "atl-anchor-attestation" {
			continue
		}
		pIss, _ := p["iss"].(string)
		exp, ok := intClaim(p["exp"])
		if p["sub"] == iss && pIss != iss && v.anchors[pIss] && ok && now <= exp {
			accepted[pIss] = true
		}
	}
	if len(accepted) < v.cfg.MinAnchors {
		return "", refuse("untrusted-operator", "")
	}
	return iss, nil
}

func (v *Verifier) checkWebBotAuth(r Request, res *Result) error {
	now := v.cfg.Now()
	s, err := v.parseSignature(r.Headers, "web-bot-auth", r.Body)
	if err != nil {
		return err
	}
	covered := map[string]bool{}
	for _, c := range s.components {
		covered[c] = true
	}
	if !covered["@authority"] {
		return refuse("not-covered", "@authority")
	}
	if !covered["signature-agent"] {
		return refuse("not-covered", "signature-agent")
	}
	if err := checkFreshness(s.created, s.expires, now, maxValidity); err != nil {
		return err
	}
	entry, ok := v.cfg.WBAKeys[s.keyID]
	if !ok {
		return refuse("untrusted-operator", "key not registered")
	}
	if err := v.checkSignature(r, s, entry.Public); err != nil {
		return err
	}
	if s.nonce != "" {
		if err := v.addNonce(s.keyID, s.nonce, s.expires, now); err != nil {
			return err
		}
	}
	res.Agent, res.Operator, res.Identified = r.Headers["signature-agent"], entry.Operator, true
	if v.cfg.Revoked(res.Agent) || v.cfg.Revoked(res.Operator) {
		return refuse("revoked", "")
	}
	res.Claimed, res.Level, res.Via = 1, 1, "web-bot-auth"
	return nil
}
