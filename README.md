# Odd Squad Field Kit

A phone-sized web app for an Odd Squad themed birthday party. Guests get sworn in as agents of Precinct 13579, work a ramp of nine math case files, and earn a `-inator` gadget for each one.

Local-first throughout. The whole kit runs with the phone in airplane mode, gadgets pass between phones with no network at all, and the squad leaderboard is a CRDT that merges cleanly whenever devices get back in touch — in any order, over any channel.

Static files only. No backend, no build step, no dependencies.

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
2. **Close cases.** Nine case files, ordered easiest to hardest so a mixed-age party self-sorts. Nothing is locked and nothing can be failed — a wrong answer just says try again, and Ms. O gives a hint on request.
3. **Earn gadgets.** One `-inator` per closed case, plus a rank promotion every couple of cases.
4. **Use the tubes.** The phone-to-phone bit, below.
5. **Finish.** All nine cases closed promotes the agent to Director of Precinct 13579.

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
OSQ1~7351.12.511~1953.3.27
     │    │   └── bitmask of closed cases
     │    └────── index into O_NAMES, so the codename costs 1-2 chars
     └─────────── badge number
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

**iroh-gossip is the natural fit here** and is a genuinely good match: a gossip topic is unordered and at-least-once, which is exactly the delivery contract a CRDT is happy with. It is not wired up because it is a bigger job than one evening:

- iroh compiles to Wasm and `iroh-gossip` has supported browsers since 0.33
- n0 run free public relays and hardcode them, so there is nothing to host
- browsers cannot hole-punch (no UDP from the sandbox), so it is relay-only — fine for a 244-byte roster
- but there is **no prebuilt npm package**. It needs a Rust toolchain and an application-specific wrapper crate exposing JS bindings via `wasm-bindgen`, built with `iroh = { version = "1", default-features = false }`

See [iroh's WebAssembly docs](https://docs.iroh.computer/languages/wasm-browser) and the browser chat example in [iroh-examples](https://github.com/n0-computer/iroh-examples). When that wrapper exists, wiring it in means calling `importRoster` on each gossip message and broadcasting `exportRoster()` on each case close. Nothing in `sync.js` or the UI has to change.

## Files

| File | What it is |
| --- | --- |
| `index.html` | All screens, toggled with the `hidden` attribute |
| `style.css` | Dark agency navy and badge gold, thumb-sized targets |
| `cases.js` | Case files, gadgets, ranks, O-names, detector findings — **edit this to change the puzzles** |
| `sync.js` | The roster CRDT, its wire format, and merge. No transport, on purpose |
| `app.js` | State, rendering, answer checking, tube codes, roster UI |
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

31 checks. Runs the real `cases.js`, `sync.js` and `app.js` against a stub DOM, so it tests the shipping code. It covers the failure modes that would actually spoil a party:

- a case whose stated answer cannot be reached through the UI
- a tube code that delivers the wrong gadget (it tries every single-character corruption of every gadget's code — currently 0 of 1080 mis-deliver)
- two children colliding on the same badge number (worst case over 500 simulated parties of 20: 2)
- the three CRDT laws, against 200 random roster pairs each, plus convergence along two different gossip paths
- a roster blob surviving being pasted out of a chat or a URL, and carrying no real names

## Privacy

Everything stays in `localStorage` on the device. No analytics, no fonts, no CDN, no third-party requests of any kind.

The only text a guest enters is a first name, and **it never leaves the phone** — not even when sharing a roster. The name is hashed locally into a codename and a badge number, and only those travel. A shared squad file says "Agent Olympia, badge 13579-7351, 5 of 9" and contains no way to recover the child's real name.

## Notes

The show is *Odd Squad* (PBS Kids / Fred Rogers Productions). This is unofficial fan-made party material and uses no assets from the show — the visual language is built from scratch out of CSS.
