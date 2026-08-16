/* Odd Squad Field Kit.
   No backend, no network calls, no dependencies. All state is a single
   localStorage blob so the kit keeps working in airplane mode, which is
   roughly the connectivity you should expect at a kid's birthday party. */

(function () {
  'use strict';

  var DATA = window.OS_DATA;
  var CASES = DATA.CASES;
  var GADGETS = DATA.GADGETS;
  var RANKS = DATA.RANKS;

  var STORE_KEY = 'oddsquad.fieldkit.v1';
  var $ = function (id) { return document.getElementById(id); };

  // ── State ──────────────────────────────────────────────────────────

  var state = load();
  var current = null;   // the case being worked, plus its scratch answer
  var pendingTube = null;

  /* A case slot builds a different concrete problem per agent, seeded by
     badge number, so neighbours cannot copy answers. Cached because the
     build must be stable within a session: the HQ list, the case screen and
     the badge stamps all have to be looking at the same problem. */
  var instances = {};

  function instFor(slot) {
    if (!instances[slot.id]) instances[slot.id] = DATA.buildCase(slot, state.badge);
    return instances[slot.id];
  }

  function resetInstances() { instances = {}; }

  function blank() {
    return {
      v: 1, realName: '', codename: '', badge: '',
      closed: [], gadgets: [], partner: null,
      // null means "derive from my badge", which costs nothing to share.
      avatar: null,
    };
  }

  var AV = window.OS_AVATAR;
  var OS_QR = window.OS_QR;

  // A customised portrait is a packed int; otherwise it falls out of the
  // badge, so two phones draw the same face for the same agent with no
  // bytes exchanged.
  function myAvatarParams() {
    return state.avatar === null || state.avatar === undefined
      ? AV.fromBadge(state.badge)
      : AV.unpack(state.avatar);
  }

  function avatarFor(badge, packed) {
    return (packed === null || packed === undefined)
      ? AV.fromBadge(badge)
      : AV.unpack(packed);
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return blank();
      var s = JSON.parse(raw);
      // Guard against a half-written or older blob rather than crashing on it.
      if (!s || s.v !== 1 || !s.badge) return blank();
      s.closed = s.closed || [];
      s.gadgets = s.gadgets || [];
      return s;
    } catch (e) { return blank(); }
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { /* private mode: the kit still works, it just forgets */ }
  }

  // ── Identity ───────────────────────────────────────────────────────

  // Same name always produces the same agent, so a kid who reloads the
  // page mid-party does not come back as a stranger.
  // Normalize before hashing, never after, or "Ruby" and " Ruby " end up
  // with different badge numbers and their partner pairing quietly fails.
  function normalizeName(str) {
    return String(str).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function hashName(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h;
  }

  function makeCodename(name) {
    var list = DATA.O_NAMES;
    return list[hashName(normalizeName(name)) % list.length];
  }

  /* Badges are odd numbers, because Precinct 13579.
   *
   * Every digit being odd would look tidier, but that is only 5^4 = 625
   * badges, and at a 20-kid party the birthday paradox makes a collision
   * about 27% likely — two agents sharing a badge would merge into one
   * roster row and confuse partner pairing. Any odd 4-digit number gives
   * 4500 badges and drops that to roughly 4%, while still being four
   * digits a child can read aloud and add up. */
  function makeBadge(name) {
    var h = hashName(normalizeName(name) + '#badge');
    return String(1001 + (h % 4500) * 2);
  }

  function rankFor(n) {
    var name = RANKS[0].name;
    for (var i = 0; i < RANKS.length; i++) if (n >= RANKS[i].at) name = RANKS[i].name;
    return name;
  }

  function hasGadget(id) { return state.gadgets.indexOf(id) !== -1; }
  function gadgetById(id) {
    for (var i = 0; i < GADGETS.length; i++) if (GADGETS[i].id === id) return GADGETS[i];
    return null;
  }

  // ── Screens ────────────────────────────────────────────────────────

  var screens = ['swearin', 'hq', 'gadgets', 'tube', 'squad', 'badge'];

  /* Sheets slide up over whatever screen you are on. The pattern is lifted
     from pokedex.org: set will-change first, let the browser paint the
     off-screen position for one frame, THEN add the transition class and
     flip the transform. Without the double rAF the browser coalesces both
     styles into one change and there is nothing to animate — the sheet
     just appears. Only transform and opacity move, so it stays on the
     compositor. */
  var openSheetName = null;

  function raf2(fn) {
    if (typeof requestAnimationFrame !== 'function') { fn(); return; }
    requestAnimationFrame(function () { requestAnimationFrame(fn); });
  }

  function openSheet(name) {
    var el = $('sheet-' + name);
    var back = $('sheet-backdrop');
    if (!el) return;

    if (openSheetName && openSheetName !== name) closeSheet(true);
    openSheetName = name;

    el.hidden = false;
    back.hidden = false;
    el.style.willChange = 'transform';
    back.style.willChange = 'opacity';

    raf2(function () {
      el.classList.add('animating');
      back.classList.add('animating');
      el.classList.add('is-open');
      back.classList.add('is-open');
    });
  }

  function closeSheet(immediate) {
    var name = openSheetName;
    if (!name) return;
    openSheetName = null;

    var el = $('sheet-' + name);
    var back = $('sheet-backdrop');
    if (!el) return;

    el.classList.remove('is-open');
    back.classList.remove('is-open');

    var finish = function () {
      if (openSheetName) return;        // something else opened meanwhile
      el.hidden = true;
      back.hidden = true;
      el.classList.remove('animating');
      back.classList.remove('animating');
    };

    if (immediate || typeof requestAnimationFrame !== 'function') finish();
    else window.setTimeout(finish, 320);
  }

  function show(name) {
    closeSheet();
    screens.forEach(function (s) {
      var el = document.querySelector('[data-screen="' + s + '"]');
      if (el) el.hidden = (s !== name);
    });
    $('tabbar').hidden = (name === 'swearin');
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      if (t.dataset.goto === name) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  // ── Swear-in ───────────────────────────────────────────────────────

  $('btn-swearin').addEventListener('click', function () {
    var name = $('recruit-name').value.trim();
    if (!name) { $('recruit-name').focus(); return; }
    state = blank();
    state.realName = name;
    state.codename = makeCodename(name);
    state.badge = makeBadge(name);
    resetInstances();
    save();
    overlay('🎖️', 'Agent ' + state.codename,
      'Badge 13579-' + state.badge + '. You are sworn in. Ms. O has a case for you already, because Ms. O always has a case for you already.',
      function () { renderAll(); show('hq'); });
  });

  $('recruit-name').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('btn-swearin').click();
  });

  // ── HQ ─────────────────────────────────────────────────────────────

  function renderHQ() {
    var done = state.closed.length;
    $('hq-name').textContent = 'Agent ' + state.codename;
    $('hq-rank').textContent = rankFor(done);
    $('hq-count').textContent = done + ' of ' + CASES.length;
    $('hq-progress').style.width = Math.round((done / CASES.length) * 100) + '%';

    $('hq-msg').textContent =
      done === 0 ? 'Take a case. Any case. I have juice boxes to drink.'
      : done < CASES.length ? 'Good work. Now do it ' + (CASES.length - done) + ' more times.'
      : 'Every case closed. I am impressed, and I am never impressed.';

    var list = $('case-list');
    list.innerHTML = '';
    var nextIdx = CASES.length;
    for (var i = 0; i < CASES.length; i++) {
      if (state.closed.indexOf(CASES[i].id) === -1) { nextIdx = i; break; }
    }

    CASES.forEach(function (c, i) {
      var isDone = state.closed.indexOf(c.id) !== -1;
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.className = 'case-row' + (isDone ? ' is-done' : '') + (i === nextIdx ? ' is-next' : '');
      btn.innerHTML =
        '<span class="case-mark">' + (isDone ? '✓' : (i + 1)) + '</span>' +
        '<span><span class="case-row-title"></span></span>';
      btn.querySelector('.case-row-title').textContent = instFor(c).title;
      btn.title = 'CASE ' + c.number + (isDone ? ' · closed' : '');
      btn.addEventListener('click', function () { openCase(instFor(c)); });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  // ── Case screen ────────────────────────────────────────────────────

  function openCase(c) {
    current = { def: c, picked: [], typed: '', order: [] };
    $('case-no').textContent = 'CASE ' + c.number;
    $('case-title').textContent = c.title;
    $('case-dispatch').textContent = c.dispatch;
    $('hint-text').hidden = true;
    $('verdict').hidden = true;
    $('btn-check').disabled = false;

    var art = $('case-art');
    if (c.art) {
      art.hidden = false;
      art.textContent = c.art;
      // Word-y evidence reads better left aligned at body size than as art.
      art.className = 'case-art' + (/[a-z]{3}/i.test(c.art) ? ' is-text' : '');
    } else {
      art.hidden = true;
    }

    $('case-prompt').textContent = c.prompt || '';
    renderBody(c);
    // HQ stays underneath, so a child keeps sight of what is left to do.
    openSheet('case');
    $('sheet-case').querySelector('.sheet-body').scrollTop = 0;
  }

  function renderBody(c) {
    var body = $('case-body');
    body.innerHTML = '';
    var kind = c.kind;

    if (kind === 'choice' || kind === 'multi') {
      var grid = document.createElement('div');
      var wide = c.options.some(function (o) { return String(o).length > 3; });
      grid.className = 'opt-grid' + (wide ? ' opt-wide' : '');
      c.options.forEach(function (opt) {
        var b = document.createElement('button');
        b.className = 'opt';
        b.type = 'button';
        b.textContent = String(opt);
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () {
          if (kind === 'choice') {
            current.picked = [opt];
            Array.prototype.forEach.call(grid.children, function (x) {
              x.setAttribute('aria-pressed', 'false');
            });
            b.setAttribute('aria-pressed', 'true');
          } else {
            var at = current.picked.indexOf(opt);
            if (at === -1) { current.picked.push(opt); b.setAttribute('aria-pressed', 'true'); }
            else { current.picked.splice(at, 1); b.setAttribute('aria-pressed', 'false'); }
          }
        });
        grid.appendChild(b);
      });
      body.appendChild(grid);
      return;
    }

    if (kind === 'number' || kind === 'partner') {
      if (kind === 'partner' && !state.partner) { renderPartnerNeeded(body); return; }
      if (kind === 'partner') {
        $('case-prompt').textContent =
          'Your badge ' + state.badge + ' + your partner\'s badge ' + state.partner + ' = ?';
      }
      var readout = document.createElement('div');
      readout.className = 'readout';
      readout.id = 'readout';
      body.appendChild(readout);

      var pad = document.createElement('div');
      pad.className = 'keypad';
      ['1','2','3','4','5','6','7','8','9','clear','0','⌫'].forEach(function (k) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'key' + (/[0-9]/.test(k) ? '' : ' key-fn');
        b.textContent = k;
        b.addEventListener('click', function () {
          if (k === 'clear') current.typed = '';
          else if (k === '⌫') current.typed = current.typed.slice(0, -1);
          else if (current.typed.length < 6) current.typed += k;
          readout.textContent = current.typed;
        });
        pad.appendChild(b);
      });
      body.appendChild(pad);
      return;
    }

    if (kind === 'order') {
      var tray = document.createElement('div');
      tray.className = 'order-tray';
      var row = document.createElement('div');
      row.className = 'chip-row';
      body.appendChild(tray);
      body.appendChild(row);

      var pool = c.options.slice();
      pool.forEach(function (val, idx) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = String(val);
        chip.addEventListener('click', function () {
          current.order.push({ val: val, idx: idx });
          chip.classList.add('is-used');
          redrawTray();
        });
        row.appendChild(chip);
      });

      function redrawTray() {
        tray.innerHTML = '';
        current.order.forEach(function (entry, i) {
          var t = document.createElement('button');
          t.type = 'button';
          t.className = 'chip in-tray';
          t.textContent = String(entry.val);
          t.addEventListener('click', function () {
            current.order.splice(i, 1);
            row.children[entry.idx].classList.remove('is-used');
            redrawTray();
          });
          tray.appendChild(t);
        });
      }
    }
  }

  // A kid without a partner must never hit a dead end at the last case,
  // so Ms. O will lend one out.
  function renderPartnerNeeded(body) {
    $('case-prompt').textContent = 'You need a partner before you can close this one.';
    var wrap = document.createElement('div');

    var go = document.createElement('button');
    go.className = 'btn btn-primary btn-block';
    go.textContent = 'Go partner up in the tubes';
    go.addEventListener('click', function () { show('tube'); });

    var lend = document.createElement('button');
    lend.className = 'btn btn-ghost btn-block';
    lend.textContent = 'Borrow a partner from Ms. O';
    lend.addEventListener('click', function () {
      state.partner = makeBadge('MsO-loaner-' + state.badge + '-' + state.closed.length);
      save();
      renderAll();
      openCase(current.def);
    });

    wrap.appendChild(go);
    wrap.appendChild(lend);
    body.appendChild(wrap);
    $('btn-check').disabled = true;
  }

  $('case-back').addEventListener('click', function () { renderAll(); closeSheet(); });

  $('btn-hint').addEventListener('click', function () {
    $('hint-text').textContent = '“' + current.def.hint + '” — Ms. O';
    $('hint-text').hidden = false;
  });

  $('btn-check').addEventListener('click', function () {
    var c = current.def;
    var right = false;

    if (c.kind === 'choice') {
      right = current.picked.length === 1 && current.picked[0] === c.answer;
    } else if (c.kind === 'multi') {
      var want = c.answer.slice().sort().join(',');
      var got = current.picked.slice().sort().join(',');
      right = want === got && current.picked.length > 0;
    } else if (c.kind === 'number') {
      right = current.typed !== '' && Number(current.typed) === c.answer;
    } else if (c.kind === 'partner') {
      right = current.typed !== '' &&
              Number(current.typed) === (Number(state.badge) + Number(state.partner));
    } else if (c.kind === 'order') {
      right = current.order.length === c.answer.length &&
              current.order.every(function (e, i) { return e.val === c.answer[i]; });
    }

    var v = $('verdict');
    v.hidden = false;
    if (!right) {
      v.className = 'verdict is-bad';
      v.textContent = missMessage(c.kind);
      return;
    }

    v.className = 'verdict is-good';
    v.textContent = 'Case closed.';
    closeCase(c);
  });

  function missMessage(kind) {
    if (kind === 'multi') return 'Not quite. Check every tile — some odd ones may still be unpicked.';
    if (kind === 'order') return 'Not quite. Tap a number in the tray to take it back out and try again.';
    return 'Not quite. Try again, or ask Ms. O for a hint.';
  }

  function closeCase(c) {
    if (state.closed.indexOf(c.id) !== -1) {
      renderAll();
      overlay('✅', 'Case closed again', 'This one was already in the file, but Ms. O appreciates the thoroughness.',
        function () { renderAll(); closeSheet(); });
      return;
    }

    state.closed.push(c.id);
    var beforeRank = rankFor(state.closed.length - 1);
    var afterRank = rankFor(state.closed.length);
    var g = gadgetById(c.gadget);
    var gotGadget = g && !hasGadget(g.id);
    if (gotGadget) state.gadgets.push(g.id);
    save();
    renderAll();
    publish();

    var lines = [];
    if (gotGadget) lines.push('The lab issued you the ' + g.name + ' ' + g.emoji + '.');
    if (afterRank !== beforeRank) lines.push('You have been promoted to ' + afterRank + '.');
    if (state.closed.length === CASES.length) {
      overlay('🏆', 'All cases closed',
        'Agent ' + state.codename + ', every file in Precinct 13579 is shut. ' +
        (lines.join(' ') || '') + ' Ms. O is giving you her juice box. She has never done that for anyone.',
        function () { renderAll(); show('badge'); });
    } else {
      overlay(gotGadget ? g.emoji : '✅', 'Case closed',
        lines.join(' ') || 'Filed away. Next case.',
        function () { renderAll(); show('hq'); });
    }
  }

  // ── Gadgets ────────────────────────────────────────────────────────

  function renderGadgets() {
    fillGadgetList($('gadget-list'), true);
    fillGadgetList($('send-list'), true);
  }

  function fillGadgetList(list, sendable) {
    list.innerHTML = '';
    if (!state.gadgets.length) {
      var li = document.createElement('li');
      li.className = 'gadget-empty';
      li.textContent = sendable
        ? 'Nothing to send yet. Close a case to earn a gadget.'
        : 'The drawer is empty. Close a case and the lab will issue you something.';
      list.appendChild(li);
      return;
    }
    state.gadgets.forEach(function (id) {
      var g = gadgetById(id);
      if (!g) return;
      var li = document.createElement('li');
      li.className = 'gadget-card';
      li.innerHTML =
        '<span class="gadget-emoji"></span>' +
        '<span><span class="gadget-name"></span>' +
        '<br><span class="gadget-desc"></span>' +
        (sendable ? '<br><span class="gadget-send-cue">tap to send through a tube →</span>' : '') +
        '</span>';
      li.querySelector('.gadget-emoji').textContent = g.emoji;
      li.querySelector('.gadget-name').textContent = g.name;
      li.querySelector('.gadget-desc').textContent = g.desc;
      li.addEventListener('click', function () { startTube(g); });
      list.appendChild(li);
    });
  }

  // ── Tubes: the phone-to-phone bit ──────────────────────────────────

  /* A tube code carries one gadget between two phones with no network at
     all: one kid reads four characters out loud, the other types them in.
     Char 0 is the gadget, chars 1-2 are noise so codes look different
     each time, char 3 is a checksum so typos bounce instead of handing
     over the wrong gadget. Guessable on purpose — a party is not a
     threat model, and a kid who cracks it has earned the gadget. */

  var ALPHA = '23456789ACDEFGHJKLMNPQRSTUVWXYZ';

  function makeTubeCode(gadgetIndex) {
    var a = gadgetIndex % ALPHA.length;
    var b = Math.floor(Math.random() * ALPHA.length);
    var c = Math.floor(Math.random() * ALPHA.length);
    var sum = (a + b + c) % ALPHA.length;
    return 'O-' + ALPHA[a] + ALPHA[b] + ALPHA[c] + ALPHA[sum];
  }

  function readTubeCode(raw) {
    var s = String(raw).toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (s.charAt(0) === 'O') s = s.slice(1);     // tolerate the "O-" prefix
    if (s.length !== 4) return null;
    var idx = [];
    for (var i = 0; i < 4; i++) {
      var at = ALPHA.indexOf(s.charAt(i));
      if (at === -1) return null;
      idx.push(at);
    }
    if ((idx[0] + idx[1] + idx[2]) % ALPHA.length !== idx[3]) return null;
    if (idx[0] >= GADGETS.length) return null;
    return GADGETS[idx[0]];
  }

  function startTube(g) {
    var index = GADGETS.indexOf(g);
    pendingTube = { gadget: g, code: makeTubeCode(index) };
    $('ticket-code').textContent = pendingTube.code;
    $('ticket-item').textContent = 'Sending: ' + g.name + ' ' + g.emoji;
    openSheet('ticket');
  }

  $('btn-ticket-cancel').addEventListener('click', function () {
    pendingTube = null;
    closeSheet();
  });

  $('btn-ticket-confirm').addEventListener('click', function () {
    if (!pendingTube) return;
    var at = state.gadgets.indexOf(pendingTube.gadget.id);
    if (at !== -1) state.gadgets.splice(at, 1);
    var sent = pendingTube.gadget;
    pendingTube = null;
    closeSheet();
    save();
    renderAll();
    overlay('🛝', 'Down the tube',
      'The ' + sent.name + ' left your drawer. It belongs to the other agent now.',
      null);
  });

  $('btn-receive').addEventListener('click', function () {
    var out = $('receive-verdict');
    out.hidden = false;
    var g = readTubeCode($('receive-input').value);
    if (!g) {
      out.className = 'verdict is-bad';
      out.textContent = 'The tube jammed. Check the code and try again.';
      return;
    }
    if (hasGadget(g.id)) {
      out.className = 'verdict is-bad';
      out.textContent = 'You already own a ' + g.name + '. The tube spat it back.';
      return;
    }
    state.gadgets.push(g.id);
    save();
    renderAll();
    $('receive-input').value = '';
    out.className = 'verdict is-good';
    out.textContent = 'Received: ' + g.name + ' ' + g.emoji;
  });

  $('btn-partner').addEventListener('click', function () {
    var out = $('partner-verdict');
    out.hidden = false;
    var val = $('partner-input').value.replace(/\D/g, '');
    if (val.length !== 4) {
      out.className = 'verdict is-bad';
      out.textContent = 'A badge number is exactly 4 digits.';
      return;
    }
    if (val === state.badge) {
      out.className = 'verdict is-bad';
      out.textContent = 'That is your own badge. You cannot partner with yourself, agent.';
      return;
    }
    state.partner = val;
    save();
    renderAll();
    out.className = 'verdict is-good';
    out.textContent = 'Partnered with Agent ' + val + '. Have them do the same with your number.';
  });

  function renderTube() {
    $('tube-mybadge').textContent = state.badge;
  }

  // ── Squad roster ───────────────────────────────────────────────────

  var SYNC = window.OS_SYNC;
  var BADGES = window.OS_BADGES;
  var roster = SYNC.loadRoster();

  BADGES.readFlagFromUrl();

  /* Your own row is always taken from local state rather than merged in
     from a roster file. Everyone else's is a union, which can only ever
     add cases. So a roster you receive can advance your friends but never
     rewrite you, and a mangled paste cannot cost anybody progress. */
  function currentRoster() {
    var mine = SYNC.localEntry(state, CASES, DATA.O_NAMES);
    var out = SYNC.merge(roster, {});
    if (mine) out[mine.badge] = mine;
    return out;
  }

  function ingestRoster(incoming) {
    var before = JSON.stringify(roster);
    roster = SYNC.merge(roster, incoming);
    var mine = SYNC.localEntry(state, CASES, DATA.O_NAMES);
    if (mine) delete roster[mine.badge];   // never store a stale copy of me
    SYNC.saveRoster(roster);
    return JSON.stringify(roster) !== before;
  }

  function renderSquad() {
    var all = currentRoster();
    var mine = SYNC.localEntry(state, CASES, DATA.O_NAMES);
    var rows = Object.keys(all).map(function (b) {
      var e = all[b];
      return {
        badge: b,
        codename: DATA.O_NAMES[e.o] || 'Agent',
        closed: SYNC.countBits(e.mask),
        avatar: e.av,
        rank: rankFor(SYNC.countBits(e.mask)),
        portrait: e.av,
        verified: BADGES.enabled() && BADGES.isVerified(b),
        isMe: !!mine && b === mine.badge,
      };
    });

    rows.sort(function (x, y) {
      if (y.closed !== x.closed) return y.closed - x.closed;
      return x.badge.localeCompare(y.badge);
    });

    var list = $('roster');
    list.innerHTML = '';

    if (!rows.length) {
      var empty = document.createElement('li');
      empty.className = 'gadget-empty';
      empty.textContent = 'Just you so far. Open a tube channel below and let the others scan the code.';
      list.appendChild(empty);
      return;
    }

    var medals = ['🥇', '🥈', '🥉'];
    rows.forEach(function (r, i) {
      var li = document.createElement('li');
      li.className = 'roster-row' + (r.isMe ? ' is-me' : '');
      li.innerHTML =
        '<span class="roster-place"></span>' +
        '<canvas class="roster-avatar" width="64" height="64" aria-hidden="true"></canvas>' +
        '<span class="roster-who"><span class="roster-name"></span>' +
        '<br><span class="roster-badge"></span></span>' +
        '<span class="roster-score"></span>';
      li.querySelector('.roster-place').textContent = medals[i] || String(i + 1);
      AV.draw(li.querySelector('.roster-avatar'),
              r.isMe ? myAvatarParams() : avatarFor(r.badge, r.avatar), 4);
      li.querySelector('.roster-name').textContent =
        'Agent ' + r.codename + (r.isMe ? ' (you)' : '');
      if (r.verified) {
        var mark = document.createElement('span');
        mark.className = 'roster-verified';
        mark.textContent = '✓';
        mark.title = 'Badge issued and signed by Ms. O';
        li.querySelector('.roster-name').appendChild(mark);
      }
      li.querySelector('.roster-badge').textContent = '13579-' + r.badge;
      li.querySelector('.roster-score').textContent = r.closed + '/' + CASES.length;
      list.appendChild(li);
    });
  }

  function updateSyncDot() {
    var dot = $('sync-dot');
    var on = navigator.onLine !== false;
    dot.textContent = on ? '●' : '○';
    dot.className = 'sync-dot' + (on ? ' is-on' : '');
    dot.title = on ? 'online — sharing will work' : 'offline — save the file and merge later';
  }

  window.addEventListener('online', updateSyncDot);
  window.addEventListener('offline', updateSyncDot);

  $('btn-roster-copy').addEventListener('click', function () {
    var blob = SYNC.encode(currentRoster());
    var out = $('roster-copy-verdict');
    out.hidden = false;

    $('roster-out').hidden = false;
    $('roster-out').value = blob;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(blob).then(function () {
        out.className = 'verdict is-good';
        out.textContent = 'Copied. Paste it into a chat, or hand the phone over.';
      }).catch(function () {
        out.className = 'verdict is-good';
        out.textContent = 'Select the text above and copy it.';
      });
    } else {
      out.className = 'verdict is-good';
      out.textContent = 'Select the text above and copy it.';
    }
  });

  if (navigator.share) {
    $('btn-roster-share').hidden = false;
    $('btn-roster-share').addEventListener('click', function () {
      navigator.share({
        title: 'Odd Squad roster',
        text: SYNC.encode(currentRoster()),
      }).catch(function () {});
    });
  }

  $('btn-roster-merge').addEventListener('click', function () {
    var out = $('roster-merge-verdict');
    out.hidden = false;
    var incoming = SYNC.decode($('roster-in').value);
    if (!incoming) {
      out.className = 'verdict is-bad';
      out.textContent = 'That does not look like a squad file. It starts with ' + SYNC.TAG + '.';
      return;
    }
    var changed = ingestRoster(incoming);
    $('roster-in').value = '';
    renderAll();
    publish();
    var n = Object.keys(incoming).length;
    out.className = 'verdict is-good';
    out.textContent = changed
      ? 'Merged ' + n + ' agent' + (n === 1 ? '' : 's') + ' into the roster.'
      : 'Already had all of that. Nothing changed, which is how it should be.';
  });

  // ── Live sync over iroh-gossip ─────────────────────────────────────
  //
  // Strictly an enhancement. It is loaded on demand, every failure path
  // leaves the rest of the kit untouched, and because the roster is a CRDT
  // the online and offline paths are the same merge — going live is just a
  // faster way to deliver the identical blob.

  var live = null;
  var pendingTicket = null;

  function liveStatus(kind, text) {
    var box = $('live-status');
    box.hidden = false;
    $('live-status-text').textContent = text;
    $('live-pip').className = 'live-pip is-' + kind;
  }

  function snapshot() { return SYNC.encode(currentRoster()); }

  /* Ms. O is whoever opened the channel. Only that phone holds a private
     key, and it issues a badge for every agent it can see, including
     itself. Everyone else verifies against the public key that arrived
     with the invite they accepted. */
  var isIssuer = false;

  function rosterRows() {
    var all = currentRoster();
    return Object.keys(all).map(function (b) {
      var e = all[b];
      return {
        badge: b,
        codename: DATA.O_NAMES[e.o] || 'Agent',
        closed: SYNC.countBits(e.mask),
        rank: rankFor(SYNC.countBits(e.mask)),
        portrait: e.av,
      };
    });
  }

  function issueBadges() {
    if (!BADGES.enabled() || !isIssuer || !live) return;
    BADGES.issueAll(rosterRows()).then(function (wire) {
      live.broadcast(BADGES.pack(wire));
    }).catch(function () { /* badges are an extra; never break the party */ });
  }

  function onBadgeMessage(text) {
    var list = BADGES.unpack(text);
    if (!list) return false;
    if (!BADGES.enabled()) return true;

    BADGES.load().then(function () {
      var changed = false;
      list.forEach(function (wire) {
        var res = BADGES.accept(wire);
        if (res && res.ok) changed = true;
      });
      if (changed) renderAll();
    }).catch(function () {});
    return true;
  }

  async function goLive(ticket) {
    if (live) return;
    $('live-idle').hidden = true;
    liveStatus('connecting', 'Loading the tube network…');

    try {
      var mod = await import('./live.js');
      live = await mod.connect({
        ticket: ticket || null,
        snapshot: snapshot,
        onStatus: function (kind, text) { liveStatus(kind, text); },
        onEvent: function (ev, peerCount) {
          if (ev.type === 'roster') {
            // One channel, two kinds of payload; the prefix says which.
            if (!onBadgeMessage(ev.text)) {
              var incoming = SYNC.decode(ev.text);
              if (incoming && ingestRoster(incoming)) {
                renderAll();
                issueBadges();
              }
            }
          }
          liveStatus('live', peerCount === 0
            ? 'Connected. Waiting for other agents…'
            : peerCount + ' other agent' + (peerCount === 1 ? '' : 's') + ' on the channel.');
        },
      });

      isIssuer = !ticket;

      var extra = '';
      if (BADGES.enabled() && isIssuer) {
        // Publishing the issuer key in the invite is what lets a guest
        // verify badges without ever contacting Ms. O again.
        try {
          await BADGES.ensureIssuerKey();
          var pub = BADGES.issuerPublicKey();
          if (pub) {
            BADGES.setExpectedIssuer(pub);
            extra = '&iss=' + encodeURIComponent(pub);
          }
        } catch (e) { /* carry on without credentials */ }
      }

      var url = location.origin + location.pathname + '#squad=' + live.ticket + extra;
      $('live-invite').value = url;
      $('live-panel').hidden = false;
      issueBadges();

      /* The QR is the join flow that actually works at a party. The ticket
         is ~170 characters, so nobody is typing it and passing one phone
         around ten guests does not scale. */
      try {
        OS_QR.draw($('live-qr'), url, { px: 300, dark: '#0b0e14', light: '#ffffff' });
      } catch (err) {
        $('live-qr').hidden = true;   // link sharing still works
      }
      liveStatus('live', 'Connected. Waiting for other agents…');
    } catch (err) {
      live = null;
      $('live-idle').hidden = false;
      liveStatus('error', 'Could not reach the tube network. Everything else still works — share the roster by hand below.');
    }
  }

  $('btn-live-host').addEventListener('click', function () { goLive(null); });

  $('btn-live-join').addEventListener('click', function () {
    var t = $('live-ticket-in').value.trim();
    if (!t) { $('live-ticket-in').focus(); return; }
    goLive(t);
  });

  $('btn-live-copy').addEventListener('click', function () {
    var url = $('live-invite').value;
    if (navigator.clipboard) navigator.clipboard.writeText(url).catch(function () {});
    if (navigator.share) navigator.share({ title: 'Odd Squad', url: url }).catch(function () {});
  });

  $('btn-live-stop').addEventListener('click', function () {
    if (live) live.close();
    live = null;
    $('live-panel').hidden = true;
    $('live-status').hidden = true;
    $('live-idle').hidden = false;
  });

  // Push our roster out whenever it changes, so other phones see a case
  // close as it happens rather than on the next heartbeat.
  function publish() {
    if (live) live.broadcast(snapshot());
  }

  // A roster can also arrive as a link, so sharing works through any app
  // that only passes URLs around.
  function importFromUrl() {
    var frag = location.hash ? decodeURIComponent(location.hash.slice(1)) : '';
    if (!frag) return;

    var handled = false;

    // An invite to the live channel. Prefilled rather than auto-joined —
    // joining pulls down about a megabyte, which is not something to do to
    // somebody's phone without them tapping a button.
    if (frag.indexOf('squad=') === 0) {
      var rest = frag.slice('squad='.length);
      var iss = null;
      var amp = rest.indexOf('&iss=');
      if (amp !== -1) {
        iss = decodeURIComponent(rest.slice(amp + 5));
        rest = rest.slice(0, amp);
      }
      pendingTicket = rest;
      $('live-ticket-in').value = pendingTicket;
      if (iss && BADGES.enabled()) BADGES.setExpectedIssuer(iss);
      handled = true;
    } else if (frag.indexOf(SYNC.TAG) !== -1) {
      var incoming = SYNC.decode(frag);
      if (incoming) { ingestRoster(incoming); handled = true; }
    }

    if (!handled) return;
    try { history.replaceState(null, '', location.pathname + location.search); }
    catch (e) { location.hash = ''; }
    return true;
  }

  /* An invite that arrives while the kit is already open only changes the
     fragment — the browser does not reload, so nothing would run. That is
     the likely case at a party, where guests open the site first and get
     invited afterwards. */
  window.addEventListener('hashchange', function () {
    if (!importFromUrl()) return;
    renderAll();
    show('squad');
    if (pendingTicket) {
      openSheet('live');
      liveStatus('connecting', 'Invite received. Tap “Join the channel”.');
      $('live-status').hidden = false;
    }
  });

  // ── Badge ──────────────────────────────────────────────────────────

  function renderCredential() {
    var row = $('badge-cred');
    if (!BADGES.enabled()) { row.hidden = true; return; }
    row.hidden = false;

    var mine = BADGES.badgeFor(state.badge);
    var mark = $('badge-cred-mark');
    if (mine) {
      mark.textContent = '✓';
      mark.className = 'badge-cred-mark is-ok';
      $('badge-cred-text').textContent =
        'Signed by Ms. O as ' + mine.rank + ', ' + mine.cases + ' cases';
    } else {
      mark.textContent = '◌';
      mark.className = 'badge-cred-mark';
      $('badge-cred-text').textContent = BADGES.expectedIssuer()
        ? 'Waiting for Ms. O to issue your badge'
        : 'Join a tube channel to get an issued badge';
    }
  }

  function renderBadge() {
    AV.draw($('badge-avatar'), myAvatarParams(), 8);
    renderCredential();
    renderAvatarPicker();
    $('badge-codename').textContent = 'Agent ' + state.codename;
    $('badge-realname').textContent = 'also known as ' + state.realName;
    $('badge-rank').textContent = rankFor(state.closed.length);
    $('badge-number').textContent = '13579-' + state.badge;
    $('badge-partner').textContent = state.partner ? 'Agent ' + state.partner : 'unassigned';
    $('badge-cases').textContent = state.closed.length + ' / ' + CASES.length;

    var stamps = $('badge-stamps');
    stamps.innerHTML = '';
    CASES.forEach(function (c, i) {
      var d = document.createElement('span');
      var earned = state.closed.indexOf(c.id) !== -1;
      d.className = 'stamp' + (earned ? ' is-earned' : '');
      d.textContent = earned ? '★' : (i + 1);
      d.title = instFor(c).title;
      stamps.appendChild(d);
    });
  }

  // ── Portrait picker ────────────────────────────────────────────────

  function setAvatar(params) {
    state.avatar = params === null ? null : AV.pack(params);
    save();
    renderAll();
    publish();
  }

  function renderAvatarPicker() {
    var wrap = $('avatar-picker');
    wrap.innerHTML = '';
    var mine = AV.pack(myAvatarParams());

    AV.PRESETS.forEach(function (preset) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-option' +
        (AV.pack(preset.params) === mine ? ' is-picked' : '');
      btn.title = preset.name;
      btn.setAttribute('aria-label', preset.name);

      var c = document.createElement('canvas');
      AV.draw(c, preset.params, 5);
      btn.appendChild(c);

      var cap = document.createElement('span');
      cap.className = 'avatar-caption';
      cap.textContent = preset.name;
      btn.appendChild(cap);

      btn.addEventListener('click', function () { setAvatar(preset.params); });
      wrap.appendChild(btn);
    });
  }

  $('btn-open-portrait').addEventListener('click', function () { openSheet('portrait'); });
  $('btn-open-live').addEventListener('click', function () { openSheet('live'); });
  $('btn-open-share').addEventListener('click', function () { openSheet('share'); });

  Array.prototype.forEach.call(document.querySelectorAll('[data-close-sheet]') || [],
    function (b) { b.addEventListener('click', function () { closeSheet(); }); });

  $('sheet-backdrop').addEventListener('click', function () { closeSheet(); });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSheet();
  });

  $('btn-avatar-random').addEventListener('click', function () {
    setAvatar(AV.randomParams());
  });

  $('btn-avatar-reset').addEventListener('click', function () {
    setAvatar(null);
  });

  $('btn-avatar-save').addEventListener('click', function () {
    var a = document.createElement('a');
    a.download = 'odd-squad-agent-' + state.codename.toLowerCase() + '.png';
    // Big enough to be a profile picture or a printed name tag.
    a.href = AV.toDataURL(myAvatarParams(), 24);
    a.click();
  });

  $('btn-reset').addEventListener('click', function () {
    if (!window.confirm('Turn in your badge and wipe this agent?')) return;
    state = blank();
    resetInstances();
    BADGES.forget();
    save();
    $('recruit-name').value = '';
    show('swearin');
  });

  // ── Oddness detector ───────────────────────────────────────────────

  var oddness = 0;
  var motionOn = false;

  function bumpOddness(amount) {
    if (oddness >= 100) return;
    oddness = Math.min(100, oddness + amount);
    $('meter-fill').style.width = oddness + '%';
    $('meter-read').textContent = Math.round(oddness) + '% odd';
    if (oddness >= 100) {
      var list = DATA.ODD_FINDINGS;
      var f = $('detector-finding');
      f.textContent = '⚠️ ' + list[Math.floor(Math.random() * list.length)];
      f.hidden = false;
      if (navigator.vibrate) navigator.vibrate([60, 40, 60, 40, 120]);
    }
  }

  function resetDetector() {
    oddness = 0;
    $('meter-fill').style.width = '0%';
    $('meter-read').textContent = '0% odd';
    $('detector-finding').hidden = true;
  }

  function onMotion(e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a) return;
    var mag = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0);
    // Gravity alone reads ~10, so only count a real shake.
    if (mag > 18) bumpOddness(3);
  }

  // iOS needs an explicit permission grant, and it must come from a tap.
  function enableMotion() {
    if (motionOn) return;
    var DME = window.DeviceMotionEvent;
    if (!DME) return;
    if (typeof DME.requestPermission === 'function') {
      DME.requestPermission().then(function (res) {
        if (res === 'granted') {
          window.addEventListener('devicemotion', onMotion);
          motionOn = true;
        }
      }).catch(function () { /* tapping still works */ });
    } else {
      window.addEventListener('devicemotion', onMotion);
      motionOn = true;
    }
  }

  $('btn-detector').addEventListener('click', function () {
    resetDetector();
    openSheet('detector');
  });
  $('detector-back').addEventListener('click', function () { closeSheet(); });
  $('btn-shake').addEventListener('click', function () {
    enableMotion();
    if (oddness >= 100) { resetDetector(); return; }
    bumpOddness(9);
  });

  // ── Wiring ─────────────────────────────────────────────────────────

  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
    t.addEventListener('click', function () {
      renderAll();
      show(t.dataset.goto);
    });
  });

  function overlay(emoji, title, body, onClose) {
    $('overlay-emoji').textContent = emoji;
    $('overlay-title').textContent = title;
    $('overlay-body').textContent = body || '';
    $('overlay').hidden = false;
    $('overlay-close').onclick = function () {
      $('overlay').hidden = true;
      if (onClose) onClose();
    };
  }

  function renderAll() {
    renderHQ();
    renderGadgets();
    renderTube();
    renderSquad();
    renderBadge();
    updateSyncDot();
  }

  /* Small debug surface. Handy mid-party ("give this agent every gadget",
     "what code sends the juice box?") and it is what the test suite drives. */
  window.__oddsquad = {
    get state() { return state; },
    makeBadge: makeBadge, makeCodename: makeCodename, rankFor: rankFor,
    makeTubeCode: makeTubeCode, readTubeCode: readTubeCode,
    gadgets: GADGETS, cases: CASES,
    get roster() { return currentRoster(); },
    exportRoster: function () { return SYNC.encode(currentRoster()); },
    importRoster: function (str) {
      var r = SYNC.decode(str);
      if (!r) return false;
      ingestRoster(r); renderAll(); return true;
    },
    grantAll: function () {
      state.gadgets = GADGETS.map(function (g) { return g.id; });
      state.closed = CASES.map(function (c) { return c.id; });
      save(); renderAll(); show('badge');
    },
    save: save,
    badges: BADGES,
  };

  importFromUrl();

  if (state.badge) { renderAll(); show('hq'); }
  else { show('swearin'); }

  // Service workers need a real origin, so skip it on a file:// copy.
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
