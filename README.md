# Odd Squad Field Kit

A phone-sized web app for an Odd Squad themed birthday party. Guests get sworn in as agents of Precinct 13579, work a ramp of eleven math case files, and earn a `-inator` gadget for each one. Everyone's problems are different, so nobody can copy their neighbour.

Local-first throughout. The whole kit runs with the phone in airplane mode, gadgets pass between phones with no network at all, and the squad leaderboard is a CRDT that merges cleanly whenever devices get back in touch — in any order, over any channel.

Static files only, no backend. The core kit has no build step and no dependencies; the optional live-sync transport is a small Rust/wasm crate whose build output is committed, so deploying is still just copying files.

## Running it

Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8899
```

Then visit <http://localhost:8899/>.

It also works straight from a `file://` copy — the scripts are classic scripts, not modules, on purpose. Only the service worker (the offline cache) needs a real origin.

## Deploying to GitHub Pages

Pages needs a **public** repo unless the account has a paid plan. From a clone of a public repo, drop these files at the root, then:

```sh
gh repo create <name> --public --source=. --push
gh api -X POST repos/<owner>/<name>/pages -f 'source[branch]=main' -f 'source[path]=/'
```

The site lands at `https://<owner>.github.io/<name>/`. Turn that URL into a QR code and tape it to the snack table.

Nothing here reads a hostname or an absolute path, so it works from a subdirectory without changes.

## How the party flow works

1. **Swear in.** A guest types their real name. The kit hashes it into an O-codename and an odd 4-digit badge number (Precinct 13579 does not deal in even numbers), so the same kid reloading the page comes back as the same agent.
2. **Close cases.** Eleven case files, ordered easiest to hardest so a mixed-age party self-sorts. Nothing is locked and nothing can be failed — a wrong answer just says try again, and Ms. O gives a hint on request. **Every agent gets different numbers** — see below.
3. **Earn gadgets.** One `-inator` per closed case, plus a rank promotion every couple of cases.
4. **Use the tubes.** The phone-to-phone bit, below.
5. **Finish.** All eleven cases closed promotes the agent to Director of Precinct 13579.

## The tubes (phone to phone, no network)

Two things travel between phones, both by one kid reading characters out loud and another typing them in. That is the whole transport layer. It needs no pairing, no camera, no permissions, no signal, and works between an iPhone and an Android tablet and a borrowed laptop.

**Partner up** — each agent reads out their badge number and types in their partner's. The final case is an addition problem over the two badge numbers, so it cannot be solved alone. A kid with nobody to pair with can borrow a partner from Ms. O rather than getting stuck.

**Send a gadget** — pick a gadget, the kit prints a code like `O-K7C4`, the other agent types it in. The gadget genuinely leaves the sender's drawer, so trades are real.

Code format is `O-` plus four characters from a 31-character alphabet with the lookalikes (`0O1IB8`) removed. Character 0 encodes which gadget, 1 and 2 are noise so the same gadget looks different each time, and 3 is a checksum. Input is forgiving: case, spaces, and the `O-` prefix are all optional.

Codes are guessable by design. A party is not a threat model, and a kid who works out the encoding has earned the gadget.

## The squad roster (local-first sync)

The roster is the leaderboard, and it is a CRDT — a map of badge number to a grow-only set of closed case IDs, stored as a bitmask.

That one decision is what makes offline-first work. Merging is a set union per badge, which is **commutative, associative and idempotent**, so two phones can exchange rosters in any order, in either direction, any number of times, and converge on the same answer. There are no clocks and no last-writer-wins, so a tablet with the wrong system time cannot corrupt anybody's progress. A kid only ever closes cases and never un-closes them, so the progress really is monotonic — the semilattice is honest, not a trick.

`test.mjs` asserts all three laws against 200 randomly generated roster pairs each, plus a convergence check that gossips the same three rosters along two different paths.

Your own row is always read from local state rather than merged in, so a roster you receive can advance your friends but never rewrite you.

### The wire format

