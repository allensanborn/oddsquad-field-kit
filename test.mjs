/* Offline smoke test: `node test.mjs`.
   Loads the real cases.js and app.js against a stub DOM, so the logic under
   test is the logic that ships. Checks the two things that would actually
   ruin a party: a case whose stated answer is unreachable, and a tube code
   that hands over the wrong gadget. */

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

// ── The smallest DOM that app.js will accept ────────────────────────

function makeEl() {
  const kids = new Map();
  const el = {
    textContent: '', value: '', hidden: false,
    className: '', title: '', id: '', disabled: false,
    style: {}, dataset: {}, children: [],
    classList: { add() {}, remove() {}, contains: () => false },
    appendChild(c) { el.children.push(c); return c; },
    setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
    addEventListener(type, fn) { (el._on[type] ||= []).push(fn); },
    click() { (el._on.click || []).forEach((f) => f({})); },
    focus() {}, scrollIntoView() {},
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, makeEl()); return kids.get(sel); },
    querySelectorAll: () => [],
    // Portraits draw on every renderAll, so a canvas has to answer.
    getContext: () => ({
      imageSmoothingEnabled: false,
      fillStyle: '', clearRect() {}, fillRect() {},
    }),
    toDataURL: () => 'data:,',
    click_() { (el._on.click || []).forEach((f) => f({})); },
    _on: {},
  };
  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    // The app clears containers with innerHTML = '' before re-rendering.
    // If the stub keeps the old children, every render doubles them up and
    // the test walks stale nodes.
    set(v) { html = v; if (v === '') el.children.length = 0; },
  });
  return el;
}

const byId = new Map();
const store = new Map();

const win = {
  OS_DATA: undefined,
  addEventListener() {}, scrollTo() {}, confirm: () => true,
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  },
  navigator: {},
  location: { protocol: 'file:' },
  Math, JSON, Number, String, Array, Object, Date, RegExp, Error,
};
win.window = win;
win.document = {
  getElementById(id) { if (!byId.has(id)) byId.set(id, makeEl()); return byId.get(id); },
  createElement: () => makeEl(),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
};

const ctx = vm.createContext(win);
const here = new URL('.', import.meta.url).pathname;
vm.runInContext(readFileSync(here + 'cases.js', 'utf8'), ctx, { filename: 'cases.js' });
vm.runInContext(readFileSync(here + 'avatar.js', 'utf8'), ctx, { filename: 'avatar.js' });
vm.runInContext(readFileSync(here + 'sync.js', 'utf8'), ctx, { filename: 'sync.js' });
vm.runInContext(readFileSync(here + 'app.js', 'utf8'), ctx, { filename: 'app.js' });

const kit = win.__oddsquad;
const { CASES, GADGETS, RANKS, O_NAMES } = win.OS_DATA;

// ── Checks ──────────────────────────────────────────────────────────

let checks = 0;
const ok = (label, fn) => { fn(); checks++; console.log('  ok  ' + label); };

console.log('\ncase data');

ok('every case declares a gadget that exists', () => {
  for (const c of CASES) {
    assert(GADGETS.some((g) => g.id === c.gadget), `${c.id} → unknown gadget ${c.gadget}`);
  }
});

ok('choice answers are actually among the options', () => {
  for (const c of CASES.filter((x) => x.kind === 'choice')) {
    assert(c.options.includes(c.answer), `${c.id}: "${c.answer}" is not an option`);
  }
});

ok('multi answers are a real subset of the options', () => {
  for (const c of CASES.filter((x) => x.kind === 'multi')) {
    for (const a of c.answer) assert(c.options.includes(a), `${c.id}: ${a} is not an option`);
  }
});

ok('the odd/even case really lists only the odd numbers', () => {
  const c = CASES.find((x) => x.id === 'c1');
  assert.deepEqual(c.answer.slice().sort(), c.options.filter((n) => n % 2 === 1).sort());
});

ok('the ordering case answer is the sorted options', () => {
  for (const c of CASES.filter((x) => x.kind === 'order')) {
    assert.deepEqual(c.answer, c.options.slice().sort((a, b) => a - b));
  }
});

ok('the counting case art holds exactly the answer many pies', () => {
  const c = CASES.find((x) => x.id === 'c2');
  assert.equal([...c.art].filter((ch) => ch === '🥧').length, c.answer);
});

ok('every case has a hint and a dispatch', () => {
  for (const c of CASES) {
    assert(c.hint && c.hint.length > 10, `${c.id} has no usable hint`);
    assert(c.dispatch && c.dispatch.length > 10, `${c.id} has no dispatch`);
  }
});

