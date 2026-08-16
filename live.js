/* Live squad sync over iroh-gossip.
 *
 * This module is loaded with a dynamic import() and ONLY when a guest asks
 * to go live. The wasm bundle is about 1 MB gzipped, which is fine for a
 * one-off opt-in but would be indefensible on the critical path of a party
 * app that has to open instantly on a phone with two bars. Everything in
 * the kit works without ever loading this file.
 *
 * The transport does no reconciliation whatsoever. It broadcasts the roster
 * blob and hands whatever arrives to importRoster(). That is only safe
 * because the roster is a CRDT: gossip is unordered and at-least-once, and
 * merge is commutative, associative and idempotent, so duplicates and
 * out-of-order delivery are non-events. See sync.js.
 */

// Gossip does not replay history, so a phone that joins late hears nothing
// until somebody speaks. Re-broadcasting on a timer is what lets stragglers
// catch up, and re-sending a roster costs nothing because merging is
// idempotent.
const HEARTBEAT_MS = 20000;

/* Browser iroh is relay-only — no UDP from the sandbox means no
   hole-punching and no mDNS — so every connection has to reach a relay on
   the public internet. With no signal it does not fail, it simply never
   finishes, which on screen is an indistinguishable "Binding an endpoint…"
   forever. Give up out loud instead. */
const CONNECT_TIMEOUT_MS = 18000;

export async function connect(opts) {
  const onEvent = opts.onEvent || function () {};
  const onStatus = opts.onStatus || function () {};

  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('offline')), CONNECT_TIMEOUT_MS);
  });
  return Promise.race([openChannel(opts, onEvent, onStatus), timeout]);
}

async function openChannel(opts, onEvent, onStatus) {
  onStatus('loading', 'Loading the tube network…');

  // Relative to this module, so it still resolves from a Pages subdirectory.
  const wasm = await import('./net-pkg/oddsquad_net.js');
  await wasm.default();

  onStatus('connecting', 'Binding an endpoint…');
  const node = await wasm.SquadNode.spawn();

  const channel = opts.ticket
    ? await node.join(opts.ticket)
    : await node.create();

  const peers = new Set();
  let closed = false;

  // Pump the event stream in the background for the life of the page.
  const reader = channel.receiver.getReader();
  (async function pump() {
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done || closed) break;
        const ev = next.value;
        if (!ev) continue;

        if (ev.type === 'neighborUp') peers.add(ev.endpointId);
        else if (ev.type === 'neighborDown') peers.delete(ev.endpointId);

        onEvent(ev, peers.size);
      }
    } catch (err) {
      if (!closed) onStatus('error', 'The tube network dropped: ' + err);
    }
  })();

  async function broadcast(text) {
    if (closed) return;
    try { await channel.sender.broadcast(text); }
    catch (err) { onStatus('error', 'Could not broadcast: ' + err); }
  }

  const heartbeat = setInterval(function () {
    if (opts.snapshot) broadcast(opts.snapshot());
  }, HEARTBEAT_MS);

  onStatus('live', 'Connected.');
  if (opts.snapshot) broadcast(opts.snapshot());

  return {
    ticket: channel.ticket(),
    endpointId: node.endpointId(),
    broadcast: broadcast,
    peerCount: function () { return peers.size; },
    close: function () {
      closed = true;
      clearInterval(heartbeat);
      try { reader.cancel(); } catch (e) {}
      node.shutdown();
    },
  };
}
