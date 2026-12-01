import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVerifier } from '../verifier/index.js';
import { buildVectors } from '../tools/make-vectors.js';

const file = JSON.parse(readFileSync(new URL('../../test-vectors/vectors.json', import.meta.url), 'utf8'));

test('the vector file is the one the generator produces', () => {
  assert.deepEqual(file, JSON.parse(JSON.stringify(buildVectors())));
});

test('the vector file is not empty and covers every decision', () => {
  assert.ok(file.vectors.length >= 25);
  assert.deepEqual([...new Set(file.vectors.map((v) => v.expect.decision))].sort(), ['accept', 'accept-with-limits', 'confirm', 'refuse']);
});

for (const v of file.vectors) {
  test(`vector ${v.name}: ${v.about}`, async () => {
    // The verifier is built from the published file alone: no key and no helper of the generator.
    const verifier = createVerifier({ ...file.relyingParty, now: () => file.now, classify: () => v.action });
    const r = await verifier.verify(v.request);
    assert.deepEqual({ decision: r.decision, level: r.level, reason: r.reason, required: r.required }, v.expect, r.detail);
  });
}