/* The art is the only instruction a pre-reader gets, so when it ends in a
   ❓ that ❓ has to be the answer — not an intermediate step. c6 originally
   showed "🥪 → 🥪🥪 → ❓", which under its own rule reads as 4 while the
   accepted answer was 16. These two checks encode the convention that every
   other case already followed. */

// '🥪🥪' -> 2, '12' -> 12, '🔺' -> '🔺'
function artValue(tok) {
  if (/^-?\d+$/.test(tok)) return Number(tok);
  const chars = Array.from(tok);
  if (chars.length > 1 && chars.every((c) => c === chars[0])) return chars.length;
  return tok;
}

function artTokens(art) {
  return String(art).split(/→|\s+/).map((t) => t.trim()).filter(Boolean);
}

ok('a ❓ in the art is always the last thing shown', () => {
  for (const c of CASES.filter((x) => x.art && x.art.includes('❓'))) {
    const toks = artTokens(c.art);
    assert.equal(toks[toks.length - 1], '❓',
      `${c.id}: ❓ is not the final token of "${c.art}"`);
    assert.equal(toks.filter((t) => t === '❓').length, 1,
      `${c.id}: more than one ❓, so it cannot mark a single answer`);
  }
});

ok('the art sequence actually continues into the stated answer', () => {
  for (const c of CASES.filter((x) => x.art && x.art.includes('❓'))) {
    const shown = artTokens(c.art).slice(0, -1).map(artValue);

    if (typeof c.answer === 'number') {
      assert(shown.length >= 2 && shown.every((v) => typeof v === 'number'),
        `${c.id}: numeric answer but the art is not a numeric sequence`);

      const diffs = shown.slice(1).map((v, i) => v - shown[i]);
      const ratios = shown.slice(1).map((v, i) => v / shown[i]);
      const same = (xs) => xs.every((x) => x === xs[0]);

      const arithmetic = same(diffs) ? shown[shown.length - 1] + diffs[0] : null;
      const geometric = same(ratios) ? shown[shown.length - 1] * ratios[0] : null;

      assert(c.answer === arithmetic || c.answer === geometric,
        `${c.id}: art "${c.art}" continues to ` +
        `${arithmetic ?? 'n/a'} (adding) or ${geometric ?? 'n/a'} (multiplying), ` +
        `but the answer is ${c.answer}`);
    } else {
      // A repeating pattern: the answer is whatever one period back shows.
      let period = 0;
      for (let p = 1; p <= shown.length / 2; p++) {
        if (shown.every((v, i) => i < p || v === shown[i - p])) { period = p; break; }
      }
      assert(period > 0, `${c.id}: art "${c.art}" has no repeating period`);
      assert.equal(c.answer, shown[shown.length - period],
        `${c.id}: the pattern predicts ${shown[shown.length - period]}, not ${c.answer}`);
    }
  }
});

ok('the doubling case really doubles, and the zap count matches', () => {
  const c = CASES.find((x) => x.id === 'c6');
  const shown = artTokens(c.art).slice(0, -1).map(Number);

  assert.deepEqual(shown, [1, 2, 4, 8], 'the visible chain is not 1, 2, 4, 8');
  shown.slice(1).forEach((v, i) => {
    assert.equal(v, shown[i] * 2, `${shown[i]} -> ${v} is not a doubling`);
  });
  assert.equal(c.answer, shown[shown.length - 1] * 2);
  assert.equal(c.answer, Math.pow(2, 4), 'four doublings from 1 should be 16');

  // "the 4th zap" in the prompt has to be the same 4 as the maths.
  const stated = Number((c.prompt.match(/(\d+)/) || [])[1]);
  assert.equal(Math.log2(c.answer / shown[0]), stated,
    `prompt says zap ${stated} but the answer is ${Math.log2(c.answer / shown[0])} doublings in`);

  // The hint must not trail off mid-sequence the way the old one did.
  assert(!/\d\s*,\s*\d.*…/.test(c.hint),
    'the hint enumerates a sequence and trails off, which invites an off-by-one');
});

console.log('\nidentity');

ok('badges are odd four-digit numbers', () => {
  for (const name of ['Allen', 'Zoë', 'a', 'MMMMMMMMMMMMMMMMMMMMMMMM', '123', '🎂']) {
    const b = kit.makeBadge(name);
    assert.match(b, /^[0-9]{4}$/, `${name} → ${b}`);
    assert.equal(Number(b) % 2, 1, `${name} → ${b} is not odd`);
  }
});

