/* Cache-first service worker. The whole kit is seven small files, so we
   grab all of them on install and never touch the network again — which
   is the point: once a phone has loaded it once, the party can happen in
   a basement with no signal. Bump CACHE to ship an update. */

var CACHE = 'oddsquad-field-kit-v2';
var ASSETS = [
  './',
  'index.html',
  'style.css',
  'cases.js',
  'sync.js',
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
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).catch(function () {
        return caches.match('index.html');
      });
    })
  );
});
