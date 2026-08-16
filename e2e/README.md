# Live sync end-to-end test

Drives two real browser contexts through the gossip transport and asserts a
roster crosses between them over n0's public relays. This is the only test
that exercises the wasm; `../test.mjs` covers everything else offline.

```sh
cd .. && python3 -m http.server 8899 &   # serve the kit
npm install
npm test          # gossip.mjs — two browsers, one gossip topic
node scan.mjs     # the full party flow: render a QR, decode it, join, sync
```

`scan.mjs` is the one that matters: agent B reads the QR off agent A's
screen with a real barcode decoder, follows it, joins, and receives A's
progress. No copy-paste anywhere, which is the flow the party actually uses.
Set `SITE=https://…` to run it against the deployed site.

`offline.mjs` cuts the network at the browser and proves the offline story:
the tube network gives up quickly instead of hanging, and two offline phones
still sync rosters by camera.

Needs network access and Google Chrome at the path in `gossip.mjs`.
