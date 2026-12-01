import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicKey } from 'node:crypto';
import { createVerifier } from '../verifier/index.js';
import { buildVectors } from '../tools/make-vectors.js';

const file = JSON.parse(readFileSync(new URL('../../test-vectors/vectors.json', import.meta.url), 'utf8'));

test('the vector file is the one the generator produces', () => {
  assert.deepEqual(file, JSON.parse(JSON.stringify(buildVectors())));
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
