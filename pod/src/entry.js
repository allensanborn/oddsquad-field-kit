/* The bundled surface of @pcd/pod that this app actually uses.
 *
 * Kept deliberately small: the app should not learn the POD library's API,
 * it should learn "issue a badge" and "check a badge". Everything below is
 * signing only — no GPC, no proving artifacts, nothing to download at use
 * time — so a badge can be issued and checked with the phone in airplane
 * mode, which is the whole point of a local digital object.
 *
 * Build with ../build-pod.sh. The bundle is committed so the deployed site
 * still has no build step.
 */

import {
  POD,
  deriveSignerPublicKey,
  encodePrivateKey,
  podEntriesToJSON,
  podEntriesFromJSON,
} from '@pcd/pod';

/* Who signs matters more than what is signed. A phone signing its own
   badge proves nothing — it could sign any badge it liked. So the host
   phone, the one that opens the tube channel, acts as Ms. O: it holds the
   only private key at the party and issues everyone else's badge. Her
   public key travels in the invite, so every agent can check every other
   agent's badge without talking to her. */

export function newIssuerKey() {
  var raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return encodePrivateKey(raw);
}

export function publicKeyFor(privateKey) {
  return deriveSignerPublicKey(privateKey);
}

// PODs hold typed values; everything here is a string or an int.
function toEntries(fields) {
  var entries = {};
  Object.keys(fields).sort().forEach(function (name) {
    var v = fields[name];
    entries[name] = typeof v === 'number'
      ? { type: 'int', value: BigInt(v) }
      : { type: 'string', value: String(v) };
  });
  return entries;
}

function fromEntries(entries) {
  var out = {};
  Object.keys(entries).forEach(function (name) {
    var v = entries[name].value;
    out[name] = typeof v === 'bigint' ? Number(v) : v;
  });
  return out;
}

/* A badge on the wire: entries, signature, and the key that signed it.
   JSON rather than anything clever — it rides the gossip channel, which
   has room, and being readable makes it debuggable at a party. */
export function issueBadge(privateKey, fields) {
  var pod = POD.sign(toEntries(fields), privateKey);
  return JSON.stringify({
    v: 1,
    e: podEntriesToJSON(pod.content.asEntries()),
    s: pod.signature,
    k: pod.signerPublicKey,
  });
}

/* Returns { ok, reason, fields, issuer }. Never throws on bad input: a
   mangled badge is an expected condition, not an error. */
export function verifyBadge(serialized, expectedIssuer) {
  var parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch (e) {
    return { ok: false, reason: 'not a badge' };
  }
  if (!parsed || parsed.v !== 1 || !parsed.e || !parsed.s || !parsed.k) {
    return { ok: false, reason: 'not a badge' };
  }

  var pod;
  try {
    pod = POD.load(podEntriesFromJSON(parsed.e), parsed.s, parsed.k);
  } catch (e) {
    return { ok: false, reason: 'malformed' };
  }

  if (!pod.verifySignature()) {
    return { ok: false, reason: 'signature does not check out' };
  }

  /* A valid signature only says SOMEBODY signed this. Without pinning the
     issuer, an agent could mint their own key, sign their own badge and
     present a perfectly valid POD — which is exactly the hole that makes
     self-signed credentials meaningless. */
  if (expectedIssuer && parsed.k !== expectedIssuer) {
    return { ok: false, reason: 'signed by someone who is not Ms. O' };
  }

  return {
    ok: true,
    issuer: parsed.k,
    contentID: pod.contentID.toString(),
    fields: fromEntries(pod.content.asEntries()),
  };
}

export var VERSION = 1;