ok('badge collisions are rare enough for a real party', () => {
  // The roster keys on badge, so a collision merges two agents into one
  // row. Check the actual distribution rather than trusting the maths.
  const names = [];
  for (let i = 0; i < 20; i++) names.push('kid' + i);
  let worst = 0;
  for (let trial = 0; trial < 500; trial++) {
    const seen = new Set();
    let dupes = 0;
    for (const n of names) {
      const b = kit.makeBadge(n + '-' + trial);
      if (seen.has(b)) dupes++;
      seen.add(b);
    }
    worst = Math.max(worst, dupes);
  }
  assert(worst <= 2, `a 20-agent party hit ${worst} badge collisions`);
  console.log(`      (worst case over 500 parties of 20: ${worst} collisions)`);
});

ok('the same name always yields the same agent', () => {
  assert.equal(kit.makeBadge('Ruby'), kit.makeBadge('  ruby  '));
  assert.equal(kit.makeCodename('Ruby'), kit.makeCodename('RUBY'));
});

ok('every codename starts with O', () => {
  for (const n of O_NAMES) assert.equal(n[0], 'O', `${n} does not start with O`);
});

ok('ranks climb and top out at the last case', () => {
  assert.equal(kit.rankFor(0), RANKS[0].name);
  assert.equal(kit.rankFor(CASES.length), RANKS[RANKS.length - 1].name);
  let seen = -1;
  for (let i = 0; i <= CASES.length; i++) {
    const at = RANKS.findIndex((r) => r.name === kit.rankFor(i));
    assert(at >= seen, 'rank went backwards at ' + i);
    seen = at;
  }
});

ok('the top rank is actually reachable', () => {
  assert(RANKS[RANKS.length - 1].at <= CASES.length, 'final rank needs more cases than exist');
});

console.log('\ntube codes');

ok('every gadget round-trips through a tube code', () => {
  for (let i = 0; i < GADGETS.length; i++) {
    for (let n = 0; n < 40; n++) {
      const code = kit.makeTubeCode(i);
      assert.match(code, /^O-[0-9A-Z]{4}$/, code);
      assert.equal(kit.readTubeCode(code).id, GADGETS[i].id, `${code} decoded wrong`);
    }
  }
});

ok('codes are accepted however a kid types them', () => {
  const code = kit.makeTubeCode(3);
  const want = GADGETS[3].id;
  for (const v of [code, code.toLowerCase(), code.replace('-', ''), ' ' + code + ' ',
                   code.replace('O-', ''), code.replace('-', ' ')]) {
    assert.equal(kit.readTubeCode(v)?.id, want, `rejected "${v}"`);
  }
});

ok('typos and junk are rejected, not silently mis-delivered', () => {
  const bad = ['', 'O-', 'O-AAA', 'O-AAAAA', 'hello', 'O-1111', '....'];
  for (const b of bad) assert.equal(kit.readTubeCode(b), null, `accepted "${b}"`);
});

ok('a one-character typo almost never resolves to a gadget', () => {
  const ALPHA = '23456789ACDEFGHJKLMNPQRSTUVWXYZ';
  let slipped = 0, tried = 0;
  for (let i = 0; i < GADGETS.length; i++) {
    const code = kit.makeTubeCode(i);
    for (let pos = 2; pos < 6; pos++) {
      for (const ch of ALPHA) {
        const typo = code.slice(0, pos) + ch + code.slice(pos + 1);
        if (typo === code) continue;
        tried++;
        const got = kit.readTubeCode(typo);
        if (got && got.id !== GADGETS[i].id) slipped++;
      }
    }
  }
  const rate = slipped / tried;
  assert(rate < 0.05, `${(rate * 100).toFixed(1)}% of typos delivered the wrong gadget`);
  console.log(`      (${tried} typos tried, ${slipped} mis-delivered)`);
});

console.log('\npartner arithmetic');

ok('badge addition is a sane problem for the final case', () => {
  const mine = Number(kit.makeBadge('Allen'));
  const theirs = Number(kit.makeBadge('Ruby'));
  assert(mine >= 1111 && mine <= 9999);
  assert(theirs >= 1111 && theirs <= 9999);
  assert.equal(typeof (mine + theirs), 'number');
});

