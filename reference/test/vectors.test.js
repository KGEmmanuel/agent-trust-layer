import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicKey } from 'node:crypto';
import { createVerifier } from '../verifier/index.js';
import { buildVectors, annotate, buildMcpVectors, buildJcsVectors } from '../tools/make-vectors.js';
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
