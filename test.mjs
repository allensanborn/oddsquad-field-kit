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
  location: { protocol: 'file:', search: '', hash: '', pathname: '/', origin: 'http://x' },
  // Sheets animate behind a double rAF; running callbacks straight through
  // keeps the tests synchronous without changing the code under test.
  requestAnimationFrame: (fn) => { fn(); return 0; },
  setTimeout: (fn) => { fn(); return 0; },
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
win.setTimeout = win.setTimeout || ((fn) => { fn(); return 0; });

const ctx = vm.createContext(win);
const here = new URL('.', import.meta.url).pathname;
vm.runInContext(readFileSync(here + 'cases.js', 'utf8'), ctx, { filename: 'cases.js' });
vm.runInContext(readFileSync(here + 'avatar.js', 'utf8'), ctx, { filename: 'avatar.js' });
vm.runInContext(readFileSync(here + 'sync.js', 'utf8'), ctx, { filename: 'sync.js' });
vm.runInContext(readFileSync(here + 'badges.js', 'utf8'), ctx, { filename: 'badges.js' });
vm.runInContext(readFileSync(here + 'app.js', 'utf8'), ctx, { filename: 'app.js' });

const kit = win.__oddsquad;
const { CASES, GADGETS, RANKS, O_NAMES } = win.OS_DATA;

// ── Checks ──────────────────────────────────────────────────────────

let checks = 0;
const ok = (label, fn) => { fn(); checks++; console.log('  ok  ' + label); };

console.log('\ncase data (generated instances, not literals)');

const { buildCase } = win.OS_DATA;

// A spread of realistic badge numbers, so every variant of every slot gets
// exercised many times over rather than once.
const BADGES = [];
for (let n = 1001; n <= 9999; n += 37) BADGES.push(String(n));

// Every concrete problem the whole badge space can produce.
const ALL = [];
for (const badge of BADGES) {
  for (const slot of CASES) ALL.push({ badge, slot, inst: buildCase(slot, badge) });
}

ok(`every slot builds for every badge (${ALL.length} instances)`, () => {
  for (const { badge, slot, inst } of ALL) {
    assert(inst, `${slot.id} built nothing for badge ${badge}`);
    assert(inst.kind, `${slot.id}/${badge} has no kind`);
    assert(inst.title && inst.title.length > 3, `${slot.id}/${badge} has no title`);
    assert(inst.dispatch && inst.dispatch.length > 10, `${slot.id}/${badge} has no dispatch`);
    assert(inst.hint && inst.hint.length > 10, `${slot.id}/${badge} has no hint`);
    assert.equal(inst.id, slot.id);
    assert.equal(inst.gadget, slot.gadget);
  }
});

ok('the same badge always rebuilds the identical problem', () => {
  // A reload must not hand a child a different question mid-case.
  for (const badge of BADGES.slice(0, 40)) {
    for (const slot of CASES) {
      assert.deepEqual(buildCase(slot, badge), buildCase(slot, badge),
        `${slot.id} is not stable for badge ${badge}`);
    }
  }
});

ok('neighbouring agents mostly get different problems', () => {
  // The whole point: two kids at a table should not be able to copy.
  for (const slot of CASES.filter((c) => c.variants.length > 1 || c.id !== 'c11')) {
    const seen = new Set(BADGES.map((b) => JSON.stringify(buildCase(slot, b))));
    if (slot.id === 'c11') continue;      // partner case is badge arithmetic
    assert(seen.size > 5,
      `${slot.id} only produces ${seen.size} distinct problems across ${BADGES.length} badges`);
  }
  const total = CASES.filter((c) => c.id !== 'c11')
    .map((slot) => new Set(BADGES.map((b) => JSON.stringify(buildCase(slot, b)))).size);
  console.log(`      (distinct problems per slot: ${total.join(', ')})`);
});

ok('every slot declares a gadget that exists, exactly once', () => {
  const used = CASES.map((c) => c.gadget);
  for (const g of used) assert(GADGETS.some((x) => x.id === g), `unknown gadget ${g}`);
  assert.equal(new Set(used).size, used.length, 'two slots award the same gadget');
});

