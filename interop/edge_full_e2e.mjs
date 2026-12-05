// End to end: builds the atl-edge binary, runs it in FULL mode in front of a small application that knows nothing of
// ATL, and drives it with the Python agent library over real HTTP (interop/edge_full_e2e.py).
//
//   node interop/edge_full_e2e.mjs
// Environment: ATL_PYTHON (default: python/.venv), GO (default: "go").
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testIdentity } from '../reference/core/keys.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const venv = [join(root, 'python/.venv/Scripts/python.exe'), join(root, 'python/.venv/bin/python')].find(existsSync);
const python = process.env.ATL_PYTHON ?? venv ?? 'python3';
const ORIGIN = 'https://bank.example';

// The application: it never heard of ATL. It reads the level, agent and intent the edge established, and it refuses
// one beneficiary itself, saying so with Atl-Action: not-performed.
const app = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const seen = { level: req.headers['atl-edge-level'], agent: req.headers['atl-edge-agent'] ?? null, intent: req.headers['atl-edge-intent'] ?? null };
    if (body.includes('"Blocked"')) { res.writeHead(422, { 'content-type': 'application/json', 'atl-action': 'not-performed' }); return res.end('{"error":"beneficiary blocked"}'); }
    res.writeHead(req.method === 'POST' ? 201 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(seen));
  });
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const appPort = app.address().port;

const dir = mkdtempSync(join(tmpdir(), 'atl-edge-e2e-'));
const exe = join(dir, process.platform === 'win32' ? 'atl-edge.exe' : 'atl-edge');
const build = spawnSync(process.env.GO ?? 'go', ['build', '-o', exe, './cmd/atl-edge'], { cwd: join(root, 'edge'), encoding: 'utf8' });
if (build.status !== 0) { console.error(build.stderr); process.exit(2); }

const port = 20000 + Math.floor(Math.random() * 20000);
const config = {
  origin: ORIGIN, upstream: `http://127.0.0.1:${appPort}`,
  trustAnchors: [testIdentity('anchorA').did], principalIssuers: [testIdentity('personhood').did],
  policy: { balance: { minLevel: 1 }, transfer: { minLevel: 2 } },
  routes: [
    { method: 'POST', path: '/accounts/*/transfers', intent: 'transfer', amount: 'amount.value', currency: 'amount.currency', payee: 'to' },
    { method: 'GET', path: '/accounts/*/balance', intent: 'balance' },
  ],
};
const edge = spawn(exe, [], { env: { ...process.env, PORT: String(port), ATL_EDGE_CONFIG_JSON: JSON.stringify(config), ATL_EDGE_RECEIPT_SEED: Buffer.alloc(32, 7).toString('base64url') } });
let log = '';
edge.stderr.on('data', (c) => { log += c; });
const stop = (code) => { edge.kill(); app.close(); process.exit(code); };
for (let i = 0; i < 100 && !log.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100));
if (!log.includes('FULL mode')) { console.error('the edge did not start in full mode:\n' + log); stop(2); }

const py = spawn(python, [join(root, 'interop/edge_full_e2e.py')], { env: { ...process.env, EDGE: `http://127.0.0.1:${port}`, ORIGIN } });
let out = '', err = '';
py.stdout.on('data', (c) => { out += c; });
py.stderr.on('data', (c) => { err += c; });
const status = await new Promise((r) => py.on('close', r));
let results;
try { results = JSON.parse(out.trim().split('\n').at(-1)); } catch { console.error('no result from the agent (status ' + status + '):\n' + err); stop(2); }
if (process.env.ATL_E2E_LOG) console.log(log);
for (const x of results) console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.ok ? '' : '  ' + JSON.stringify(x.got)}`);
const failed = results.filter((x) => !x.ok).length;
if (results.length < 10) { console.log('FAIL control: too few checks ran'); stop(1); }
console.log(failed ? `${failed} FAILED` : `all ${results.length} end-to-end checks passed (atl-edge binary, full mode, Python agent)`);
stop(failed ? 1 : 0);
