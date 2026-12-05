import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicKey } from 'node:crypto';
import { createVerifier, OUTCOMES, releasesOn } from '../verifier/index.js';
import { buildVectors, annotate, buildMcpVectors, buildJcsVectors, buildReleaseVectors, buildByDigestVectors, buildMandateRevocationVectors } from '../tools/make-vectors.js';
import { canonicalize } from '../core/jcs.js';

const load = (n) => JSON.parse(readFileSync(new URL('../../test-vectors/' + n, import.meta.url), 'utf8'));
const file = load('vectors.json'), mcpFile = load('mcp-vectors.json'), jcsFile = load('jcs-vectors.json');

test('the vector files are the ones the generator produces', async () => {
  assert.deepEqual(file, JSON.parse(JSON.stringify(await annotate(buildVectors()))));
  assert.deepEqual(mcpFile, JSON.parse(JSON.stringify(buildMcpVectors())));
  assert.deepEqual(jcsFile, JSON.parse(JSON.stringify(buildJcsVectors())));
});

test('edge expectations: a header that verifies passes at L1 even when the full check refuses it later, and a bad one never passes', () => {
  const passes = file.vectors.filter((v) => v.expectEdge.decision === 'pass');
  assert.ok(passes.some((v) => v.expect.reason === 'limit-exceeded' && v.expectEdge.level === 1), 'mandate problems are for the application');
  assert.ok(file.vectors.filter((v) => v.expect.reason === 'bad-signature').every((v) => v.expectEdge.decision === 'refuse'));
  assert.ok(file.vectors.filter((v) => !('agent-trust' in v.request.headers) && !('signature-agent' in v.request.headers)).every((v) => v.expectEdge.decision === 'pass' && v.expectEdge.level === 0));
  assert.ok(file.vectors.some((v) => v.checks.signatureValid === true) && file.vectors.some((v) => v.checks.signatureValid === false) && file.vectors.some((v) => v.checks.contentDigestValid === false), 'control: each raw check has both values');
});

test('the vector file is not empty and covers every decision', () => {
  assert.ok(file.vectors.length >= 40);
  assert.deepEqual([...new Set(file.vectors.map((v) => v.expect.decision))].sort(), ['accept', 'accept-with-limits', 'confirm', 'refuse']);
});

const { webBotAuthKeys, ...relyingParty } = file.relyingParty;
const webBotAuth = { resolveKey: (keyid) => (webBotAuthKeys[keyid] ? { publicKey: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: webBotAuthKeys[keyid].x }, format: 'jwk' }), operator: webBotAuthKeys[keyid].operator } : null) };

for (const v of file.vectors) {
  test(`vector ${v.name}: ${v.about}`, async () => {
    // The verifier is built from the published file alone: no key and no helper of the generator.
    const verifier = createVerifier({ ...relyingParty, webBotAuth, now: () => file.now, classify: () => v.action });
    const r = await verifier.verify(v.request);
    assert.deepEqual({ decision: r.decision, level: r.level, reason: r.reason, required: r.required }, v.expect, r.detail);
  });
}

for (const v of mcpFile.vectors) {
  test(`MCP vector ${v.name}: ${v.about}`, async () => {
    const verifier = createVerifier({ ...mcpFile.relyingParty, now: () => mcpFile.now, classify: () => v.action });
    const r = await verifier.verifyToolCall(v.message);
    assert.deepEqual({ decision: r.decision, level: r.level, reason: r.reason, required: r.required }, v.expect, r.detail);
  });
}

test('JCS: every case canonicalizes as recorded, in UTF-16 order, and non-finite numbers are refused', () => {
  assert.ok(jcsFile.vectors.length >= 10);
  for (const v of jcsFile.vectors) assert.equal(canonicalize(JSON.parse(v.input)), v.canonical, v.input);
  const keys = jcsFile.vectors.find((v) => v.canonical.includes('"a":3')).canonical;
  assert.ok(keys.indexOf('\u{1F600}') < keys.indexOf('\uE000'), 'the emoji (D83D...) sorts before U+E000');
  assert.throws(() => canonicalize({ x: Infinity }));
});

// ---------------------------------------------------------------- release vectors (proposed for Draft 0.5)

const releaseFile = load('release-vectors.json');

test('the release vector file is the one the generator produces, and its outcome table is the implementation\'s', () => {
  assert.deepEqual(releaseFile, JSON.parse(JSON.stringify(buildReleaseVectors())));
  assert.deepEqual(releaseFile.outcomes, { ...OUTCOMES });
  const steps = releaseFile.sequences.flatMap((q) => q.steps);
  assert.ok(releaseFile.sequences.length >= 8 && steps.length >= 20, 'control: the file is not empty');
  // Control: the file exercises a release, a non-release for each outcome that keeps the spend, a replay and a repeat.
  assert.ok(steps.some((x) => x.expect.released === true) && steps.some((x) => x.outcome === 'timeout') && steps.some((x) => x.outcome === 'unknown-error'));
  assert.ok(steps.some((x) => x.expect.reason === 'replay') && steps.some((x) => 'releaseAgain' in x) && steps.some((x) => x.expect.decision === 'confirm'));
});