ok('choice answers are always among the options', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.kind === 'choice')) {
    assert(inst.options.includes(inst.answer),
      `${slot.id}/${badge}: "${inst.answer}" is not among ${JSON.stringify(inst.options)}`);
    assert.equal(new Set(inst.options).size, inst.options.length,
      `${slot.id}/${badge}: duplicate options make the answer ambiguous`);
  }
});

ok('multi answers are a real, non-empty subset of the options', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.kind === 'multi')) {
    assert(inst.answer.length > 0, `${slot.id}/${badge}: nothing to select`);
    assert(inst.answer.length < inst.options.length,
      `${slot.id}/${badge}: every option is correct, which teaches nothing`);
    for (const a of inst.answer) {
      assert(inst.options.includes(a), `${slot.id}/${badge}: ${a} is not an option`);
    }
    assert.equal(new Set(inst.options).size, inst.options.length,
      `${slot.id}/${badge}: duplicate options`);
  }
});

ok('odd/even sorting really selects the odd or even numbers', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.kind === 'multi')) {
    const wantOdd = /ODD/.test(inst.dispatch);
    const expected = inst.options.filter((n) => (n % 2 === 1) === wantOdd);
    assert.deepEqual(inst.answer.slice().sort((a, b) => a - b),
                     expected.slice().sort((a, b) => a - b),
                     `${slot.id}/${badge}: answer does not match the ${wantOdd ? 'odd' : 'even'} numbers`);
  }
});

ok('ordering answers are a correct sort of the options', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.kind === 'order')) {
    assert.deepEqual(inst.answer.slice().sort((a, b) => a - b),
                     inst.options.slice().sort((a, b) => a - b),
                     `${slot.id}/${badge}: answer is not a permutation of the options`);
    const asc = inst.answer.every((v, i) => i === 0 || v > inst.answer[i - 1]);
    const desc = inst.answer.every((v, i) => i === 0 || v < inst.answer[i - 1]);
    assert(asc || desc, `${slot.id}/${badge}: answer is in no particular order`);
    assert.equal(new Set(inst.options).size, inst.options.length,
      `${slot.id}/${badge}: duplicate values make the order ambiguous`);
  }
});

ok('counting art holds exactly as many items as the answer', () => {
  const counted = ALL.filter((x) => x.inst.artIsCount);
  assert(counted.length > 0, 'no counting cases were generated at all');
  for (const { badge, slot, inst } of counted) {
    const items = Array.from(inst.art).filter((ch) => ch.trim() && ch !== '\u{fe0f}');
    assert.equal(items.length, inst.answer,
      `${slot.id}/${badge}: art shows ${items.length} items but the answer is ${inst.answer}`);
  }
});

ok('grouped art actually shows its groups', () => {
  /* The multiplication case asks "N bags of M". Joining the bags with
     spaces looked fine in source but `white-space: pre-line` collapsed
     them into one undifferentiated row, so the grouping the question
     depends on was invisible. Assert the structure, not just the total. */
  const grouped = ALL.filter((x) => x.slot.id === 'c6');
  assert(grouped.length > 0, 'no grouped cases were generated');
  for (const { badge, slot, inst } of grouped) {
    const m = inst.dispatch.match(/(\d+) bags with (\d+)/);
    assert(m, `${slot.id}/${badge}: dispatch does not state bags and contents`);
    const [bags, per] = [Number(m[1]), Number(m[2])];

    const lines = inst.art.split('\n').filter((l) => l.trim());
    assert.equal(lines.length, bags,
      `${slot.id}/${badge}: says ${bags} bags but the art shows ${lines.length} groups`);
    for (const line of lines) {
      assert.equal(Array.from(line.trim()).length, per,
        `${slot.id}/${badge}: a bag shows ${Array.from(line.trim()).length} items, not ${per}`);
    }
    assert.equal(bags * per, inst.answer,
      `${slot.id}/${badge}: ${bags} x ${per} is not ${inst.answer}`);
  }
});