```
OSQ1~7351.12.511.9042~1953.3.27
     │    │   │    └── packed portrait, omitted when it is the badge default
     │    │   └─────── bitmask of closed cases
     │    └─────────── index into O_NAMES, so the codename costs 1-2 chars
     └──────────────── badge number
```

Plain text on purpose: it survives a group chat, a URL fragment, and being read aloud. Twenty agents come to **244 characters** — small enough for a text message, a URL, or a QR code.

Real names are never encoded, only the codename index. Sharing a roster shares "Agent Olympia, 5/9", never a child's actual name.

### Getting a roster from one phone to another

Anything that moves a short string works. Built in today:

- **Copy the squad file** and paste it into a group chat, then anyone pastes it back in
- **A link** — put the blob after `#` and the app merges it on load, then strips it from the URL
- **The system share sheet**, where the browser supports it

All of these work offline. Save the file up and merge it whenever you are back on wifi.

### Adding a transport

Transport is deliberately not `sync.js`'s problem. A transport needs exactly two calls:

```js
// outbound
const blob = window.__oddsquad.exportRoster();   // "OSQ1~7351.12.511~…"

// inbound
window.__oddsquad.importRoster(blob);            // merges, re-renders, returns bool
```

Because merge is a CRDT, a transport needs no ordering guarantees, no delivery guarantees, no dedup, and no conflict handling. It can drop messages, deliver them twice, or deliver them out of order, and the roster still converges. That is the whole reason the data model was worth getting right first.

`live.js` is exactly that, in about 90 lines: it broadcasts on a timer and on every case close, and hands every payload it receives straight to `importRoster`. There is no reconciliation code in it at all, because there is nothing for reconciliation to do.

## Live sync over iroh-gossip