// ── Roster CRDT ─────────────────────────────────────────────────────
//
// The whole offline-first story rests on merge being a join-semilattice.
// If any of these three laws fails, two phones can permanently disagree,
// so they are checked against randomly generated rosters rather than a
// couple of hand-picked examples.

const SYNC = win.OS_SYNC;
const norm = (r) => JSON.stringify(Object.keys(r).sort()
  .map((k) => [k, r[k].o, r[k].mask, r[k].av ?? null]));

// Deterministic PRNG so a failure is reproducible.
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const randomRoster = () => {
  const r = {};
  for (let i = 0, n = rnd(6); i <= n; i++) {
    const badge = String(1000 + rnd(9000)).replace(/./g, (d) => '13579'[d % 5]);
    // A third of agents customise their portrait; the rest ride the badge
    // default, which is `null` on the wire.
    r[badge] = { badge, o: rnd(30), mask: rnd(512), av: rnd(3) === 0 ? rnd(131072) : null };
  }
  return r;
};

/* Everything above checks the case DATA. None of it proved the app would
   actually accept a correct answer, which is the failure a child would hit
   first. These drive the real widgets and the real check handler. */

console.log('\ncase solving (drives the real answer checker)');

const fire = (el) => (el._on.click || []).forEach((f) => f({}));
const el = (id) => byId.get(id);

function closeOverlay() {
  const btn = el('overlay-close');
  if (btn && typeof btn.onclick === 'function') btn.onclick();
}

function swearIn(name) {
  el('recruit-name').value = name;
  fire(el('btn-swearin'));
  closeOverlay();
}

function openCase(i) {
  const rows = el('case-list').children;
  assert.equal(rows.length, CASES.length, 'case list did not render every case');
  fire(rows[i].children[0]);
}

const KEYPAD = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 0: 10 };
const CLEAR = 9;

function typeNumber(value) {
  const body = el('case-body');
  const pad = body.children[1];
  fire(pad.children[CLEAR]);
  for (const digit of String(value)) fire(pad.children[KEYPAD[digit]]);
}

// Produce the interaction a child would perform for a given answer.
function enter(c, answer) {
  const body = el('case-body');
  if (c.kind === 'choice') {
    fire(body.children[0].children[c.options.indexOf(answer)]);
  } else if (c.kind === 'multi') {
    // Deselect everything first so repeated attempts do not accumulate.
    const grid = body.children[0];
    c.options.forEach((opt, i) => {
      if (grid.children[i].getAttribute('aria-pressed') === 'true') fire(grid.children[i]);
    });
    answer.forEach((v) => fire(grid.children[c.options.indexOf(v)]));
  } else if (c.kind === 'number' || c.kind === 'partner') {
    typeNumber(answer);
  } else if (c.kind === 'order') {
    const tray = body.children[0], row = body.children[1];
    while (tray.children.length) fire(tray.children[0]);
    answer.forEach((v) => fire(row.children[c.options.indexOf(v)]));
  }
}

function check() {
  fire(el('btn-check'));
  return el('verdict').className;
}

ok('every case accepts its own correct answer', () => {
  store.clear();
  swearIn('Ruby');

  CASES.forEach((c, i) => {
    openCase(i);

    let answer = c.answer;
    if (c.kind === 'partner') {
      // No partner yet, so take Ms. O's loaner and reopen the case.
      fire(el('case-body').children[0].children[1]);
      answer = Number(kit.state.badge) + Number(kit.state.partner);
    }

    enter(c, answer);
    assert.equal(check(), 'verdict is-good',
      `${c.id} (${c.title}) rejected its own answer: ${el('verdict').textContent}`);
    closeOverlay();
  });

  assert.equal(kit.state.closed.length, CASES.length, 'not every case got filed');
});

ok('a wrong answer is rejected and does not close the case', () => {
  store.clear();
  swearIn('Sam');

  const wrong = {
    c1: [3], c2: 8, c3: '🔺', c4: 24, c5: 7,
    c6: 8, c7: 'Equal Evan', c8: [23, 18, 14, 9, 7],
  };

  CASES.filter((c) => wrong[c.id] !== undefined).forEach((c) => {
    openCase(CASES.indexOf(c));
    enter(c, wrong[c.id]);
    assert.equal(check(), 'verdict is-bad', `${c.id} accepted a wrong answer`);
    assert.equal(kit.state.closed.indexOf(c.id), -1, `${c.id} closed on a wrong answer`);
  });
});