ok('answers are whole, positive and small enough for the keypad', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.kind === 'number')) {
    assert(Number.isInteger(inst.answer), `${slot.id}/${badge}: ${inst.answer} is not whole`);
    assert(inst.answer > 0, `${slot.id}/${badge}: ${inst.answer} is not positive`);
    assert(inst.answer < 1000000, `${slot.id}/${badge}: ${inst.answer} overflows the keypad`);
  }
});

/* House rule: a ❓ marks the answer. In a sequence it goes last and the
   sequence must continue into the answer; in an equation it can sit
   anywhere, but substituting the answer has to make the equation true.
   An earlier hand-written case showed "🥪 → 🥪🥪 → ❓" and accepted 16
   while the art pointed at 4, which is the bug these encode. */

function artValue(tok) {
  if (/^-?\d+$/.test(tok)) return Number(tok);
  const chars = Array.from(tok);
  if (chars.length > 1 && chars.every((c) => c === chars[0])) return chars.length;
  return tok;
}

const artTokens = (art) => String(art).split(/→|\s+/).map((t) => t.trim()).filter(Boolean);

ok('a ❓ appears at most once in any art', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.inst.art)) {
    const n = Array.from(inst.art).filter((c) => c === '❓').length;
    assert(n <= 1, `${slot.id}/${badge}: ${n} question marks cannot mark one answer`);
  }
});

ok('an equation with a ❓ is true once the answer is substituted', () => {
  const eqs = ALL.filter((x) => x.inst.art && x.inst.art.includes('❓') && x.inst.art.includes('='));
  assert(eqs.length > 0, 'no equation cases were generated');
  for (const { badge, slot, inst } of eqs) {
    const filled = inst.art.replace('❓', String(inst.answer));
    const [lhs, rhs] = filled.split('=').map((s) => s.trim());
    const value = (expr) => {
      const m = expr.match(/^(\d+)\s*([+\u2212\-\u00d7x*\u00f7\/])\s*(\d+)$/);
      if (!m) return Number(expr);
      const [a, op, b] = [Number(m[1]), m[2], Number(m[3])];
      if (op === '+') return a + b;
      if (op === '\u2212' || op === '-') return a - b;
      if (op === '\u00d7' || op === 'x' || op === '*') return a * b;
      return a / b;
    };
    assert.equal(value(lhs), value(rhs),
      `${slot.id}/${badge}: "${filled}" is not a true statement`);
  }
});

ok('a sequence with a ❓ continues into the answer', () => {
  const seqs = ALL.filter((x) => x.inst.art && x.inst.art.includes('❓') && !x.inst.art.includes('='));
  assert(seqs.length > 0, 'no sequence cases were generated');
  for (const { badge, slot, inst } of seqs) {
    const toks = artTokens(inst.art);
    assert.equal(toks[toks.length - 1], '❓',
      `${slot.id}/${badge}: ❓ is not the final token of "${inst.art}"`);
    const shown = toks.slice(0, -1).map(artValue);

    if (typeof inst.answer === 'number') {
      assert(shown.length >= 2 && shown.every((v) => typeof v === 'number'),
        `${slot.id}/${badge}: numeric answer but the art is not a numeric sequence`);
      const diffs = shown.slice(1).map((v, i) => v - shown[i]);
      const ratios = shown.slice(1).map((v, i) => v / shown[i]);
      const same = (xs) => xs.every((x) => x === xs[0]);
      const arithmetic = same(diffs) ? shown[shown.length - 1] + diffs[0] : null;
      const geometric = same(ratios) ? shown[shown.length - 1] * ratios[0] : null;
      assert(inst.answer === arithmetic || inst.answer === geometric,
        `${slot.id}/${badge}: art "${inst.art}" continues to ${arithmetic ?? 'n/a'} (adding) ` +
        `or ${geometric ?? 'n/a'} (multiplying), but the answer is ${inst.answer}`);
    } else {
      let period = 0;
      for (let p = 1; p <= shown.length / 2; p++) {
        if (shown.every((v, i) => i < p || v === shown[i - p])) { period = p; break; }
      }
      assert(period > 0, `${slot.id}/${badge}: art "${inst.art}" has no repeating period`);
      assert.equal(inst.answer, shown[shown.length - period],
        `${slot.id}/${badge}: the pattern predicts ${shown[shown.length - period]}, not ${inst.answer}`);
    }
  }
});

