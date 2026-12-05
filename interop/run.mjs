// Cross-implementation check: the Python library builds keys, attestations, mandates and signatures; the JavaScript
// reference verifies them in full (clause 8.1), the Go edge verifier verifies the HTTP requests (steps 1 to 5), and the
// Go full verifier verifies them as the reference does (steps 1 to 10), receipts included.
//
//   node interop/run.mjs
// Environment: ATL_PYTHON (default: the virtual environment in python/.venv), GO (default: "go").
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicKey } from 'node:crypto';
import { createVerifier } from '../reference/verifier/index.js';
import { testIdentity } from '../reference/core/keys.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const venv = [join(root, 'python/.venv/Scripts/python.exe'), join(root, 'python/.venv/bin/python')].find(existsSync);
const python = process.env.ATL_PYTHON ?? venv ?? 'python3';
const run = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts }); if (r.status !== 0) { console.error(r.stderr || r.error); process.exit(2); } return r.stdout; };

const cases = JSON.parse(run(python, [join(root, 'interop/python_emit.py')]));
const vectors = JSON.parse(readFileSync(join(root, 'test-vectors/vectors.json'), 'utf8'));
const { webBotAuthKeys, ...rp } = vectors.relyingParty;
let failures = 0;
const check = (who, name, got, want) => {
  const keys = Object.keys(want);
  const ok = keys.every((k) => (got[k] ?? null) === (want[k] ?? null));
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${who.padEnd(14)} ${name.padEnd(20)} ${JSON.stringify(Object.fromEntries(keys.map((k) => [k, got[k] ?? null])))}${ok ? '' : '  expected ' + JSON.stringify(want)}`);
};

// JavaScript, full verification. One verifier for the HTTP requests and one for the tool calls, so that what a verifier
// remembers (operator bundles, spent mandates) is exercised.
let action = {};
const js = (more = {}) => createVerifier({ ...more, ...rp, now: () => cases.now, classify: () => action, webBotAuth: { resolveKey: (k) => (webBotAuthKeys[k] ? { publicKey: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: webBotAuthKeys[k].x }, format: 'jwk' }), operator: webBotAuthKeys[k].operator } : null) } });
const httpVerifier = js({ identity: testIdentity('relying-party') }), mcpVerifier = js();
const jsHttp = {};
for (const c of cases.http) { action = c.action; check('javascript', c.name, jsHttp[c.name] = await httpVerifier.verify(c.request), { reason: null, ...c.expect }); }
for (const c of cases.mcp) { action = c.action; check('javascript', c.name, await mcpVerifier.verifyToolCall(c.message), { reason: null, ...c.expect }); }

// Go, edge verification of the HTTP requests, each with a fresh verifier.
const dir = mkdtempSync(join(tmpdir(), 'atl-interop-'));
const file = join(dir, 'requests.json');
writeFileSync(file, JSON.stringify({ now: cases.now, relyingParty: vectors.relyingParty, requests: cases.http.map((c) => ({ name: c.name, ...c.request })) }));
const goResults = JSON.parse(run(process.env.GO ?? 'go', ['run', './cmd/atl-edge', 'verify-json', file], { cwd: join(root, 'edge') }));
for (const c of cases.http) check('go edge', c.name, { ...goResults[c.name], reason: goResults[c.name].reason || null }, { reason: null, ...c.expectEdge });

// Go, full verification of the same HTTP requests, one verifier for all of them, as the JavaScript one above. The two
// must agree on the decision, and their receipts must name the same request, decision and level.
const fullFile = join(dir, 'full.json');
writeFileSync(fullFile, JSON.stringify({ now: cases.now, relyingParty: vectors.relyingParty, requests: cases.http.map((c) => ({ name: c.name, action: c.action, ...c.request })) }));
const goFull = JSON.parse(run(process.env.GO ?? 'go', ['run', './cmd/atl-edge', 'verify-full-json', fullFile], { cwd: join(root, 'edge') }));
const claims = (receipt) => { if (!receipt) return null; const { request, decision, level, prev } = JSON.parse(Buffer.from(receipt.split('.')[1], 'base64url').toString('utf8')); return JSON.stringify({ request, decision, level, prev }); };
let receipts = 0;
for (const c of cases.http) {
  check('go full', c.name, { ...goFull[c.name], reason: goFull[c.name].reason || null }, { reason: null, ...c.expect });
  const want = claims(jsHttp[c.name].receipt);
  if (want) receipts++;
  check('go receipt', c.name, { receipt: claims(goFull[c.name].receipt) }, { receipt: want });
}
if (!receipts) { failures++; console.log('FAIL control: no request produced a receipt to compare'); }

// Go, full verification of the tool calls by the MCP guard's verifier, one verifier for all of them, as above.
const callsFile = join(dir, 'calls.json');
const mcpVectors = JSON.parse(readFileSync(join(root, 'test-vectors/mcp-vectors.json'), 'utf8'));
writeFileSync(callsFile, JSON.stringify({ now: cases.now, relyingParty: { ...rp, origin: mcpVectors.relyingParty.origin }, calls: cases.mcp.map((c) => ({ name: c.name, message: c.message, action: c.action })) }));
const goMcp = JSON.parse(run(process.env.GO ?? 'go', ['run', './cmd/atl-mcp-guard', 'verify-json', callsFile], { cwd: join(root, 'edge') }));
for (const c of cases.mcp) check('go mcp-guard', c.name, { ...goMcp[c.name], reason: goMcp[c.name].reason || null }, { reason: null, ...c.expect });

console.log(failures ? `${failures} FAILED` : `all ${cases.http.length * 4 + cases.mcp.length * 2} cross-implementation checks passed`);
process.exit(failures ? 1 : 0);
