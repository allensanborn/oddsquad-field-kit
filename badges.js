/* Signed badge credentials — the feature-flagged half of the POD work.
 *
 * OFF BY DEFAULT. Turn it on with ?pod=1 (it sticks), off with ?pod=0.
 * Everything here is additive: with the flag off, not a byte of the POD
 * bundle is fetched and the kit behaves exactly as it did before.
 *
 * The model, which is the whole point:
 *
 *   Ms. O is whoever opens the tube channel. That phone generates an issuer
 *   keypair, keeps the private key, and publishes the public key in the
 *   invite. It then issues every agent on the roster a badge POD — a signed
 *   statement of "badge 7351, Agent Olympia, Senior Agent, 7 cases".
 *
 *   Any phone can then check any badge offline, against a key it already
 *   has. No server, no round trip, no network at verification time.
 *
 * Why an issuer at all: a phone signing its own badge proves nothing, since
 * it could equally sign itself Director. The signature only becomes
 * evidence once it is pinned to a key you have reason to trust — here, the
 * one that came with the invite you accepted.
 *
 * What this is NOT: security. A kid who wants a better score can still edit
 * localStorage, and Ms. O's phone will happily issue a badge for whatever
 * the roster claims. It makes a badge *attributable*, not *true*.
 */

(function () {
  'use strict';

  var FLAG_KEY = 'oddsquad.flags.pod';
  var KEY_STORE = 'oddsquad.pod.issuer.v1';
  var BADGE_STORE = 'oddsquad.pod.badges.v1';

  // Gossip carries rosters already; badges get their own prefix so the
  // receiver can tell them apart without guessing.
  var WIRE_PREFIX = 'OSB1~';

  function store() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  function read(key, fallback) {
    var s = store();
    if (!s) return fallback;
    try {
      var raw = s.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function write(key, value) {
    var s = store();
    if (!s) return;
    try { s.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  // ── The flag ────────────────────────────────────────────────────────

  function enabled() {
    return read(FLAG_KEY, false) === true;
  }

  function readFlagFromUrl() {
    var m = /[?&]pod=([01])/.exec(location.search);
    if (!m) return;
    write(FLAG_KEY, m[1] === '1');
  }

  // ── Lazy load ───────────────────────────────────────────────────────

  var lib = null;

  /* 55 KB gzipped is small next to the iroh bundle but still not something
     to spend on guests who never turn this on. */
  function load() {
    if (lib) return Promise.resolve(lib);
    return import('./pod-pkg/oddsquad_pod.js').then(function (mod) {
      lib = mod;
      return mod;
    });
  }

  // ── Issuer side (Ms. O's phone) ─────────────────────────────────────

  function issuerKey() {
    return read(KEY_STORE, null);
  }

  function ensureIssuerKey() {
    return load().then(function (pod) {
      var existing = issuerKey();
      if (existing) return existing;
      var key = pod.newIssuerKey();
      write(KEY_STORE, key);
      return key;
    });
  }

  function issuerPublicKey() {
    var key = issuerKey();
    if (!key || !lib) return null;
    return lib.publicKeyFor(key);
  }

  /* Issues one badge per agent on the roster. The host does this rather
     than each agent doing it for themselves, because a badge you issued
     yourself is not a credential. */
  function issueAll(rosterRows) {
    return ensureIssuerKey().then(function (key) {
      return rosterRows.map(function (row) {
        return lib.issueBadge(key, {
          precinct: '13579',
          badge: row.badge,
          codename: row.codename,
          rank: row.rank,
          cases: row.closed,
          portrait: row.portrait === null || row.portrait === undefined ? -1 : row.portrait,
        });
      });
    });
  }

  // ── Holder side (everyone) ──────────────────────────────────────────

  function expectedIssuer() { return read(KEY_STORE + '.expect', null); }
  function setExpectedIssuer(pub) { write(KEY_STORE + '.expect', pub); }

  function heldBadges() { return read(BADGE_STORE, {}); }

  /* A badge is only stored once it verifies. Keeping rejected ones around
     would mean re-checking them forever, and showing them would be worse:
     an unverified badge on screen looks exactly like a verified one to a
     six-year-old. */
  function accept(serialized) {
    if (!lib) return null;
    var issuer = expectedIssuer();
    var res = lib.verifyBadge(serialized, issuer);
    if (!res.ok) return res;

    var all = heldBadges();
    all[res.fields.badge] = { wire: serialized, fields: res.fields };
    write(BADGE_STORE, all);
    return res;
  }

  function badgeFor(badgeNumber) {
    var held = heldBadges()[badgeNumber];
    return held ? held.fields : null;
  }

  function isVerified(badgeNumber) {
    return !!heldBadges()[badgeNumber];
  }

  function forget() {
    var s = store();
    if (!s) return;
    try {
      s.removeItem(BADGE_STORE);
      s.removeItem(KEY_STORE);
      s.removeItem(KEY_STORE + '.expect');
    } catch (e) {}
  }

  // ── Wire ────────────────────────────────────────────────────────────

  function pack(serializedBadges) {
    return WIRE_PREFIX + JSON.stringify(serializedBadges);
  }

  function unpack(message) {
    if (typeof message !== 'string' || message.indexOf(WIRE_PREFIX) !== 0) return null;
    try {
      var parsed = JSON.parse(message.slice(WIRE_PREFIX.length));
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) { return null; }
  }

  window.OS_BADGES = {
    WIRE_PREFIX: WIRE_PREFIX,
    enabled: enabled,
    readFlagFromUrl: readFlagFromUrl,
    setEnabled: function (on) { write(FLAG_KEY, !!on); },
    load: load,
    loaded: function () { return !!lib; },
    ensureIssuerKey: ensureIssuerKey,
    issuerPublicKey: issuerPublicKey,
    issueAll: issueAll,
    expectedIssuer: expectedIssuer,
    setExpectedIssuer: setExpectedIssuer,
    accept: accept,
    badgeFor: badgeFor,
    isVerified: isVerified,
    heldBadges: heldBadges,
    forget: forget,
    pack: pack,
    unpack: unpack,
  };
})();
