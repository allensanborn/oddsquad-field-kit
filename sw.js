/* Cache-first service worker. The whole kit is seven small files, so we
   grab all of them on install and never touch the network again — which
   is the point: once a phone has loaded it once, the party can happen in
   a basement with no signal. Bump CACHE to ship an update. */

var CACHE = 'oddsquad-field-kit-v6';
var ASSETS = [
  './',
  'index.html',
  'style.css',
  'cases.js',
  'avatar.js',
  'qr.js',
  'sync.js',
  'badges.js',
  'app.js',
  'icon.svg',
  'manifest.webmanifest',
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;

  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;   // relays etc: leave alone

  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;

      return fetch(e.request).then(function (res) {
        /* The iroh wasm bundle is ~3 MB and deliberately not precached — it
           would turn a fast first load into a slow one for the majority of
           guests who never switch live sync on. Cache it once somebody
           actually opts in, so the second visit is instant. */
        if (res && res.ok && /\/(live\.js|net-pkg\/|pod-pkg\/)/.test(url.pathname)) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('index.html');
      });
    })
  );
});
