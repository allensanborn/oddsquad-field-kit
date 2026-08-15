# Live sync end-to-end test

Drives two real browser contexts through the gossip transport and asserts a
roster crosses between them over n0's public relays. This is the only test
that exercises the wasm; `../test.mjs` covers everything else offline.

```sh
cd .. && python3 -m http.server 8899 &   # serve the kit
npm install
npm test
```

Needs network access and Google Chrome at the path in `gossip.mjs`.