ok('the lineup clues single out exactly one suspect', () => {
  for (const { badge, slot, inst } of ALL.filter((x) => x.slot.id === 'c9')) {
    const rows = inst.art.split('\n').map((line) => {
      const m = line.match(/^(.*) — badge (\d+)$/);
      return { who: m[1], badge: Number(m[2]) };
    });
    const wantOdd = /ODD/.test(inst.dispatch);
    const bigger = /BIGGER than (\d+)/.exec(inst.dispatch);
    const smaller = /SMALLER than (\d+)/.exec(inst.dispatch);
    const guilty = rows.filter((x) => {
      const parityOk = (x.badge % 2 === 1) === wantOdd;
      const sizeOk = bigger ? x.badge > Number(bigger[1]) : x.badge < Number(smaller[1]);
      return parityOk && sizeOk;
    });
    assert.equal(guilty.length, 1,
      `${slot.id}/${badge}: ${guilty.length} suspects fit the clues, not 1`);
    assert.equal(guilty[0].who, inst.answer,
      `${slot.id}/${badge}: clues point at ${guilty[0].who}, answer says ${inst.answer}`);
  }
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

// The problem a case renders depends on who is sworn in, so tests have to
// ask for the same instance the app built.
const instOf = (slot) => buildCase(slot, kit.state.badge);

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
  const pad = el('case-body').children[1];
  fire(pad.children[CLEAR]);
  for (const digit of String(value)) fire(pad.children[KEYPAD[digit]]);
}

// Perform the interaction a child would perform for a given answer.
function enter(inst, answer) {
  const body = el('case-body');
  if (inst.kind === 'choice') {
    fire(body.children[0].children[inst.options.indexOf(answer)]);
  } else if (inst.kind === 'multi') {
    const grid = body.children[0];
    inst.options.forEach((opt, i) => {
      if (grid.children[i].getAttribute('aria-pressed') === 'true') fire(grid.children[i]);
    });
    answer.forEach((v) => fire(grid.children[inst.options.indexOf(v)]));
  } else if (inst.kind === 'number' || inst.kind === 'partner') {
    typeNumber(answer);
  } else if (inst.kind === 'order') {
    const tray = body.children[0], row = body.children[1];
    while (tray.children.length) fire(tray.children[0]);
    answer.forEach((v) => fire(row.children[inst.options.indexOf(v)]));
  }
}

function check() {
  fire(el('btn-check'));
  return el('verdict').className;
}

// A plausible wrong answer, derived from the instance rather than hardcoded.
function wrongFor(inst) {
  if (inst.kind === 'choice') return inst.options.find((o) => o !== inst.answer);
  if (inst.kind === 'multi') {
    return inst.answer.length > 1
      ? inst.answer.slice(0, -1)
      : [inst.options.find((o) => inst.answer.indexOf(o) === -1)];
  }
  if (inst.kind === 'order') return inst.answer.slice().reverse();
  return inst.answer + 1;
}

ok('every case accepts its own correct answer, for several different agents', () => {
  // Different agents get different problems, so solving once proves little.
  for (const who of ['Ruby', 'Sam', 'Ada', 'Jonah', 'Priya']) {
    store.clear();
    swearIn(who);

    CASES.forEach((slot, i) => {
      openCase(i);
      const inst = instOf(slot);

      let answer = inst.answer;
      if (inst.kind === 'partner') {
        fire(el('case-body').children[0].children[1]);   // borrow Ms. O's loaner
        answer = Number(kit.state.badge) + Number(kit.state.partner);
      }

      enter(inst, answer);
      assert.equal(check(), 'verdict is-good',
        `${who}: ${slot.id} (${inst.title}) rejected its own answer: ${el('verdict').textContent}`);
      closeOverlay();
    });

    assert.equal(kit.state.closed.length, CASES.length, `${who}: not every case got filed`);
  }
});

ok('a wrong answer is rejected and does not close the case', () => {
  for (const who of ['Sam', 'Ada']) {
    store.clear();
    swearIn(who);

    CASES.forEach((slot, i) => {
      const inst = instOf(slot);
      if (inst.kind === 'partner') return;
      openCase(i);
      enter(inst, wrongFor(inst));
      assert.equal(check(), 'verdict is-bad', `${who}: ${slot.id} accepted a wrong answer`);
      assert.equal(kit.state.closed.indexOf(slot.id), -1,
        `${who}: ${slot.id} closed on a wrong answer`);
    });
  }
});

ok('the zap case rejects the answers its old art used to imply', () => {
  // The original bug: art showed 1 -> 2 -> ? and accepted only 16, so a
  // child could reach 4 (from the picture) or 8 (from the hint). Whatever
  // this agent's chain is, only the true continuation may pass.
  store.clear();
  swearIn('Ruby');
  const slot = CASES.find((c) => c.id === 'c8');
  const inst = instOf(slot);
  const shown = inst.art.split('→').slice(0, -1).map((t) => Number(t.trim()));
  const i = CASES.indexOf(slot);

  for (const nearMiss of shown.concat([inst.answer + 1, inst.answer * 2])) {
    if (nearMiss === inst.answer) continue;
    openCase(i);
    enter(inst, nearMiss);
    assert.equal(check(), 'verdict is-bad', `c8 accepted ${nearMiss}, answer is ${inst.answer}`);
  }

  openCase(i);
  enter(inst, inst.answer);
  assert.equal(check(), 'verdict is-good', `c8 rejected its own answer ${inst.answer}`);
});

ok('a case can be retried after a wrong answer', () => {
  store.clear();
  swearIn('Ruby');
  const slot = CASES[3];
  const inst = instOf(slot);
  openCase(3);
  enter(inst, wrongFor(inst));
  assert.equal(check(), 'verdict is-bad');
  enter(inst, inst.answer);
  assert.equal(check(), 'verdict is-good', 'could not recover after a wrong answer');
  closeOverlay();
});

ok('closing cases earns gadgets and promotions', () => {
  store.clear();
  swearIn('Ruby');
  assert.equal(kit.rankFor(0), RANKS[0].name);

  CASES.slice(0, 4).forEach((slot, i) => {
    openCase(i);
    const inst = instOf(slot);
    enter(inst, inst.answer);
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

console.log('\nsigned badges (feature flag)');

const CRED = win.OS_BADGES;


ok('the flag is off by default, so nothing is loaded', () => {
  assert.equal(CRED.enabled(), false, 'PODs are on without being asked for');
  assert.equal(CRED.loaded(), false, 'the POD bundle was fetched with the flag off');
});

ok('badge messages are distinguishable from roster messages', () => {
  // Both ride the same gossip topic, so the receiver has to tell them
  // apart without guessing or a roster gets parsed as a badge.
  const roster = SYNC.encode({ '7351': { badge: '7351', o: 2, mask: 7, av: null } });
  assert.equal(CRED.unpack(roster), null, 'a roster was read as badges');
  assert.equal(SYNC.decode(CRED.pack(['x'])), null, 'badges were read as a roster');
});

ok('badge messages round-trip through the wire format', () => {
  const wire = ['{"v":1}', '{"v":1,"a":2}'];
  assert.deepEqual(CRED.unpack(CRED.pack(wire)), wire);
  for (const junk of ['', 'OSB1~', 'OSB1~{', 'OSB1~{"a":1}', 'nope']) {
    assert.equal(CRED.unpack(junk), null, `accepted ${JSON.stringify(junk)}`);
  }
});

ok('with the flag off the roster reports nobody as verified', () => {
  assert.equal(CRED.isVerified('7351'), false);
  assert.equal(CRED.badgeFor('7351'), null);
});

ok('turning the flag on does not by itself verify anyone', () => {
  CRED.setEnabled(true);
  assert.equal(CRED.enabled(), true);
  assert.equal(CRED.isVerified('7351'), false, 'the flag alone marked someone verified');
  CRED.setEnabled(false);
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