The **Live tube network** button connects the squad over [iroh](https://www.iroh.computer/) gossip. One phone opens a channel and gets an invite link; everyone else opens it and scores then update by themselves.

Gossip is unordered and at-least-once, which is precisely the delivery contract the roster CRDT already tolerates. That is why the Rust side is thin — it moves opaque strings and nothing more.

Some things worth knowing:

- **Browsers cannot hole-punch.** No UDP from the sandbox, so iroh runs relay-only here. Traffic stays end-to-end encrypted; n0's public relays forward bytes they cannot read. For a 244-byte roster this costs nothing.
- **Relays are free and hardcoded.** n0 runs them. There is no server to stand up.
- **Tickets carry full `EndpointAddr`s, not bare `EndpointId`s.** An id alone makes the joining phone resolve it through DNS/pkarr discovery first, and if that has not landed the dial fails immediately with `No addressing information available`. Shipping the relay URL in the ticket takes the lookup off the critical path. Relay addresses only — browsers cannot use direct IPs, and the ticket wants to fit in a QR code.
- **The bundle is ~3 MB (1.1 MB gzipped) and loads on demand.** It is never precached, so guests who never switch it on pay nothing, and the service worker caches it only once somebody opts in.

### Building the wasm

`net-pkg/` is committed so the site stays a pile of static files. Rebuild only when `net/src/lib.rs` changes:

```sh
./build-net.sh
```

One-time setup:

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
rustup target add wasm32-unknown-unknown
brew install wasm-pack llvm
```

**Homebrew LLVM is not optional.** `ring` compiles C and Apple's bundled clang has no WebAssembly target, so the build dies with `No available targets are compatible with triple wasm32-unknown-unknown`.

Modelled on the browser examples in [iroh-examples](https://github.com/n0-computer/iroh-examples); see also [iroh's WebAssembly docs](https://docs.iroh.computer/languages/wasm-browser).

### Testing it

`e2e/gossip.mjs` drives two real browser contexts through the whole path and asserts a roster crosses between them over n0's relays. See `e2e/README.md`.

## Nobody gets the same questions

A case is a **slot**, not a fixed question. Each slot holds one or more variants, and a variant builds its actual numbers from a generator seeded by the agent's badge. So:

- two children sitting together get different problems and cannot copy an answer across
- the same child reloading gets *their* problem back, which matters because progress, hints and the roster all key off case id
- everyone still gets the same kind of problem at the same difficulty, so the ramp stays fair and the leaderboard stays comparable

Across the 4500 possible badges, the slots produce this many distinct problems each:

```
244, 42, 243, 64, 89, 54, 70, 92, 244, 244
```

Slot 2 is the lowest because "count the things" only has so many honest forms; it varies the object and the count. `test.mjs` asserts a floor on this — the doubling slot originally produced only 4 distinct problems and the test caught it.

Editing lives in `cases.js`. A variant is a function of a seeded RNG returning the dynamic half of a case:

```js
function (r) {
  var step = pick(r, [2, 3, 5, 10]);
  var start = step * int(r, 1, 8);
  return {
    kind: 'number',
    title: 'Tube Malfunction',
    dispatch: '…',
    art: [start, start + step, start + step * 2, start + step * 3].join(' → ') + ' → ❓',
    prompt: 'What number is the missing tube?',
    answer: start + step * 4,
    hint: '…',
  };
}
```

Add a variant to a slot's `variants` array and it enters the rotation. Ranks scale off `CASES.length`, so adding a whole slot cannot silently make the top rank unreachable.

## Joining a squad: the QR code

The roster only shows agents you have actually heard from, so the question that matters is how ten phones get onto one channel. A squad invite is a ~220 character URL — no child is typing that, and passing one phone around does not scale.

So the host taps **Open a tube channel** and the app renders a QR. Everyone else points a camera at it and taps the notification. That is the whole join flow.

`qr.js` is a small self-contained encoder — byte mode, error correction level M, versions 1-15. Level M rather than L because the thing being scanned is a phone screen held by a six-year-old at an angle. It is verified by *decoding* what it draws with the browser's own `BarcodeDetector` (`node test-qr.mjs`, 20 checks), because an encoder that only agrees with itself proves nothing.

An invite arriving while the kit is already open only changes the URL fragment, so the app also listens for `hashchange` — without that, a guest who already had the site open would tap the link and silently nothing would happen.

## Pixel portraits

Every agent gets a 16x16 pixel portrait. It derives from the badge number, so it costs **zero bytes to share** and two phones independently draw the same face for the same agent. Roughly 4100 of the 4500 possible badges produce a visually distinct portrait.

Guests can override it: six presets, a shuffle button, and a save-as-PNG for a printed name tag or a profile picture. A customised portrait packs into a 17-bit integer, which is the only thing that has to travel, appended as an optional fourth field on the roster row.

**These are drawn from scratch, not traced or downscaled from the show.** What actually reads as "Odd Squad" is the uniform — a kid in a dark suit with a bright tie and an earpiece — so `avatar.js` encodes that as a character-map template and varies palette and features on top. Nothing here is a derivative of anybody's copyrighted character art, which matters because this repo is public.

To add features, extend `FIELDS` in `avatar.js` and the packer widens automatically. Keep the total under 17 bits or bump the ceiling in `sync.js`'s decoder; `test.mjs` asserts the bound.

## One screen, sheets on top

The kit used to be five long scrolling pages. It is now five screens that each fit on a phone without scrolling, with secondary things sliding up over them as sheets — the pattern from [pokedex.org](https://github.com/nolanlawson/pokedex.org), whose detail panel overlays its list rather than replacing it.

What that buys: **opening a case no longer loses HQ**. Your progress bar and the ten other cases stay visible behind the sheet, so a child can see what is left without navigating back. The sheet also pins Hint and Check to a footer, so the answer button never scrolls away behind a keypad.

Sheets: case file, tube ticket, live network, squad file, portrait picker, oddness detector. All dismiss on backdrop tap, Escape, or their own back button.

The animation discipline is worth stating because it is easy to get wrong:

```js
el.style.willChange = 'transform';     // before the animating frame
raf2(function () {                     // two rAFs, not one
  el.classList.add('animating');       // adds the transition
  el.classList.add('is-open');         // flips the transform
});
```

Two `requestAnimationFrame`s, not one. With a single frame the browser coalesces "make it visible at translateY(101%)" and "move it to 0" into one style change, and there is nothing left to animate — the sheet just appears. Only `transform` and `opacity` transition, so it stays on the compositor instead of relaying out every frame, which matters on the cheap Android tablets a party is full of. Verified by sampling the transform mid-flight (`e2e/anim.mjs`-style): 675 → 419 → 179 → 56 → 0.

**What was not copied:** pokedex.org runs its app in a web worker and patches the DOM through virtual-dom because it renders 700+ sprite cards. This kit has eleven cases and a short roster. Importing that architecture would be cargo-culting a solution to a problem we do not have.

## Signed badges (feature-flagged, off by default)

An experiment in [local digital objects](https://pod.org/): the badge as a credential you hold, that anyone can check offline, with no server involved.

Turn it on with `?pod=1` (it sticks), off with `?pod=0`.

**Ms. O is whoever opens the tube channel.** That phone generates an issuer keypair, publishes the public key in the invite, and issues every agent on the roster a signed badge POD — "badge 7351, Agent Olympia, Senior Agent, 7 cases". Any phone can then verify any badge against a key it already has, offline, forever.

The design decision that makes this mean anything is that **there is an issuer at all**. A phone signing its own badge proves nothing — it could equally sign itself Director. So `verifyBadge` pins the expected issuer and rejects an otherwise perfectly valid self-signed POD. That rejection is the feature; everything else is plumbing.

```js
const forged = issueBadge(someRandomKey, { ...fields, rank: 'Director of Precinct 13579' });
verifyBadge(forged)          // → ok: true   (internally consistent!)
verifyBadge(forged, msOPub)  // → ok: false, "signed by someone who is not Ms. O"
```

**What this is not: security.** A child who wants a better score can still edit localStorage, and Ms. O's phone will cheerfully issue a badge for whatever the roster claims. It makes a badge *attributable*, not *true*. It is here because it is a good way to learn the technology on a real app, not because it protects anything.

Signing only — no GPC, no zero-knowledge proofs, no proving artifacts. That keeps it honest about offline: a badge can be issued and checked in airplane mode. Selective disclosure ("prove rank ≥ Senior without revealing which agent you are") is the obvious next step and would pull in megabytes of downloadable circuit artifacts.

Numbers: 55 KB gzipped, 259 bytes per badge, 17ms to issue, 12ms to verify.

### Cost when unused

`badges.js` (6 KB) always loads; the POD bundle is dynamically imported and **is not fetched at all** until you actually join a channel — verified in `e2e/flag.mjs`, which walks every screen with the flag both off and on and asserts the bundle never appears in the network log.

### Building it

`pod-pkg/` is committed so the site keeps its no-build-step property:

```sh
cd pod && npm install
cd .. && ./build-pod.sh
```

Two packaging traps, both recorded because they cost real time:

- **`buffer` must be aliased to the npm package explicitly.** Left alone, esbuild treats it as a Node builtin and emits an empty module, so `js-sha256`'s `require('buffer').Buffer` comes back `undefined` and the bundle dies on first use.
- **The tests run in Chrome, not Node.** That same hashing library takes a Node-only path when `window` is absent, so a Node test would exercise code the app never runs.

### Testing

```sh
node test-pod.mjs        # 14 checks — issuance, and every forgery I could think of
node e2e/pod.mjs         # two browsers: Ms. O issues, B verifies, a forgery bounces
node e2e/flag.mjs        # the flag is honest about what it downloads
```

## Files

| File | What it is |
| --- | --- |
| `index.html` | All screens, toggled with the `hidden` attribute |
| `style.css` | Dark agency navy and badge gold, thumb-sized targets |
| `cases.js` | Case files, gadgets, ranks, O-names, detector findings — **edit this to change the puzzles** |
| `avatar.js` | Procedural pixel-portrait generator: template, palettes, packing |
| `qr.js` | Self-contained QR encoder for squad invites |
| `badges.js` | Signed-badge feature flag, issuance and verification (off by default) |
| `pod/` | Build inputs for the POD bundle |
| `pod-pkg/` | Committed POD bundle, so the site needs no build step |
| `test-pod.mjs` | POD credential tests, run in Chrome |
| `test-qr.mjs` | Decodes generated QR codes with a real reader |
| `sync.js` | The roster CRDT, its wire format, and merge. No transport, on purpose |
| `app.js` | State, rendering, answer checking, tube codes, roster UI |
| `live.js` | Lazy-loaded glue for the iroh-gossip transport |
| `net/` | Rust crate: the wasm gossip transport. Build it with `./build-net.sh` |
| `net-pkg/` | Committed wasm build output, so Pages needs no build step |
| `e2e/` | Two-browser live-sync test |
| `sw.js` | Cache-first service worker; bump `CACHE` to ship an update |
| `test.mjs` | Offline smoke test, `node test.mjs` |
| `icon.svg` | Home-screen icon |

## Editing the puzzles

Everything a host would want to change lives in `cases.js`. A case looks like this:

```js
{
  id: 'c5',
  number: '13579-E',
  title: "Ms. O's Snack Order",
  dispatch: 'What Ms. O says when she hands you the case.',
  kind: 'number',
  art: '🧃🧃🧃🧃',
  prompt: 'How many tokens total?',
  answer: 12,
  hint: 'Count by 3s, one time for each juice box.',
  gadget: 'juice-box',
}
```

Four `kind`s are available:

- `choice` — one right answer from a list of buttons
- `multi` — tap all that apply; `answer` is an array
- `number` — an on-screen keypad, so no mobile keyboard fights
- `order` — tap chips into a tray in the right sequence; `answer` is the ordered array

`partner` is a fifth kind used once, for the final case, and computes its answer from the two badge numbers.

Add or remove cases freely — the progress bar, badge stamps, and rank thresholds all read from the array length. If you add cases, check that the last entry in `RANKS` is still reachable; `test.mjs` asserts this.

## Testing

```sh
node test.mjs
```

55 checks. Runs the real `cases.js`, `avatar.js`, `sync.js` and `app.js` against a stub DOM, so it tests the shipping code. It covers the failure modes that would actually spoil a party:

- **the app rejecting a correct answer.** Every case is solved by driving its real widgets — tapping keypad keys, toggling option tiles, ordering chips — and then the real check handler. Wrong answers must bounce without closing the case, and a case must be retryable after one.
- **art that contradicts the answer.** A `❓` in the art has to *be* the answer. In a sequence it must be last and the sequence must continue into it (counting repeated emoji, so `🥪🥪` reads as 2); in an equation, substituting the answer must make the equation true. Checked across every generated instance of every variant, not one literal.
- **generated cases going wrong at the edges** — 2684 instances are built and checked for options containing their answer, sorted orders being real permutations, counting art holding exactly as many items as the answer, whole positive answers, and the lineup clues singling out exactly one suspect.
- a tube code delivering the wrong gadget — every single-character corruption of every code is tried, currently 0 of 1080 mis-deliver
- two children colliding on the same badge number (worst case over 500 simulated parties of 20: 2)
- the three CRDT laws, against 200 random roster pairs each, plus convergence along two different gossip paths
- a roster blob surviving being pasted out of a chat or a URL, and carrying no real names
- packed portraits round-tripping, staying inside 17 bits, and clamping rather than throwing on garbage input

The solve tests are mutation-checked: breaking the number comparison, the multi-select comparison, the ordering comparison, or gadget awards each makes them fail.

## Privacy

Everything stays in `localStorage` on the device. No analytics, no fonts, no CDN, no third-party requests of any kind.

The only text a guest enters is a first name, and **it never leaves the phone** — not even when sharing a roster. The name is hashed locally into a codename and a badge number, and only those travel. A shared squad file says "Agent Olympia, badge 13579-7351, 5 of 9" and contains no way to recover the child's real name.

## Notes

The show is *Odd Squad* (PBS Kids / Fred Rogers Productions). This is unofficial fan-made party material and uses no assets from the show — the visual language is built from scratch out of CSS.
