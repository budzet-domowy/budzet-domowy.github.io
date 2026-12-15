// Zapisuje pliki aplikacji w urządzeniu, żeby działała bez internetu. Nie dotyka Twoich danych.
const CACHE = "budzet-domowy-v6";
const FILES = ["./", "index.html", "style.css", "obliczenia.js", "app.js", "manifest.webmanifest",
  "ikony/icon-192.png", "ikony/icon-512.png", "ikony/apple-touch-icon.png"];
self.addEventListener("install", e =>
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e =>
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("budzet-domowy-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
// Najpierw wersja zapisana w urządzeniu, a w tle pobierana jest nowsza na następne otwarcie
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  const fresh = fetch(e.request.url, { cache: "no-cache" }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(e.request, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fresh));
});
