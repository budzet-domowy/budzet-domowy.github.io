// Zapisuje pliki aplikacji w urządzeniu, żeby działała bez internetu. Nie dotyka Twoich danych.
// Nowa wersja (zmieniony numer) pobiera się w całości albo wcale, więc pliki nigdy się nie mieszają.
const CACHE = "budzet-domowy-v17";
const FILES = ["./", "index.html", "style.css", "wyglad.js", "obliczenia.js", "doradca.js", "app.js", "manifest.webmanifest",
  "ikony/icon-192.png", "ikony/icon-512.png", "ikony/apple-touch-icon.png"];
self.addEventListener("install", e =>
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e =>
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("budzet-domowy-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