ok('the doubling case rejects both of its near-misses', () => {
  // 4 is what the old art pointed at; 8 is what the old hint's "1, 2, 4, …"
  // led a child to count. Both must bounce, and 16 must land.
  store.clear();
  swearIn('Ruby');
  const c = CASES.find((x) => x.id === 'c6');
  const i = CASES.indexOf(c);

  for (const nearMiss of [2, 4, 8, 32]) {
    openCase(i);
    enter(c, nearMiss);
    assert.equal(check(), 'verdict is-bad', `c6 accepted ${nearMiss}`);
  }

  openCase(i);
  enter(c, 16);
  assert.equal(check(), 'verdict is-good', 'c6 rejected 16');
});

ok('a case can be retried after a wrong answer', () => {
  store.clear();
  swearIn('Ruby');
  const c = CASES[3];
  openCase(3);
  enter(c, 99);
  assert.equal(check(), 'verdict is-bad');
  enter(c, c.answer);
  assert.equal(check(), 'verdict is-good', 'could not recover after a wrong answer');
  closeOverlay();
});

ok('closing cases earns gadgets and promotions', () => {
  store.clear();
  swearIn('Ruby');
  assert.equal(kit.rankFor(0), RANKS[0].name);

  CASES.slice(0, 4).forEach((c, i) => {
    openCase(i);
    enter(c, c.answer);
    check();
    closeOverlay();
  });

  assert.equal(kit.state.gadgets.length, 4, 'four closed cases should mean four gadgets');
  assert.equal(kit.state.closed.length, 4);
  assert.notEqual(kit.rankFor(4), RANKS[0].name, 'no promotion after four cases');
});

console.log('\nroster CRDT');

ok('merge is idempotent  (a ∨ a = a)', () => {
  for (let i = 0; i < 200; i++) {
    const a = randomRoster();
    assert.equal(norm(SYNC.merge(a, a)), norm(a));
  }
});

ok('merge is commutative (a ∨ b = b ∨ a)', () => {
  for (let i = 0; i < 200; i++) {
    const a = randomRoster(), b = randomRoster();
    assert.equal(norm(SYNC.merge(a, b)), norm(SYNC.merge(b, a)));
  }
});

ok('merge is associative ((a ∨ b) ∨ c = a ∨ (b ∨ c))', () => {
  for (let i = 0; i < 200; i++) {
    const a = randomRoster(), b = randomRoster(), c = randomRoster();
    assert.equal(
      norm(SYNC.merge(SYNC.merge(a, b), c)),
      norm(SYNC.merge(a, SYNC.merge(b, c))));
  }
});

ok('merging never loses a closed case', () => {
  for (let i = 0; i < 200; i++) {
    const a = randomRoster(), b = randomRoster();
    const m = SYNC.merge(a, b);
    for (const src of [a, b]) {
      for (const badge of Object.keys(src)) {
        assert.equal(m[badge].mask & src[badge].mask, src[badge].mask,
          `${badge} lost progress`);
      }
    }
  }
});

ok('two phones exchanging in any order converge', () => {
  // Same three rosters, gossiped along two different paths.
  const a = randomRoster(), b = randomRoster(), c = randomRoster();
  const path1 = SYNC.merge(SYNC.merge(a, b), SYNC.merge(b, c));
  const path2 = SYNC.merge(SYNC.merge(c, a), SYNC.merge(SYNC.merge(b, a), c));
  assert.equal(norm(path1), norm(path2));
});

console.log('\nroster wire format');

ok('rosters round-trip through encode/decode', () => {
  for (let i = 0; i < 200; i++) {
    const r = randomRoster();
    assert.equal(norm(SYNC.decode(SYNC.encode(r))), norm(r));
  }
});

ok('encoding is stable, so the same roster gives the same string', () => {
  const r = randomRoster();
  assert.equal(SYNC.encode(r), SYNC.encode(SYNC.merge(r, r)));
});

ok('a roster survives being pasted out of a chat or a URL', () => {
  const r = randomRoster();
  const blob = SYNC.encode(r);
  const mangled = [
    blob, '  ' + blob + '\n', 'check this out: ' + blob,
    'https://x.github.io/kit/#' + blob,
    blob + ' <- paste that',
  ];
  for (const m of mangled) {
    assert.equal(norm(SYNC.decode(m)), norm(r), `failed to recover from "${m}"`);
  }
});

ok('junk is rejected rather than half-parsed', () => {
  for (const bad of ['', 'hello', 'OSQ1~nope', 'OSQ2~7351.1.5', 'OSQ1~99.1.5',
                     'OSQ1~7351.1', 'OSQ1~7351.1.5.9.2', 'OSQ1~7351.1.5.999999']) {
    assert.equal(SYNC.decode(bad), null, `accepted "${bad}"`);
  }
});

