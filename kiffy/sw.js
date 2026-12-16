/* Kiffy — service worker (portée /kiffy/) : l'app s'ouvre même avec un réseau faible ou sans réseau.
   Toujours le réseau d'abord (les nouveautés arrivent tout de suite), la copie en cache si hors ligne.
   Firebase / Google / le Worker Wallet ne passent jamais par ce cache.
   La coque est mise en cache SANS le « ?v= » : hors ligne, la dernière copie sert quelle que soit la version. */
const CACHE = "kiffy-v17";
const COQUE = ["./", "index.html", "installer.html", "kiffy.css", "kiffy-admin.js", "kiffy.js", "manifest.webmanifest", "icones/kiffy-192.png", "icones/kiffy-512.png",
  "../assets/js/jsQR.js", "../espace/config.js", "../assets/js/config.js", "../assets/js/wallet-config.js"];
// le SDK Firebase (version figée, donc identique pour toujours) : gardé aussi, pour que l'app s'ouvre sans réseau
const SDK = /^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\//;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(COQUE.map(u => c.add(new Request(u, { cache: "reload" })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => /^kiffy-v\d+$/.test(x) && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === "GET" && SDK.test(req.url)) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { if (res.ok || res.type === "opaque") { const copie = res.clone(); caches.open(CACHE).then(c => c.put(req, copie)); } return res; })));
    return;
  }
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then(res => { if (res.ok) { const copie = res.clone(); caches.open(CACHE).then(c => c.put(req, copie)); } return res; })
      .catch(() => caches.match(req).then(r => r || caches.match(req, { ignoreSearch: true }))
        .then(r => r || (req.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
