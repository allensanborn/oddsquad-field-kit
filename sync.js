/* Squad roster sync.
 *
 * The roster is a CRDT, specifically a map of badge number -> grow-only set
 * of closed case IDs. That choice does the heavy lifting: merging is a set
 * union, which is commutative, associative and idempotent, so two phones can
 * exchange rosters in any order, any number of times, in either direction,
 * over any channel, and land on the same answer. There are no clocks and no
 * last-writer-wins, so a phone with a wrong system time cannot corrupt
 * anyone's progress — which matters when the devices are a hand-me-down
 * tablet and somebody's dad's work phone.
 *
 * A kid only ever closes cases, never un-closes them, so progress is
 * genuinely monotonic and the semilattice is honest rather than a trick.
 *
 * TRANSPORT IS DELIBERATELY NOT THIS FILE'S PROBLEM. Anything that can move
 * a short string between two devices is a valid transport: a paste into a
 * group chat, a URL, a QR code, or an iroh-gossip topic. A transport needs
 * exactly two calls — `OS_SYNC.export()` to get a string out, and
 * `OS_SYNC.receive(str)` to put one in. See README "Adding a transport".
 */

(function () {
  'use strict';

  var TAG = 'OSQ1';
  var ROSTER_KEY = 'oddsquad.roster.v1';

  function store() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  // ── Wire format ─────────────────────────────────────────────────────
  //
  // OSQ1~7351.12.511.9042~1953.3.27
  //      │    │   │    └── packed portrait, omitted when it is the badge default
  //      │    │   └─────── bitmask of closed cases
  //      │    └─────────── index into O_NAMES, so the codename travels in 1-2 chars
  //      └──────────────── badge number
  //
  // The portrait field is optional and usually absent: a portrait derives
  // from the badge number, so only a customised one costs any bytes.
  //
  // Plain text on purpose. It survives a group chat, a URL fragment and a
  // read-aloud, it is short enough to eyeball, and base64 would only have
  // made it longer and harder to debug at a party. Real names are never
  // encoded — only the codename index — so sharing a roster does not share
  // a single child's actual name.

  function encode(roster) {
    var parts = [TAG];
    Object.keys(roster).sort().forEach(function (badge) {
      var e = roster[badge];
      var row = badge + '.' + e.o + '.' + e.mask;
      if (e.av !== null && e.av !== undefined) row += '.' + e.av;
      parts.push(row);
    });
    return parts.join('~');
  }

  function decode(str) {
    if (typeof str !== 'string') return null;
    var text = str.trim();

    // Tolerate a full shared URL, not just the bare payload.
    var at = text.indexOf(TAG);
    if (at === -1) return null;
    text = text.slice(at);

    // Stop at anything a chat app might have glued on.
    text = text.split(/[\s"'<>]/)[0];

    var parts = text.split('~');
    if (parts.shift() !== TAG) return null;

    var roster = {};
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var bits = parts[i].split('.');
      if (bits.length !== 3 && bits.length !== 4) return null;
      var badge = bits[0];
      var o = Number(bits[1]);
      var mask = Number(bits[2]);
      if (!/^[0-9]{4}$/.test(badge)) return null;
      if (!isFinite(o) || o < 0 || o > 999) return null;
      if (!isFinite(mask) || mask < 0 || mask > 0xffffff) return null;

      var av = null;
      if (bits.length === 4) {
        av = Number(bits[3]);
        if (!isFinite(av) || av < 0 || av > 0x1ffff) return null;
      }
      roster[badge] = { badge: badge, o: o, mask: mask, av: av };
    }
    return roster;
  }

  // ── The merge ───────────────────────────────────────────────────────

  /* Union per badge. `mine` wins on the codename only because it was seen
     first, which keeps merge deterministic; the mask is a real union so
     neither side can lose a closed case. */
  function merge(a, b) {
    var out = {};
    [a, b].forEach(function (src) {
      Object.keys(src || {}).forEach(function (badge) {
        var e = src[badge];
        if (!out[badge]) {
          out[badge] = { badge: badge, o: e.o, mask: e.mask, av: e.av };
        } else {
          out[badge].mask = out[badge].mask | e.mask;
          /* Two rosters can only disagree about a codename if two different
             children hashed to the same badge. Taking the lower index is an
             arbitrary tie-break, but it is the arbitrariness that matters:
             picking "whichever I saw first" would make merge depend on
             argument order, and then two phones could disagree forever. */
          out[badge].o = Math.min(out[badge].o, e.o);
          // Same argument as the codename: an order-independent tie-break,
          // so two phones cannot disagree forever. A null (badge default)
          // loses to an explicit portrait.
          if (out[badge].av === null || out[badge].av === undefined) {
            out[badge].av = e.av;
          } else if (e.av !== null && e.av !== undefined) {
            out[badge].av = Math.min(out[badge].av, e.av);
          }
        }
      });
    });
    return out;
  }

  // ── Local view ──────────────────────────────────────────────────────

  function maskFor(closed, cases) {
    var m = 0;
    for (var i = 0; i < cases.length; i++) {
      if (closed.indexOf(cases[i].id) !== -1) m |= (1 << i);
    }
    return m;
  }

  function countBits(m) {
    var n = 0;
    while (m) { n += m & 1; m >>= 1; }
    return n;
  }

  function localEntry(state, cases, oNames) {
    if (!state || !state.badge) return null;
    var o = oNames.indexOf(state.codename);
    return {
      badge: state.badge,
      o: o === -1 ? 0 : o,
      mask: maskFor(state.closed || [], cases),
      av: (state.avatar === undefined) ? null : state.avatar,
    };
  }

  function loadRoster() {
    var s = store();
    if (!s) return {};
    try {
      var raw = s.getItem(ROSTER_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) { return {}; }
  }

  function saveRoster(roster) {
    var s = store();
    if (!s) return;
    try { s.setItem(ROSTER_KEY, JSON.stringify(roster)); } catch (e) {}
  }

  window.OS_SYNC = {
    TAG: TAG,
    encode: encode,
    decode: decode,
    merge: merge,
    localEntry: localEntry,
    maskFor: maskFor,
    countBits: countBits,
    loadRoster: loadRoster,
    saveRoster: saveRoster,
  };
})();
