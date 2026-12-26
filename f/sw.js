/* =========================================================
   NFC WORK — CARTE FIDÉLITÉ : service worker des pages /f/ (Android seulement, enregistré par fid.js)
   1. /f/ecran/<carte>.webmanifest et ses icônes : servis depuis le cache « nfcw-ecran », rempli par la page
      (nom, logo ou initiale du commerce, carte du client). Une vraie adresse https : Chrome Android peut installer
      la carte comme une application, une icône par carte.
   2. Hors connexion : la page et ses fichiers sont gardés à chaque visite (réseau d'abord, cache si pas de réseau).
   Rien d'autre n'est touché : Firestore, Wallet, Functions passent directement.
   ========================================================= */
const RUN = "nfcw-f-1", ECRAN = "nfcw-ecran";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("nfcw-f-") && k !== RUN) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url), meme = u.origin === self.location.origin;
  // 📲 manifeste et icônes de la carte : préparés par la page
  if (meme && u.pathname.startsWith("/f/ecran/")) {
    e.respondWith(caches.open(ECRAN).then(c => c.match(u.pathname)).then(x => x || new Response("", { status: 404 })));
    return;
  }
  const police = u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (!(meme && (u.pathname.startsWith("/f/") || u.pathname.startsWith("/assets/"))) && !police) return;
  // la page de la carte (/f/?c=…, /f/?p=…) est gardée sous une seule clé
  const cle = r.mode === "navigate" && (u.pathname === "/f/" || u.pathname === "/f/index.html") ? "/f/" : r;
  e.respondWith((async () => {
    try {
      const res = await fetch(r);
      if (res.ok || res.type === "opaque") { const c = await caches.open(RUN); await c.put(cle, res.clone()).catch(() => {}); }
      return res;
    } catch (x) {
      const c = await caches.open(RUN);
      return (await c.match(cle)) || (await c.match(r, { ignoreSearch: true })) || Response.error();
    }
  })());
});