for (const q of releaseFile.sequences) {
  test(`release sequence ${q.name}: ${q.about}`, async () => {
    let action = null;
    const verifier = createVerifier({ ...releaseFile.relyingParty, now: () => releaseFile.now, classify: () => action });
    const results = [];
    for (const [i, x] of q.steps.entries()) {
      if ('releaseAgain' in x) {
        assert.equal(await verifier.release(results[x.releaseAgain]), x.expect.released, `step ${i}: ${x.about}`);
        results.push(null);
        continue;
      }
      action = x.action;
      const r = await verifier.verifyToolCall(x.message);
      results.push(r);
      assert.deepEqual({ decision: r.decision, level: r.level, reason: r.reason }, { decision: x.expect.decision, level: x.expect.level, reason: x.expect.reason }, `step ${i}: ${x.about} ${r.detail ?? ''}`);
      const released = r.decision !== 'refuse' && releasesOn(x.outcome) ? await verifier.release(r) : false;
      assert.equal(released, x.expect.released, `step ${i}: ${x.about}`);
    }
  });
}

// ---------------------------------------------------------------- by-digest vectors (proposed for Draft 0.5)

const digestFile = load('by-digest-vectors.json');

test('the by-digest vector file is the one the generator produces, and it is not empty', () => {
  assert.deepEqual(digestFile, JSON.parse(JSON.stringify(buildByDigestVectors())));
  const steps = digestFile.sequences.flatMap((q) => q.steps);
  assert.ok(digestFile.sequences.length >= 8 && steps.length >= 17);
  // Control: the file has digests that are accepted, each kind of "unknown", and both bindings.
  const reasons = new Set(steps.map((x) => x.expect.reason));
  assert.ok(reasons.has('mandate-unknown') && reasons.has('principal-unknown') && reasons.has('mandate-invalid') && reasons.has('malformed') && reasons.has('mandate-exhausted'));
  assert.ok(steps.some((x) => x.expect.decision === 'accept' && x.message?.params._meta.agentTrust.mandateDigest) && steps.some((x) => x.expect.decision === 'accept' && /mandate-digest=/.test(x.request?.headers['agent-trust'] ?? '')));
  assert.ok(digestFile.agentTrustOctets.byDigest * 5 < digestFile.agentTrustOctets.inline, JSON.stringify(digestFile.agentTrustOctets));
});

for (const q of digestFile.sequences) {
  test(`by-digest sequence ${q.name} (${q.binding}): ${q.about}`, async () => {
    let action = null;
    const verifier = createVerifier({ ...digestFile.relyingParty, now: () => digestFile.now, classify: () => action });
    for (const [i, x] of q.steps.entries()) {
      action = x.action;
      const r = x.message ? await verifier.verifyToolCall(x.message) : await verifier.verify(x.request);
      assert.deepEqual({ decision: r.decision, level: r.level, reason: r.reason, inline: r.inline }, x.expect, `step ${i}: ${x.about} ${r.detail ?? ''}`);
    }
  });
}

const revFile = load('mandate-revocation-vectors.json');
test('mandate revocation vectors (proposed for Draft 0.5): the file is the generated one, and the verifier gives each expected decision', async () => {
  assert.deepEqual(revFile, JSON.parse(JSON.stringify(buildMandateRevocationVectors())));
  const revoked = new Set(revFile.relyingParty.revoked);
  const outcomes = new Set();
  for (const v of revFile.vectors) {
    // A fresh verifier for each vector, holding the relying party's list.
    const verifier = createVerifier({ ...revFile.relyingParty, now: () => revFile.now, classify: () => v.action, isRevoked: async (id) => revoked.has(id) });
    const r = v.binding === 'mcp' ? await verifier.verifyToolCall(v.message) : await verifier.verify(v.request);
    assert.deepEqual([r.decision, r.level, r.reason, r.identified], [v.expect.decision, v.expect.level, v.expect.reason, v.expect.identified], v.name);
    outcomes.add(r.decision + '/' + r.reason);
  }
  assert.deepEqual([...outcomes].sort(), ['accept/null', 'refuse/revoked'], 'control: both outcomes are exercised');
  // Without the list, every vector is accepted: the refusals above come from the list and nothing else.
  for (const v of revFile.vectors) {
    const verifier = createVerifier({ ...revFile.relyingParty, now: () => revFile.now, classify: () => v.action });
    const r = v.binding === 'mcp' ? await verifier.verifyToolCall(v.message) : await verifier.verify(v.request);
    assert.equal(r.decision, 'accept', v.name + ' without a list');
  }
});