ok('a roster file carries no real names', () => {
  const blob = SYNC.encode({ '7351': { badge: '7351', o: 2, mask: 511 } });
  assert(!/[a-z]{3}/.test(blob.replace(SYNC.TAG, '')), 'roster leaked a word: ' + blob);
});

ok('a full party of 20 agents still fits in a pasteable string', () => {
  const r = {};
  for (let i = 0; i < 20; i++) {
    r[String(1111 + i * 2).replace(/./g, (d) => '13579'[d % 5])] =
      { badge: String(1111 + i * 2).replace(/./g, (d) => '13579'[d % 5]), o: 35, mask: 511 };
  }
  const blob = SYNC.encode(r);
  assert(blob.length < 400, `roster blob is ${blob.length} chars`);
  console.log(`      (20 agents = ${blob.length} chars)`);
});

console.log('\npixel portraits');

const AV = win.OS_AVATAR;

ok('portrait params survive pack/unpack', () => {
  for (let i = 0; i < 500; i++) {
    const p = AV.fromSeed(i * 7919 + 13);
    assert.deepEqual(AV.unpack(AV.pack(p)), p, `seed ${i} did not round-trip`);
  }
});

ok('a packed portrait fits the 17 bits the wire format allows', () => {
  let max = 0;
  for (let i = 0; i < 2000; i++) max = Math.max(max, AV.pack(AV.fromSeed(i)));
  for (const preset of AV.PRESETS) max = Math.max(max, AV.pack(preset.params));
  assert(max <= 0x1ffff, `packed portrait reached ${max}, over 17 bits`);
});

ok('every packed integer decodes to a drawable portrait', () => {
  // The wire is untrusted, so garbage must clamp rather than index off the
  // end of a palette and throw mid-render.
  for (const n of [0, 1, 0x1ffff, 0xffff, 99999, 131071]) {
    const p = AV.unpack(n);
    for (const key of ['skin', 'hair', 'style', 'tie', 'jacket']) {
      assert(Number.isInteger(p[key]) && p[key] >= 0, `${n} gave ${key}=${p[key]}`);
    }
    assert(p.style < AV.HAIRSTYLES.length, `${n} gave an unknown hairstyle`);
  }
});

ok('the same badge always draws the same face', () => {
  for (const badge of ['1001', '7351', '9999', '3457']) {
    assert.deepEqual(AV.fromBadge(badge), AV.fromBadge(badge));
  }
});

ok('different badges mostly draw different faces', () => {
  const seen = new Set();
  for (let n = 1001; n <= 9999; n += 2) seen.add(AV.pack(AV.fromBadge(String(n))));
  const ratio = seen.size / 4500;
  assert(ratio > 0.5, `only ${(ratio * 100).toFixed(0)}% of badges got a distinct portrait`);
  console.log(`      (${seen.size} distinct portraits across 4500 badges)`);
});

ok('a customised portrait rides the wire and a default costs nothing', () => {
  const plain = SYNC.encode({ '7351': { badge: '7351', o: 2, mask: 7, av: null } });
  const fancy = SYNC.encode({ '7351': { badge: '7351', o: 2, mask: 7, av: 9042 } });
  assert.equal(plain, 'OSQ1~7351.2.7');
  assert.equal(fancy, 'OSQ1~7351.2.7.9042');
  assert.equal(SYNC.decode(fancy)['7351'].av, 9042);
  assert.equal(SYNC.decode(plain)['7351'].av, null);
});

console.log('\nlocal entry');

ok('case progress maps to a bitmask and back', () => {
  const ids = CASES.map((c) => c.id);
  const mask = SYNC.maskFor(ids, CASES);
  assert.equal(SYNC.countBits(mask), CASES.length);
  assert.equal(SYNC.countBits(SYNC.maskFor([], CASES)), 0);
  assert.equal(SYNC.countBits(SYNC.maskFor([ids[0], ids[3]], CASES)), 2);
});

ok('an agent with no progress still appears on the roster', () => {
  const e = SYNC.localEntry(
    { badge: '1357', codename: O_NAMES[4], closed: [] }, CASES, O_NAMES);
  assert.equal(e.badge, '1357');
  assert.equal(e.mask, 0);
  assert.equal(O_NAMES[e.o], O_NAMES[4]);
});

console.log('\n' + checks + ' checks passed\n');
