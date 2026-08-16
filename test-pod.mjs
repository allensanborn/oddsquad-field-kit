/* Tests for the POD badge credential. `node test-pod.mjs`
 *
 * These run in a real browser, not in Node. The bundle's hashing library
 * takes a Node-only code path when `window` is absent, so a Node test would
 * be exercising code the app never runs. Chrome is the target; Chrome is
 * what gets tested.
 *
 * The property that matters is not "a signature verifies" — it is that a
 * badge nobody trustworthy signed gets REJECTED. A credential scheme where
 * an agent can mint their own key and sign their own promotion is a very
 * elaborate way of storing a number in localStorage.
 *
 * Needs Chrome and `npm install` in e2e/.
 */

import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('.', import.meta.url).pathname;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
                '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  try {
    const rel = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    const path = join(ROOT, rel === '/' ? 'index.html' : rel);
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('nope');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new', args: ['--no-sandbox'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });

const results = await page.evaluate(async () => {
  const pod = await import('/pod-pkg/oddsquad_pod.js');
  const out = [];
  const ok = (label, fn) => {
    try { fn(); out.push({ label, ok: true }); }
    catch (e) { out.push({ label, ok: false, detail: String(e.message || e) }); }
  };
  // PODs sort their entries by name, so comparisons have to be
  // order-insensitive or a passing round trip looks like a failure.
  const norm = (v) => (v && typeof v === 'object' && !Array.isArray(v))
    ? JSON.stringify(Object.keys(v).sort().map((k) => [k, v[k]]))
    : JSON.stringify(v);
  const eq = (a, b, m) => {
    if (norm(a) !== norm(b)) {
      throw new Error(`${m || 'not equal'}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
  };
  const truthy = (v, m) => { if (!v) throw new Error(m || 'expected truthy'); };

  const msO = pod.newIssuerKey();
  const msOPub = pod.publicKeyFor(msO);
  const BADGE = {
    precinct: '13579', badge: '7351', codename: 'Olympia',
    rank: 'Senior Agent', cases: 7, portrait: 9042,
  };

  out.push({ section: 'issuing' });

  ok('Ms. O can issue a badge and it verifies against her key', () => {
    const res = pod.verifyBadge(pod.issueBadge(msO, BADGE), msOPub);
    truthy(res.ok, res.reason);
    eq(res.issuer, msOPub, 'wrong issuer');
  });

  ok('every field survives the round trip, with types intact', () => {
    const res = pod.verifyBadge(pod.issueBadge(msO, BADGE), msOPub);
    eq(res.fields, BADGE, 'fields changed');
    truthy(typeof res.fields.cases === 'number', 'cases lost its number type');
    truthy(typeof res.fields.codename === 'string', 'codename lost its string type');
  });

  ok('the same badge content always gets the same content id', () => {
    const a = pod.verifyBadge(pod.issueBadge(msO, BADGE), msOPub);
    const b = pod.verifyBadge(pod.issueBadge(msO, BADGE), msOPub);
    eq(a.contentID, b.contentID, 'content id is not stable');
  });

  ok('different agents get different content ids', () => {
    const a = pod.verifyBadge(pod.issueBadge(msO, BADGE), msOPub);
    const b = pod.verifyBadge(pod.issueBadge(msO, { ...BADGE, badge: '1953' }), msOPub);
    truthy(a.contentID !== b.contentID, 'two agents share a content id');
  });

  out.push({ section: 'forgery' });

  ok('a badge an agent signed themselves is rejected', () => {
    const cheater = pod.newIssuerKey();
    const forged = pod.issueBadge(cheater, { ...BADGE, rank: 'Director of Precinct 13579' });
    truthy(pod.verifyBadge(forged).ok,
      'sanity: the forgery should be internally consistent, which is why pinning matters');
    const res = pod.verifyBadge(forged, msOPub);
    truthy(!res.ok, 'a self-signed promotion was accepted');
    truthy(/Ms\. O/.test(res.reason), `unexpected reason: ${res.reason}`);
  });

  ok('editing a field after issuance breaks the signature', () => {
    const badge = JSON.parse(pod.issueBadge(msO, BADGE));
    badge.e.rank = 'Director of Precinct 13579';
    const res = pod.verifyBadge(JSON.stringify(badge), msOPub);
    truthy(!res.ok, 'a tampered rank was accepted');
  });

  ok('editing the case count breaks the signature too', () => {
    const badge = JSON.parse(pod.issueBadge(msO, BADGE));
    badge.e.cases = { int: '11' };
    truthy(!pod.verifyBadge(JSON.stringify(badge), msOPub).ok, 'a tampered case count was accepted');
  });

  ok("swapping in another agent's signature is rejected", () => {
    const mine = JSON.parse(pod.issueBadge(msO, BADGE));
    const theirs = JSON.parse(pod.issueBadge(msO, { ...BADGE, badge: '1953' }));
    mine.s = theirs.s;
    truthy(!pod.verifyBadge(JSON.stringify(mine), msOPub).ok, 'a swapped signature was accepted');
  });

  ok("claiming Ms. O's public key without her signature is rejected", () => {
    const cheater = pod.newIssuerKey();
    const forged = JSON.parse(pod.issueBadge(cheater, BADGE));
    forged.k = msOPub;
    truthy(!pod.verifyBadge(JSON.stringify(forged), msOPub).ok,
      "a badge relabelled as Ms. O's was accepted");
  });

  out.push({ section: 'bad input' });

  ok('junk is refused without throwing', () => {
    for (const junk of ['', 'hello', '{}', '[]', 'null', '{"v":2}',
                        '{"v":1,"e":{},"s":"x","k":"y"}']) {
      const res = pod.verifyBadge(junk, msOPub);
      truthy(!res.ok, `accepted ${JSON.stringify(junk)}`);
      truthy(res.reason, 'no reason given');
    }
  });

  out.push({ section: 'shape' });

  ok('a badge is small enough to gossip', () => {
    const size = pod.issueBadge(msO, BADGE).length;
    truthy(size < 1200, `a badge is ${size} bytes`);
    out.push({ note: `${size} bytes on the wire` });
  });

  ok('issuer keys are distinct each time', () => {
    const keys = new Set();
    for (let i = 0; i < 50; i++) keys.add(pod.newIssuerKey());
    eq(keys.size, 50, 'duplicate issuer keys');
  });

  ok('a public key is derived deterministically from its private key', () => {
    const k = pod.newIssuerKey();
    eq(pod.publicKeyFor(k), pod.publicKeyFor(k), 'public key is not stable');
  });

  ok('issuing is fast enough to do per guest', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) pod.issueBadge(msO, { ...BADGE, badge: String(1001 + i * 2) });
    const each = (performance.now() - t0) / 20;
    truthy(each < 250, `issuing takes ${each.toFixed(0)}ms per badge`);
    out.push({ note: `${each.toFixed(1)}ms to issue, ` +
      `${(() => { const b = pod.issueBadge(msO, BADGE); const t = performance.now();
                  for (let i = 0; i < 20; i++) pod.verifyBadge(b, msOPub);
                  return ((performance.now() - t) / 20).toFixed(1); })()}ms to verify` });
  });

  return out;
});

await browser.close();
server.close();

let passed = 0, failed = 0;
for (const r of results) {
  if (r.section) { console.log(`\n${r.section}`); continue; }
  if (r.note) { console.log(`      (${r.note})`); continue; }
  if (r.ok) { passed++; console.log(`  ok  ${r.label}`); }
  else { failed++; console.log(`  FAIL  ${r.label}\n        ${r.detail}`); }
}
console.log(`\n${passed}/${passed + failed} POD checks passed\n`);
process.exit(failed ? 1 : 0);
