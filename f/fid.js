/* =========================================================
   NFC WORK — CARTE FIDÉLITÉ (pages publiques, sans application)
     /f/?p=<programme>            inscription du client (QR d'inscription, NFC…)
     /f/?c=<carte>                la carte du client (à ajouter à l'écran d'accueil) ; après une visite
                                  enregistrée par le commerçant, le client peut dire qui l'a servi (une fois)
     /f/?e=<employé>              QR d'un employé : il voit ses points du mois (lecture seule, aucun gain possible)
   Anti-triche : seuls le commerçant (son compte) ou une visite réelle donnent des points.
   Firestore (lecture/écriture par l'API REST, règles « Fidélité » dans firestore.rules) :
     fidProgrammes/{pid}  réglages du commerce (écrits par l'admin NFC WORK)
     fidCartes/{cid}      cartes clients
     fidEmployes/{eid}    employés, points par mois { m: { "202610": 12 } }
   ========================================================= */
(function () {
  "use strict";
  const P = "projects/nfcwork-espace/databases/(default)/documents";
  const API = "https://firestore.googleapis.com/v1/";
  const KEY = "AIzaSyDFJGerneuM-Og0Hs9IKIcFqVbLlS9Yqjc";   // clé web publique (la même que espace/config.js)
  const SITE = "https://nfcwork.ma";
  const app = document.getElementById("app");
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = new URLSearchParams(location.search);
  const clean = (v, n) => String(v || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, n || 40);
  const pro = (() => { try { return localStorage.getItem("nfcwork-fid-pro") === "1" || localStorage.getItem("nfcwork-admin") === "1"; } catch (e) { return false; } })();
  const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  /* ---------- REST Firestore ---------- */
  const dec = v => {
    if (!v) return null;
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return v.doubleValue;
    if ("booleanValue" in v) return v.booleanValue;
    if ("timestampValue" in v) return v.timestampValue;
    if ("nullValue" in v) return null;
    if ("mapValue" in v) { const o = {}; const f = v.mapValue.fields || {}; for (const k in f) o[k] = dec(f[k]); return o; }
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
    return null;
  };
  const enc = v => typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
    : typeof v === "boolean" ? { booleanValue: v } : v && v.ts ? { timestampValue: v.ts } : { stringValue: String(v == null ? "" : v) };
  async function lire(chemin) {
    const r = await fetch(API + P + "/" + chemin + "?key=" + KEY, { cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("lecture " + r.status);
    const j = await r.json(), o = { id: chemin.split("/").pop() }; const f = j.fields || {};
    for (const k in f) o[k] = dec(f[k]);
    return o;
  }
  async function commit(writes) {
    const r = await fetch(API + P.replace(/\/documents$/, "/documents:commit") + "?key=" + KEY,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ writes: Array.isArray(writes) ? writes : [writes] }) });
    if (!r.ok) { const t = await r.text().catch(() => ""); const e = new Error("écriture " + r.status); e.status = r.status; e.body = t; throw e; }
    return r.json();
  }
  const nomDoc = chemin => P + "/" + chemin;
  const rid = n => { const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; const c = crypto.getRandomValues(new Uint8Array(n)); for (const x of c) s += a[x % a.length]; return s; };
  // Google Wallet (serveur nfcwork-wallet) : bouton « Ajouter » + mise à jour des points
  const WALLET = String(window.NFCW_WALLET || "").replace(/\/+$/, "");
  const IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  // 📲 Android : la carte s'ajoute à l'écran d'accueil comme une application (iPhone : rien ne change)
  const ANDROID = !IOS && /Android/i.test(navigator.userAgent);
  const SW_OK = ANDROID && "serviceWorker" in navigator && window.isSecureContext;
  if (SW_OK) navigator.serviceWorker.register("/f/sw.js", { scope: "/f/" }).catch(() => {});
  let promptEcran = null, ecranCid = "", hlAffiche = false;
  const enApp = () => ["standalone", "fullscreen", "minimal-ui"].some(m => matchMedia(`(display-mode: ${m})`).matches);
  window.addEventListener("beforeinstallprompt", e => { if (!ANDROID) return; e.preventDefault(); promptEcran = e; });
  window.addEventListener("appinstalled", () => { if (ANDROID && carte) { lsSet("nfcw-ecran-" + carte.id, "1"); if (app.querySelector(".ecran")) rendreCarte(); } });
  // Apple Wallet : le bouton n'apparaît que quand le serveur est configuré (certificat Apple en place)
  let APPLE = false;
  if (WALLET && IOS) fetch(WALLET + "/apple/etat").then(r => r.json()).then(j => { if (j && j.pret) { APPLE = true; if (carte && prog && app.querySelector(".qrbox, .wcarte") && !app.querySelector(".awallet")) rendreCarte(); } }).catch(() => {});
  const walletSync = cid => { if (WALLET && cid) fetch(WALLET + "/google/sync?c=" + encodeURIComponent(cid), { mode: "no-cors", keepalive: true }).catch(() => {}); };
  // 🤝 parrainage : Cloud Function kiffyParrainage (déclarer un filleul, retenir le téléphone du parrain)
  const FN = "https://europe-west1-nfcwork-espace.cloudfunctions.net/kiffyParrainage";
  const parrainFn = (data, attente) => Promise.race([
    fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }), keepalive: true })
      .then(r => r.ok ? r.json() : null).then(j => j && j.result).catch(() => null),
    new Promise(ok => setTimeout(() => ok(null), attente || 6000))]);
  // identifiant de ce navigateur (au hasard, gardé sur le téléphone) : un téléphone ne peut pas se parrainer lui-même
  const appareil = () => { let a = lsGet("nfcwork-appareil"); if (!/^[A-Za-z0-9_-]{12,64}$/.test(a)) { a = rid(24); lsSet("nfcwork-appareil", a); } return a; };
  const REF = (v => /^[A-Z2-9]{6}$/.test(v) ? v : "")(String(qs.get("ref") || "").toUpperCase());
  // 🏬 plaque scannée (lien de la plaque posée dans une boutique : /f/<commerce>?pl=KF-XXXX) → la boutique est notée sur la nouvelle carte
  const PL = (v => /^KF-[A-Z0-9]{4,8}$/.test(v) ? v : "")(String(qs.get("pl") || "").toUpperCase());
  const boutiqueFn = cid => fetch("https://europe-west1-nfcwork-espace.cloudfunctions.net/kiffyCarteBoutique", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: { cid, plaque: PL } }), keepalive: true }).catch(() => {});
  // permis : « Autorisé » / « Bloqué » par NFC WORK, sinon pack Pro (même règle que le serveur)
  const packDe = p => { const k = p.kiffy || {}, ok = v => ["essentiel", "pro", "standard"].includes(v); return ok(p.pack) ? p.pack : ok(k.pack) ? k.pack : k.formule && k.formule !== "pack" ? "standard" : ""; };
  const parrainOn = p => !!p && p.parrainActif === true && (p.parrainAcces === "autorise" ? true : p.parrainAcces === "bloque" ? false : packDe(p) === "pro");
  const nbP = (p, v, def) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : def; };
  const nbTampons = (p, n) => `${n} ${p.type === "montant" ? "point" : "tampon"}${n > 1 ? "s" : ""}`;
  // lien court : nfcwork.ma/f/<commerce>?ref=CODE (la page /f/<commerce>/ porte l'aperçu WhatsApp du commerce : logo + nom)
  const lienParrain = (p, code) => SITE + "/f/" + encodeURIComponent(p.court || p.id) + "?ref=" + code;
  const moisCle = d => String((d || new Date()).getUTCFullYear() * 100 + (d || new Date()).getUTCMonth() + 1);

  /* ---------- habillage ---------- */
  // icône « application » sur l'écran d'accueil : le logo du commerce (ou son initiale sur sa couleur)
  async function iconeApp(p) {
    const meta = (n, c) => { let m = document.querySelector(`meta[name="${n}"]`); if (!m) { m = document.createElement("meta"); m.name = n; document.head.appendChild(m); } m.content = c; };
    meta("apple-mobile-web-app-title", String(p.nom || "Fidélité").slice(0, 30));
    const T = 180, cv = document.createElement("canvas"); cv.width = cv.height = T;
    const x = cv.getContext("2d"), coul = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#1e90ff";
    try {
      const src = logoSrc(p);
      if (src) {
        const img = await new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = ko; i.src = src; });
        x.fillStyle = "#ffffff"; x.fillRect(0, 0, T, T);
        const m = T * 0.1, k = Math.min((T - 2 * m) / img.naturalWidth, (T - 2 * m) / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
        x.drawImage(img, (T - w) / 2, (T - h) / 2, w, h);
      } else {
        x.fillStyle = coul; x.fillRect(0, 0, T, T);
        x.fillStyle = "#ffffff"; x.font = "700 96px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
        x.fillText((p.nom || "?").trim().charAt(0).toUpperCase(), T / 2, T / 2 + 4);
      }
      const url = cv.toDataURL("image/png");
      document.querySelectorAll('link[rel="apple-touch-icon"]').forEach(l => l.remove());
      const l = document.createElement("link"); l.rel = "apple-touch-icon"; l.sizes = "180x180"; l.href = url; document.head.appendChild(l);
      const ic = document.querySelector('link[rel="icon"]'); if (ic) { ic.href = url; ic.removeAttribute("sizes"); }
      const man = { name: p.nom || "Fidélité", short_name: String(p.nom || "Fidélité").slice(0, 12), start_url: location.href, scope: location.origin + "/f/", display: "standalone", background_color: "#ffffff", theme_color: coul, icons: [{ src: url, sizes: "180x180", type: "image/png" }] };
      // Android : l'icône doit être une vraie adresse https (une image en data: donne souvent juste l'initiale)
      const mm = String(p.logoData || "").match(/^data:(image\/(?:png|jpeg|webp));/);
      if (WALLET && p.id && mm) man.icons.unshift({ src: WALLET + "/logo/" + encodeURIComponent(p.id), sizes: "256x256", type: mm[1], purpose: "any" });
      if (ecranCid) return;   // 📲 carte Android : vrai manifeste https (installerEcran)
      document.querySelectorAll('link[rel="manifest"]').forEach(m => m.remove());
      const lm = document.createElement("link"); lm.rel = "manifest"; lm.href = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: "application/manifest+json" })); document.head.appendChild(lm);
    } catch (e) {}
  }
  function theme(p) {
    iconeApp(p);
    const c = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#1e90ff";
    const n = parseInt(c.slice(1), 16), clair = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 170;
    document.documentElement.style.setProperty("--accent", c);
    document.documentElement.style.setProperty("--on-accent", clair ? "#10131a" : "#fff");
    document.title = (p.nom || "Carte") + " · Fidélité";
    const m = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (m) m.content = p.nom || "Fidélité";
  }
  const logoSrc = p => /^data:image\//.test(p.logoData || "") ? p.logoData : /^https?:\/\//.test(p.logo || "") ? p.logo : "";
  const brand = p => `<div class="brand">${logoSrc(p) ? `<img class="lg" src="${esc(logoSrc(p))}" alt="">` : `<div class="ini">${esc((p.nom || "?").trim()[0].toUpperCase())}</div>`}
    <div><b>${esc(p.nom || "Commerce")}</b><small>Carte fidélité</small></div></div>`;
  // logo rond des tampons validés, même règle que le Worker Wallet : logo transparent ou sur fond blanc → entier ;
  // logo plein (couleur jusqu'aux bords) → il remplit le cercle ; logo blanc sur transparent → sur la couleur de la carte
  const formesLogo = {};
  const formeLogo = src => {
    if (!src || formesLogo[src] !== undefined) return formesLogo[src] || "";
    formesLogo[src] = "";
    const im = new Image();
    im.onload = () => { try {
      const N = 48, cv = document.createElement("canvas"); cv.width = cv.height = N; const g = cv.getContext("2d"); g.drawImage(im, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data; let tr = false, vus = 0, clairs = 0, bords = 0, blancs = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4, a = d[o + 3], l = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
        if (a < 250) tr = true; if (a > 128) { vus++; if (l > 215) clairs++; }
        if (!x || !y || x === N - 1 || y === N - 1) { bords++; if (a < 128 || l > 235) blancs++; } }
      formesLogo[src] = tr && vus && clairs > vus * 0.6 ? "sombre" : tr || blancs > bords * 0.8 ? "entier" : "plein";
      document.querySelectorAll("i.lr").forEach(e => { const i = e.querySelector("img"); if (i && i.getAttribute("src") === src) e.className = "lr " + formesLogo[src]; });
    } catch (e) { formesLogo[src] = "entier"; } };
    im.onerror = () => (formesLogo[src] = "entier");
    im.src = src; return "";
  };
  const tamponPlein = (p, i, obj) => i === obj - 1 ? "🎁" : logoSrc(p) ? `<i class="lr ${formeLogo(logoSrc(p)) || "entier"}"><img src="${esc(logoSrc(p))}" alt=""></i>` : "✓";
  // 🎀 fond d'inscription propre à un commerce (les autres gardent le fond habituel)
  const FONDS = { "jeef-de-bruges-rabat": "jeff", "jeff-de-bruges-kenitra": "jeff" };
  const IMG_FOND = { jeff: "/assets/img/fonds/jeff-de-bruges" };
  const fondHaut = k => { const b = IMG_FOND[k], t = "(max-width: 700px) 700px, 100vw";
    return `<div class="fond-haut" aria-hidden="true"><picture><source type="image/webp" srcset="${b}-1400.webp 1400w, ${b}-2250.webp 2250w" sizes="${t}">
      <img src="${b}-1400.jpg" srcset="${b}-1400.jpg 1400w, ${b}-2250.jpg 2250w" sizes="${t}" alt="" width="2250" height="738" decoding="async" fetchpriority="high"></picture></div>`; };
  // 🎫 carte façon Apple Wallet (commerces de FONDS seulement) : mêmes couleurs, textes et bandeau que le Worker wallet/worker.js
  const IMG_CARTE = { jeff: "/assets/img/fonds/jeff-de-bruges-carte" };
  const rgbDe = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const clairRgb = a => (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2]) > 170;
  const mixRgb = (a, c, t) => a.map((v, i) => Math.round(v * (1 - t) + c[i] * t));
  const rgbCss = a => `rgb(${a.join(" ")})`;
  // prénom tel qu'écrit par le client, avec une majuscule au début de chaque partie (« fatima-zahra » → « Fatima-Zahra ») ; l'arabe reste tel quel
  const prenomAffiche = v => String(v || "").trim().replace(/\s+/g, " ").replace(/(^|[\s-])(\p{Ll})/gu, (m, a, b) => a + b.toLocaleUpperCase("fr")) || "Client";
  // 🎁 récompense prête : cadre crème, texte chocolat, cadeau turquoise ; « remise de -20 % » si la récompense est un pourcentage
  function bravoJeff(p) {
    const pc = (String(p.recompense || "").match(/-?\s?\d+(?:[.,]\d+)?\s?%/) || [""])[0].replace(/^-\s/, "-").replace(/\s?%$/, "\u00a0%");
    const col = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#06b8bb";
    return `<div class="jbravo" role="status"><svg viewBox="-.66 -.66 1.32 1.32" aria-hidden="true"><g transform="translate(0 .06)"><rect x="-.42" y="-.08" width=".84" height=".5" fill="${col}"/><rect x="-.5" y="-.3" width="1" height=".24" fill="${col}"/>
      <rect x="-.07" y="-.3" width=".14" height=".72" fill="#FBF4EA"/><rect x="-.5" y="-.21" width="1" height=".08" fill="#FBF4EA"/>
      <path d="M0-.3L-.28-.52-.3-.36Z M0-.3L.28-.52.3-.36Z" fill="none" stroke="${col}" stroke-width=".09" stroke-linejoin="round"/></g></svg>
      <span>${pc ? `Bravo ! Votre remise de ${esc(pc)} est prête. Montrez cette carte à la caisse.` : `Bravo ! Votre récompense est prête : ${esc(p.recompense)}. Montrez cette carte à la caisse.`}</span></div>`;
  }
  function carteWallet(k, p, c, obj, pts, nouveau) {
    const fond = rgbDe(/^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#1e90ff"), pale = clairRgb(fond);
    const txt = pale ? [20, 20, 20] : [255, 255, 255], lbl = pale ? [60, 60, 60] : mixRgb(fond, [0, 0, 0], 0.72);   // étiquettes foncées : lisibles en plein jour
    const u = unite(p), pret = pts >= obj, n = Math.min(obj, pts), reste = obj - n, logo = logoSrc(p);
    const uniteN = q => q === 1 ? u.replace(/s$/, "") : u;
    // bandeau : même grille que le Worker (750 × 246), photo assombrie à la couleur du commerce
    const W = 750, H = 246, rangs = obj <= 5 ? 1 : 2, cols = Math.ceil(obj / rangs), cw = (W - 70) / cols, ch = (H - 26) / rangs, r = Math.min(cw, ch) * 0.39;
    const D = 2 * (r - Math.max(2, Math.round(r * 0.09))), L = D * 0.72;
    const voile = rgbCss(mixRgb(fond, [0, 0, 0], 0.45)), coche = pale ? rgbCss(mixRgb(fond, [0, 0, 0], 0.45)) : rgbCss(fond), ruban0 = rgbCss(mixRgb(fond, [0, 0, 0], 0.1));
    const cadeau = (col, ruban) => `<g transform="scale(${r.toFixed(2)})"><rect x="-.42" y="-.08" width=".84" height=".5" fill="${col}"/><rect x="-.5" y="-.3" width="1" height=".24" fill="${col}"/>
      <rect x="-.07" y="-.3" width=".14" height=".72" fill="${ruban}"/><rect x="-.5" y="-.21" width="1" height=".08" fill="${ruban}"/>
      <path d="M0-.3L-.28-.52-.3-.36Z M0-.3L.28-.52.3-.36Z" fill="none" stroke="${col}" stroke-width=".09" stroke-linejoin="round"/></g>`;
    const circ = 2 * Math.PI * (r - 1.5), pas = circ / 18;
    const ronds = Array.from({ length: obj }, (_, i) => {
      const cx = 35 + cw * (i % cols + 0.5), cy = 13 + ch * (Math.floor(i / cols) + 0.5), dernier = i === obj - 1, t = `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`;
      if (i < n) return `<g transform="${t}" class="${nouveau && i === n - 1 ? "wc-new" : ""}"><circle cy="2" r="${r.toFixed(1)}" fill="#000" opacity=".18"/><circle r="${r.toFixed(1)}" fill="#fff"/>${
        dernier ? cadeau(coche, "#fff") : logo ? `<image href="${esc(logo)}" x="${(-L / 2).toFixed(1)}" y="${(-L / 2).toFixed(1)}" width="${L.toFixed(1)}" height="${L.toFixed(1)}" clip-path="url(#wc-rond)" preserveAspectRatio="xMidYMid meet"/>`
        : `<path d="M${-.36 * r} ${.02 * r}L${-.1 * r} ${.28 * r}L${.4 * r} ${-.26 * r}" fill="none" stroke="${coche}" stroke-width="${.17 * r}" stroke-linecap="round" stroke-linejoin="round"/>`}</g>`;
      return `<g transform="${t}"><circle r="${r.toFixed(1)}" fill="#fff" opacity=".08"/><circle r="${(r - 1.5).toFixed(1)}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="3" stroke-dasharray="${(pas * .55).toFixed(2)} ${(pas * .45).toFixed(2)}"/>${dernier ? cadeau("#fff", ruban0) : ""}</g>`;
    }).join("");
    const b = IMG_CARTE[k];
    return `<section class="wcarte" aria-label="Carte fidélité ${esc(p.nom || "")}" style="--wc-fond:${rgbCss(fond)};--wc-txt:${rgbCss(txt)};--wc-lbl:${rgbCss(lbl)};--wc-voile:${voile}">
      <div class="wc-haut">${logo ? `<span class="wc-logo"><img src="${esc(logo)}" alt=""></span>` : `<span class="wc-logo ini">${esc((p.nom || "?").trim()[0].toUpperCase())}</span>`}
        <b class="wc-nom">${esc(String(p.nom || "").slice(0, 30))}</b>
        <div class="wc-champ wc-compte"><small>${esc(u.toUpperCase())}</small><span>${n} / ${obj}</span></div></div>
      <div class="wc-bande">${b ? `<picture><source type="image/webp" srcset="${b}.webp"><img src="${b}.jpg" alt="" width="1125" height="369" decoding="async"></picture>` : ""}<i class="wc-voile"></i>
        <svg viewBox="0 0 ${W} ${H}" aria-label="${n} ${esc(uniteN(n))} sur ${obj}" role="img"><defs><clipPath id="wc-rond"><circle r="${(D / 2).toFixed(1)}"/></clipPath></defs>${ronds}</svg></div>
      <div class="wc-champs"><div class="wc-champ wc-recomp"><small>RÉCOMPENSE</small><span>${esc(String(p.recompense || "Cadeau").slice(0, 40))}</span></div>
        <div class="wc-champ wc-client"><small>CLIENT</small><span dir="auto">${esc(prenomAffiche(c.nom))}</span></div></div>
      <div class="wc-champ wc-reste"><small>${pret ? "BRAVO" : "IL VOUS MANQUE"}</small><span>${pret ? "🎁 Récompense prête !" : `${reste} ${esc(uniteN(reste))}`}</span></div>
      <div class="wc-qr">${window.QRGEN.svg(SITE + "/f/?c=" + c.id, { marge: 2 })}<small>${p.modeClient === "caisse" ? "Code de votre carte (pour la récompense)" : "Montrez ce code à la caisse"}</small></div>
    </section>`;
  }
  function fondPage(k) {
    document.body.classList.toggle("fond-jeff", k === "jeff");
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = k === "jeff" ? "#2A1410" : "#05080f";
  }
  const pied = `<div class="foot">Carte fidélité par <a href="${SITE}" target="_blank" rel="noopener"><b>NFC WORK</b></a></div>`;
  // abonnement NFC WORK : programme coupé à la main (actif:false) ou date de coupure dépassée (expire)
  const jourLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const coupe = p => p.actif === false || (!!p.expire && jourLocal() > String(p.expire));
  function etat(titre, texte, spin) { app.innerHTML = `<div class="state"><div>${spin ? '<div class="spin"></div>' : ""}${titre ? `<h1>${esc(titre)}</h1>` : ""}<div>${esc(texte || "")}</div></div></div>`; }
  const unite = p => p.unite || (p.type === "montant" ? "points" : p.type === "articles" ? "articles" : "visites");
  // 💯 mode Points : paliers de cadeaux (mêmes règles que le serveur)
  const paliersDe = p => { const l = (Array.isArray(p.paliers) ? p.paliers : []).map(x => ({ points: parseInt(x && x.points, 10) || 0, cadeau: String((x && x.cadeau) || "").trim() })).filter(x => x.points >= 1 && x.cadeau).sort((a, b) => a.points - b.points);
    return l.length ? l : [{ points: Math.max(1, parseInt(p.objectif, 10) || 10), cadeau: String(p.recompense || "Une récompense") }]; };
  const regle = p => p.type === "montant" ? `1 point pour ${p.dhParPoint || 10} DH · ` + paliersDe(p).map(x => `${x.points} points = ${x.cadeau}`).join(" · ")
    : `${p.objectif} ${unite(p)} = ${p.recompense}`;
  const confirmeClient = p => p.employes && (p.modeEmploye === "confirme" || p.modeEmploye === "les2");
  const tsMs = v => v ? Date.parse(v) : 0;

  /* ---------- carte ---------- */
  let carte = null, prog = null, minuteur = null;
  function rendreCarte(msg, nouveau) {
    if (prog.type === "montant") return rendrePoints(msg);
    const p = prog, c = carte, obj = Math.max(1, p.objectif || 10), pts = c.points || 0, pret = pts >= obj;
    const tampons = p.type !== "montant" && obj <= 15;
    const reste = Math.max(0, obj - pts);
    const k = FONDS[c.pid] && obj <= 20 ? FONDS[c.pid] : "";
    if (k) {   // 🎫 Jeff de Bruges : photo du formulaire en haut, bouton Wallet officiel juste sous « Carte créée ! », carte façon Wallet
      fondPage(k);
      const cree = msg && /\bcree\b/.test(msg[0]);
      app.innerHTML = `${fondHaut(k)}
        ${cree ? `<div class="jcree"><span class="jcoche" aria-hidden="true">✓</span><h1>Carte créée !</h1><p>${ANDROID ? "Ajoutez-la à votre écran d’accueil" : "Ajoutez-la à votre Wallet"}</p>${msg[2] ? `<p class="jplus">${msg[2]}</p>` : ""}</div>`
          : msg ? `<div class="msg ${msg[0]} jmsg">${msg[1]}</div>` : ""}
        ${pret ? bravoJeff(p) : ""}
        ${ANDROID ? blocEcran(c) : badgeWallet(c, true)}
        ${voteBloc()}
        ${carteWallet(k, p, c, obj, pts, nouveau)}
        ${p.lienAvis && !c.avisOk ? `<a class="avisbtn" href="${esc(p.lienAvis)}" target="_blank" rel="noopener">⭐ Laissez-nous un avis Google : <b>+1 point offert</b><small>Ensuite, montrez votre carte à la caisse.</small></a>` : ""}
        ${parrainBloc()}
        ${p.modeClient === "caisse" ? `<div class="msg info">📱 À chaque visite : scannez le QR affiché sur le téléphone de la caisse, le point s’ajoute tout seul.</div>` : ""}
        <p class="tip">${esc(regle(p))}${p.guide ? "<br>" + p.guide.split(/\n+/).filter(Boolean).map(esc).join(" · ") : ""}</p>
        <p class="tip">📲 Gardez votre carte : ${IOS && APPLE ? "touchez le bouton <b>Apple Wallet</b> : elle reste dans votre iPhone avec le logo" : IOS ? "<b>Partager</b> → <b>Sur l’écran d’accueil</b>" : ANDROID ? astuceEcran(c) : WALLET ? "touchez <b>Ajouter à Google Wallet</b> : elle reste dans votre téléphone avec le logo" : "<b>⋮</b> → <b>Ajouter à l’écran d’accueil</b>"}.</p>
        ${pro ? `<div class="pro"><b>Espace commerçant</b><a class="btn primary" href="/espace/fidelite.html#c=${esc(c.id)}">Ouvrir cette carte (ajouter des points)</a></div>` : ""}
        ${pied}`;
      tenterAutoWallet();
      return;
    }
    app.innerHTML = `${brand(p)}
      ${msg ? `<div class="msg ${msg[0]}">${msg[1]}</div>` : ""}
      ${ANDROID ? blocEcran(c) : badgeWallet(c)}
      ${voteBloc()}
      ${pret ? `<div class="msg win">🎁 Bravo ! Votre récompense est prête : ${esc(p.recompense)}. Montrez cette carte à la caisse.</div>` : ""}
      <section class="card" aria-label="Carte fidélité">
        <div class="top"><div><div class="lbl">Membre</div><div class="who">${esc(c.nom)}</div></div><div class="lbl">${esc(p.nom)}</div></div>
        ${tampons ? `<div class="stamps">${Array.from({ length: obj }, (_, i) => `<div class="stamp${i < pts ? " on" : ""}${nouveau && i === pts - 1 ? " new" : ""}">${i < pts ? tamponPlein(p, i, obj) : i === obj - 1 ? "🎁" : ""}</div>`).join("")}</div>`
          : `<div class="big">${pts} <small>/ ${obj} ${unite(p)}</small></div><div class="bar"><i style="width:${Math.min(100, pts / obj * 100)}%"></i></div>`}
        <div class="reward">🎁 <b>${esc(p.recompense)}</b> · ${pret ? "prête !" : `encore ${reste} ${unite(p)}`}${c.recompenses ? ` · déjà ${c.recompenses} gagnée${c.recompenses > 1 ? "s" : ""}` : ""}</div>
      </section>
      ${p.lienAvis && !c.avisOk ? `<a class="avisbtn" href="${esc(p.lienAvis)}" target="_blank" rel="noopener">⭐ Laissez-nous un avis Google : <b>+1 point offert</b><small>Ensuite, montrez votre carte à la caisse.</small></a>` : ""}
      ${parrainBloc()}
      ${p.modeClient === "caisse" ? `<div class="msg info">📱 À chaque visite : scannez le QR affiché sur le téléphone de la caisse, le point s’ajoute tout seul.</div>` : ""}
      <div class="qrbox">${window.QRGEN.svg(SITE + "/f/?c=" + c.id, { marge: 1 })}<small>${p.modeClient === "caisse" ? "Code de votre carte (pour la récompense)" : "Montrez ce code à la caisse"}</small></div>
      <p class="tip">${esc(regle(p))}${p.guide ? "<br>" + p.guide.split(/\n+/).filter(Boolean).map(esc).join(" · ") : ""}</p>
      <p class="tip">📲 Gardez votre carte : ${IOS && APPLE ? "touchez <b>Ajouter à Apple Wallet</b> : elle reste dans votre iPhone avec le logo" : IOS ? "<b>Partager</b> → <b>Sur l’écran d’accueil</b>" : ANDROID ? astuceEcran(c) : WALLET ? "touchez <b>Ajouter à Google Wallet</b> : elle reste dans votre téléphone avec le logo" : "<b>⋮</b> → <b>Ajouter à l’écran d’accueil</b>"}.</p>
      ${pro ? `<div class="pro"><b>Espace commerçant</b><a class="btn primary" href="/espace/fidelite.html#c=${esc(c.id)}">Ouvrir cette carte (ajouter des points)</a></div>` : ""}
      ${pied}`;
    tenterAutoWallet();
  }
  // 🤝 « Parrainez un ami » : seulement si le commerce l'a activé et que la carte a son code
  function parrainBloc() {
    const p = prog, c = carte;
    if (!parrainOn(p) || !/^[A-Z2-9]{6}$/.test(c.codeParrain || "")) return "";
    const lien = lienParrain(p, c.codeParrain), n = nbP(p, p.parrainTampons, 1);
    const wa = `Je vous recommande ${String(p.nom || "ce commerce").trim()}. Voici votre carte de fidélité, à ajouter à votre Wallet en un instant :\n${lien}`;
    if (!lsGet("nfcwork-fid-ap-" + c.id)) { lsSet("nfcwork-fid-ap-" + c.id, "1"); parrainFn({ action: "appareil", cid: c.id, appareil: appareil() }); }
    return `<section class="paper parrain" aria-label="Parrainage"><h2>🤝 Parrainez un ami</h2>
      <p>Votre ami crée sa carte avec votre lien : vous gagnez <b style="color:var(--fg)">${esc(nbTampons(p, n))}</b> dès sa 1re visite.</p>
      <code>${esc(lien)}</code>
      <a class="btn wa" href="https://wa.me/?text=${encodeURIComponent(wa)}" target="_blank" rel="noopener">Partager sur WhatsApp</a>
      <button class="btn" type="button" data-copier="${esc(lien)}">Copier le lien</button></section>`;
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-copier]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copier); b.textContent = "✓ Lien copié"; } catch (x) { prompt("Copiez le lien :", b.dataset.copier); }
  });
  // 💯 carte en mode Points : solde, prochain cadeau, tous les paliers
  function rendrePoints(msg) {
    const p = prog, c = carte, pts = c.points || 0, l = paliersDe(p), prochain = l.find(x => x.points > pts), atteints = l.filter(x => x.points <= pts);
    const cible = (prochain || l[l.length - 1]).points, pret = atteints[atteints.length - 1];
    app.innerHTML = `${brand(p)}
      ${msg ? `<div class="msg ${msg[0]}">${msg[1]}</div>` : ""}
      ${ANDROID ? blocEcran(c) : badgeWallet(c)}
      ${voteBloc()}
      ${pret ? `<div class="msg win">🎁 Bravo ! Votre cadeau est disponible : ${esc(pret.cadeau)}. Montrez cette carte à la caisse.</div>` : ""}
      <section class="card" aria-label="Carte fidélité">
        <div class="top"><div><div class="lbl">Membre</div><div class="who">${esc(c.nom)}</div></div><div class="lbl">${esc(p.nom)}</div></div>
        <div class="big">${pts} <small>points</small></div><div class="bar"><i style="width:${Math.min(100, pts / cible * 100)}%"></i></div>
        <div class="reward">${prochain ? `Encore <b>${prochain.points - pts} points</b> pour votre cadeau : ${esc(prochain.cadeau)}` : `🎁 <b>${esc(pret.cadeau)}</b> · disponible !`}</div>
      </section>
      <div class="paper" style="margin-top:14px;padding:14px 16px"><b style="display:block;margin-bottom:8px">Vos cadeaux</b>
        ${l.map(x => `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--line)"><span>${x.points <= pts ? "✅" : "🎁"} ${esc(x.cadeau)}</span><b style="white-space:nowrap">${x.points} pts</b></div>`).join("")}
        <p class="tip" style="margin:8px 0 0;text-align:left">1 point pour ${esc(p.dhParPoint || 10)} DH d’achat.</p></div>
      ${parrainBloc()}
      <div class="qrbox">${window.QRGEN.svg(SITE + "/f/?c=" + c.id, { marge: 1 })}<small>Montrez ce code à la caisse</small></div>
      <p class="tip">📲 Gardez votre carte : ${IOS && APPLE ? "touchez <b>Ajouter à Apple Wallet</b>" : IOS ? "<b>Partager</b> → <b>Sur l’écran d’accueil</b>" : ANDROID ? astuceEcran(c) : WALLET ? "touchez <b>Ajouter à Google Wallet</b>" : "<b>⋮</b> → <b>Ajouter à l’écran d’accueil</b>"}.</p>
      ${pro ? `<div class="pro"><b>Espace commerçant</b><a class="btn primary" href="/espace/fidelite.html#c=${esc(c.id)}">Ouvrir cette carte</a></div>` : ""}
      ${pied}`;
    tenterAutoWallet();
  }
  // 📲 le bouton Wallet officiel, tout en haut : Apple sur iPhone, Google sur Android
  function badgeWallet(c, officiel) {
    if (!WALLET) return "";
    if (officiel && IOS) return APPLE ? `<a class="wbadge awallet abadge" href="${WALLET}/apple/pass?c=${encodeURIComponent(c.id)}" rel="noopener" aria-label="Ajouter à Apple Wallet"><img src="/assets/wallet/badge-apple.svg" alt="Ajouter à Apple Wallet" width="166" height="51"></a>` : "";
    if (!IOS) return `<a class="wbadge" href="${WALLET}/google/save?c=${encodeURIComponent(c.id)}" rel="noopener" aria-label="Ajouter à Google Wallet"><img src="/assets/wallet/badge-google-fr.svg" alt="Ajouter à Google Wallet" onerror="this.parentNode.classList.add('sans')"><span>Ajouter à <b>Google Wallet</b></span></a>`;
    if (APPLE) return `<a class="abtn awallet" href="${WALLET}/apple/pass?c=${encodeURIComponent(c.id)}" rel="noopener"><img src="/assets/wallet/apple-wallet-icon.png" alt="" width="34" height="34"><span>Ajouter à<b>Apple Wallet</b></span></a>`;
    return "";
  }
  /* ---------- 📲 Android : « Ajouter ma carte à l'écran » ---------- */
  const ecranFait = c => enApp() || lsGet("nfcw-ecran-" + c.id) === "1";
  const astuceEcran = c => ecranFait(c) ? "elle est sur votre écran d’accueil, touchez son icône pour l’ouvrir" : "touchez <b>Ajouter ma carte à l’écran</b> : elle s’ouvre d’un geste, comme une appli";
  function blocEcran(c) {
    const fait = ecranFait(c);
    const g = WALLET ? `<a class="wpetit" href="${WALLET}/google/save?c=${encodeURIComponent(c.id)}" rel="noopener"><img src="/assets/wallet/google-wallet-icon.svg" alt="" width="18" height="18">${fait ? "Ajouter à Google Wallet" : "ou Google Wallet"}</a>` : "";
    if (fait) return g ? `<div class="ecran fait">${g}</div>` : "";
    return `<div class="ecran"><button class="btn primary ecran-btn" type="button" data-ecran><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 8.6v6M9 11.6h6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>Ajouter ma carte à l’écran</button>${g}</div>`;
  }
  document.addEventListener("click", async e => {
    if (e.target.closest("[data-ea-fermer]") || e.target.classList.contains("ecran-aide")) { const a = document.querySelector(".ecran-aide"); if (a) a.remove(); return; }
    const b = e.target.closest("[data-ecran]"); if (!b || !carte) return;
    if (promptEcran) {   // Chrome : la fenêtre d'installation, le client confirme
      const pe = promptEcran; promptEcran = null;
      try { await pe.prompt(); const r = await pe.userChoice; if (r && r.outcome === "accepted") { lsSet("nfcw-ecran-" + carte.id, "1"); rendreCarte(); } }
      catch (x) { aideEcran(); }
      return;
    }
    aideEcran();         // Samsung Internet, Firefox, Instagram… : 3 étapes en images
  });
  // 🖼️ les étapes en images, selon le navigateur
  function aideEcran() {
    const p = prog, c = carte, ua = navigator.userAgent, coul = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#1e90ff";
    const nav = /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Snapchat|Line\//i.test(ua) ? "appli" : /SamsungBrowser/i.test(ua) ? "samsung" : /Firefox/i.test(ua) ? "firefox" : "chrome";
    const nom = esc(String(p.nom || "votre commerce"));
    const barre = (pos, ic) => `<div class="ea-ill"><div class="ea-page"></div><div class="ea-barre ${pos}"><span class="ea-url">nfcwork.ma</span><b class="ea-cible">${ic}</b></div></div>`;
    const menu = (l, i) => `<div class="ea-ill"><div class="ea-page"></div><div class="ea-menu">${l.map((t, k) => `<div${k === i ? ' class="on"' : ""}>${t}</div>`).join("")}</div></div>`;
    const logo = logoSrc(p) ? `<img src="${esc(logoSrc(p))}" alt="">` : `<span style="background:${coul}">${esc(Array.from(String(p.nom || "?").trim())[0] || "?")}</span>`;
    const dialogue = (t, ok) => `<div class="ea-ill ea-voile"><div class="ea-dial"><div class="ea-app">${logo}<b>${nom}</b></div><small>${t}</small><div class="ea-btns"><span>Annuler</span><span class="on">${ok}</span></div></div></div>`;
    const E = {
      chrome: [[barre("haut", "⋮"), "Touchez <b>⋮</b> en haut à droite"],
        [menu(["Nouvel onglet", "Historique", "Partager…", "Ajouter à l’écran d’accueil", "Paramètres"], 3), "Touchez <b>Ajouter à l’écran d’accueil</b> (ou <b>Installer l’application</b>)"],
        [dialogue("Ajouter à l’écran d’accueil", "Installer"), "Confirmez avec <b>Installer</b>"]],
      samsung: [[barre("bas", "≡"), "Touchez <b>≡</b> en bas à droite"],
        [menu(["Favoris", "Historique", "Ajouter la page à", "Partager", "Paramètres"], 2), "Touchez <b>Ajouter la page à</b>"],
        [menu(["Favoris", "Accès rapide", "Écran d’accueil"], 2), "Choisissez <b>Écran d’accueil</b>, puis <b>Ajouter</b>"]],
      firefox: [[barre("haut", "⋮"), "Touchez <b>⋮</b> en haut à droite"],
        [menu(["Nouvel onglet", "Favoris", "Partager", "Ajouter à l’écran d’accueil", "Paramètres"], 3), "Touchez <b>Ajouter à l’écran d’accueil</b>"],
        [dialogue("Ajouter à l’écran d’accueil", "Ajouter"), "Confirmez avec <b>Ajouter</b>"]],
      appli: [[barre("haut", "⋯"), "Touchez <b>⋯</b> en haut à droite"],
        [menu(["Copier le lien", "Ouvrir dans Chrome", "Signaler"], 1), "Touchez <b>Ouvrir dans Chrome</b> (ou <b>Ouvrir dans le navigateur</b>)"],
        [`<div class="ea-ill"><div class="ea-page"></div><div class="ea-mini">＋ Ajouter ma carte à l’écran</div></div>`, "Dans Chrome, touchez <b>Ajouter ma carte à l’écran</b>"]]
    }[nav];
    const chrome = nav === "appli" ? `<a class="btn primary" href="intent://${location.host}/f/?c=${encodeURIComponent(c.id)}#Intent;scheme=${location.protocol.replace(":", "")};package=com.android.chrome;end">Ouvrir dans Chrome</a>` : "";
    const a = document.createElement("div"); a.className = "ecran-aide"; a.setAttribute("role", "dialog"); a.setAttribute("aria-modal", "true"); a.setAttribute("aria-label", "Ajouter ma carte à l’écran");
    a.innerHTML = `<div class="ea-feuille" style="--ea:${coul}"><div class="ea-poignee"></div><h2>Ajouter ma carte à l’écran</h2>
      <p>En ${E.length} gestes, votre carte ${nom} sera sur votre écran d’accueil.</p>
      <ol>${E.map(([ill, t], i) => `<li>${ill}<span><i>${i + 1}</i>${t}</span></li>`).join("")}</ol>${chrome}
      <button class="btn" type="button" data-ea-fermer>J’ai compris</button></div>`;
    document.querySelectorAll(".ecran-aide").forEach(x => x.remove()); document.body.appendChild(a);
  }
  // 🎨 icône de l'écran d'accueil : logo du commerce (ou première lettre sur sa couleur), en PNG
  async function iconeEcran(p, T, marge) {
    const cv = document.createElement("canvas"); cv.width = cv.height = T; const x = cv.getContext("2d");
    const coul = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#1e90ff";
    const lettre = () => {
      const n = parseInt(coul.slice(1), 16), clair = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 170;
      x.fillStyle = coul; x.fillRect(0, 0, T, T);
      x.fillStyle = clair ? "#10131a" : "#ffffff"; x.font = `700 ${Math.round(T * 0.46)}px system-ui, -apple-system, Roboto, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText((Array.from(String(p.nom || "?").trim())[0] || "?").toLocaleUpperCase("fr"), T / 2, T / 2 + T * 0.03);
    };
    try {
      const src = logoSrc(p); if (!src) throw 0;
      const img = await new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = ko; i.src = src; });
      // logo blanc sur transparent → sur la couleur du commerce ; sinon fond blanc (même règle que les tampons)
      const t = document.createElement("canvas"); t.width = t.height = 48; const g = t.getContext("2d"); g.drawImage(img, 0, 0, 48, 48);
      const d = g.getImageData(0, 0, 48, 48).data; let tr = false, vus = 0, clairs = 0;
      for (let o = 0; o < d.length; o += 4) { if (d[o + 3] < 250) tr = true; if (d[o + 3] > 128) { vus++; if (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2] > 215) clairs++; } }
      x.fillStyle = tr && vus && clairs > vus * 0.6 ? coul : "#ffffff"; x.fillRect(0, 0, T, T);
      const z = T * (1 - 2 * marge), k = Math.min(z / img.naturalWidth, z / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      x.imageSmoothingQuality = "high"; x.drawImage(img, (T - w) / 2, (T - h) / 2, w, h);
      x.getImageData(0, 0, 1, 1);   // logo d'un autre site sans autorisation : on passe à la lettre
    } catch (e) { x.clearRect(0, 0, T, T); lettre(); }
    return new Promise(ok => cv.toBlob(ok, "image/png"));
  }
  // 📲 vrai manifeste https pour CETTE carte : nom et icône du commerce, ouvre directement la carte (une icône par carte)
  async function installerEcran(p, c) {
    try {
      const delai = (ms, m) => new Promise((_, ko) => setTimeout(() => ko(new Error(m)), ms));
      await Promise.race([navigator.serviceWorker.ready, delai(8000, "sw")]);
      if (!navigator.serviceWorker.controller) await Promise.race([new Promise(ok => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true })), delai(5000, "controle")]);
      const cle = "/f/ecran/" + c.id, jeff = !!FONDS[c.pid];
      const [i192, i512, m512] = await Promise.all([iconeEcran(p, 192, 0.1), iconeEcran(p, 512, 0.1), iconeEcran(p, 512, 0.2)]);
      const man = { id: "/f/?c=" + c.id, name: String(p.nom || "Ma carte fidélité").slice(0, 45), short_name: String(p.nom || "Ma carte").slice(0, 30),
        description: "Carte fidélité " + String(p.nom || "").slice(0, 60), start_url: "/f/?c=" + c.id, scope: "/f/", display: "standalone", orientation: "portrait",
        background_color: jeff ? "#2A1410" : "#05080f", theme_color: jeff ? "#2A1410" : "#05080f", lang: "fr",
        icons: [{ src: cle + "-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: cle + "-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: cle + "-m512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
      const cache = await caches.open("nfcw-ecran"), png = b => new Response(b, { headers: { "Content-Type": "image/png" } });
      await Promise.all([cache.put(cle + ".webmanifest", new Response(JSON.stringify(man), { headers: { "Content-Type": "application/manifest+json" } })),
        cache.put(cle + "-192.png", png(i192)), cache.put(cle + "-512.png", png(i512)), cache.put(cle + "-m512.png", png(m512))]);
      if (ecranCid !== c.id) return;
      document.querySelectorAll('link[rel="manifest"]').forEach(m => m.remove());
      const l = document.createElement("link"); l.rel = "manifest"; l.href = cle + ".webmanifest"; document.head.appendChild(l);
      // 📴 hors connexion : la page, ses fichiers et sa police sont gardés pour la prochaine ouverture
      const run = await caches.open("nfcw-f-1"), ici = location.origin;
      const urls = ["/f/", ...[...document.scripts].map(s => s.src), ...[...document.images].map(i => i.currentSrc)].filter(u => u && (u.startsWith("/") || u.startsWith(ici)));
      const css = [...document.querySelectorAll('link[rel="stylesheet"]')].map(x => x.href);
      for (const h of css) { try { const t = await (await fetch(h)).text(); urls.push(h, ...[...t.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1])); } catch (e) {} }
      await Promise.all(urls.map(u => run.match(u).then(x => x || run.add(u)).catch(() => {})));
    } catch (e) { if (ecranCid === c.id) { ecranCid = ""; iconeApp(p); } }   // pas de service worker : l'icône d'avant
  }
  // 📴 la dernière carte connue (Android), pour l'ouvrir sans réseau depuis l'écran d'accueil
  const memoriser = (c, p) => { try { const q = Object.assign({}, p); delete q.logoPng; localStorage.setItem("nfcw-hl-" + c.id, JSON.stringify({ c, p: q, t: Date.now() })); } catch (e) {} };
  const memoire = cid => { try { const o = JSON.parse(localStorage.getItem("nfcw-hl-" + cid) || "null"); return o && o.c && o.p ? o : null; } catch (e) { return null; } };
  // juste après l'inscription : on ouvre directement l'ajout au Wallet (une seule fois par carte).
  // Pas dans Instagram / Facebook / TikTok / Snapchat : leur navigateur ne sait pas ouvrir le Wallet.
  let autoWallet = "";
  function tenterAutoWallet() {
    if (!autoWallet || !carte || carte.id !== autoWallet) return;
    if (ANDROID) { autoWallet = ""; return; }
    if (/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Snapchat|Line\//i.test(navigator.userAgent)) { autoWallet = ""; return; }
    const b = app.querySelector(".wbadge, .abtn"); if (!b) return;   // iPhone : on attend qu'Apple soit prêt
    let deja = false; try { deja = localStorage.getItem("nfcw-wallet-" + carte.id) === "1"; localStorage.setItem("nfcw-wallet-" + carte.id, "1"); } catch (e) {}
    autoWallet = ""; if (deja) return;
    setTimeout(() => { location.href = b.href; }, 900);
  }
  // après une visite enregistrée par le commerçant : le client dit qui l'a servi (une seule fois)
  function voteBloc() {
    const c = carte;
    if (!confirmeClient(prog) || !c.voteDispo || tsMs(c.voteJusqua) < Date.now() || !Array.isArray(c.voteChoix) || !c.voteChoix.length) return "";
    return `<div class="paper" style="margin-bottom:14px"><h2 style="font-size:19px">Qui vous a servi ?</h2><p style="margin-bottom:12px">Un petit 👍 pour l’employé qui s’est occupé de vous.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${c.voteChoix.map(e => `<button class="btn" data-vote="${esc(e.id)}">👍 ${esc(e.nom)}</button>`).join("")}</div></div>`;
  }
  async function voter(eid) {
    const em = (carte.voteChoix || []).find(x => x.id === eid); if (!em) return;
    document.querySelectorAll("[data-vote]").forEach(b => (b.disabled = true));
    try {
      await commit([
        { update: { name: nomDoc("fidCartes/" + carte.id), fields: { voteDispo: enc(false), voteEmp: enc(eid) } }, updateMask: { fieldPaths: ["voteDispo", "voteEmp"] }, currentDocument: { exists: true } },
        { update: { name: nomDoc("fidEmployes/" + eid), fields: { lastCarte: enc(carte.id) } }, updateMask: { fieldPaths: ["lastCarte"] },
          updateTransforms: [{ fieldPath: "m.`" + moisCle() + "`", increment: { integerValue: "1" } }, { fieldPath: "lastAt", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: true } }]);
      carte.voteDispo = false; rendreCarte(["ok", `Merci ! +1 pour ${esc(em.nom)} 👍`]);
    } catch (e) {
      console.error(e); carte.voteDispo = false; rendreCarte(["info", "Merci ! Votre avis a déjà été pris en compte."]);
    }
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-vote]"); if (b && !b.disabled) voter(b.dataset.vote); });
  async function suivre() {
    clearInterval(minuteur);
    minuteur = setInterval(async () => {
      if (document.hidden) return;
      try {
        const n = await lire("fidCartes/" + carte.id); if (!n) return;
        const avant = carte.points || 0, voteAvant = carte.voteDispo, codeAvant = carte.codeParrain; carte = n;
        if (ANDROID) memoriser(n, prog);
        if (hlAffiche && (n.points || 0) === avant) { hlAffiche = false; rendreCarte(); }
        if ((n.points || 0) !== avant) walletSync(carte.id);
        if ((n.points || 0) > avant) rendreCarte(["ok", prog.type === "montant" ? `✓ +${n.points - avant} point${n.points - avant > 1 ? "s" : ""}` : `✓ +${n.points - avant} ${n.points - avant > 1 ? unite(prog) : "point"} ajouté${n.points - avant > 1 ? "s" : ""}`], true);
        else if ((n.points || 0) < avant) rendreCarte(["ok", "🎁 Récompense utilisée. Merci et à bientôt !"]);
        else if (n.voteDispo !== voteAvant || n.codeParrain !== codeAvant) rendreCarte();
      } catch (e) {}
    }, 8000);
  }
  async function ouvrirCarte(cid, msg, nouveau) {
    fondPage("");
    let hl = null;
    try {
      carte = await lire("fidCartes/" + cid);
      if (carte) prog = await lire("fidProgrammes/" + carte.pid);
    } catch (e) {
      hl = ANDROID ? memoire(cid) : null; if (!hl) throw e;   // 📴 pas de réseau : la dernière carte connue
      carte = hl.c; prog = hl.p;
      const d = new Date(hl.t);
      msg = ["info hl", `📴 Hors connexion : votre carte telle qu’au ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Elle se met à jour dès que le réseau revient.`];
    }
    hlAffiche = !!hl;
    if (!carte) { etat("Carte introuvable", "Demandez une nouvelle carte au commerçant."); return; }
    if (!prog) { etat("Programme introuvable", "Ce programme de fidélité n’existe plus."); return; }
    if (coupe(prog)) { etat("Carte momentanément indisponible", "Le programme de fidélité de ce commerce est en pause. Vos points sont gardés."); return; }
    // le lien de la page devient celui de SA carte AVANT de préparer l'icône d'accueil :
    // « Ajouter à l'écran d'accueil » ouvre alors directement sa carte (plus de formulaire)
    if (new URLSearchParams(location.search).get("c") !== carte.id) history.replaceState(null, "", "/f/?c=" + carte.id);
    if (SW_OK) ecranCid = carte.id;
    theme(prog); lsSet("nfcwork-fid-" + carte.pid, carte.id);
    if (ANDROID && !hl) memoriser(carte, prog);
    if (window.NFCW_PREAVIS && prog.expire) NFCW_PREAVIS(prog.preavis, prog.expire);
    rendreCarte(msg, nouveau); suivre();
    if (ecranCid) installerEcran(prog, carte);
  }

  /* ---------- 📱 téléphone caisse : le client scanne le QR qui change toutes les 30 s ---------- */
  // /f/?k=<programme>&w=<fenêtre de 30 s>&j=<code>  → +1 point si le code est bon, s'il n'a pas expiré et si le délai entre 2 points est passé (vérifié par Firebase)
  const SCAN = "nfcwork-fid-scan";
  async function scanCaisse(pid, w, j) {
    const cid = lsGet("nfcwork-fid-" + pid);
    const c = cid ? await lire("fidCartes/" + cid).catch(() => null) : null;
    if (!c) { try { sessionStorage.setItem(SCAN, JSON.stringify({ pid, w, j, t: Date.now() })); } catch (e) {} await inscription(pid); return; }
    await pointCaisse(c.id, w, j);
  }
  async function pointCaisse(cid, w, j) {
    try { sessionStorage.removeItem(SCAN); } catch (e) {}
    etat("", "Ajout de votre point…", true);
    try {
      await commit({ update: { name: nomDoc("fidCartes/" + cid), fields: { jeton: enc(j), jw: enc(w) } }, updateMask: { fieldPaths: ["jeton", "jw"] },
        updateTransforms: [{ fieldPath: "points", increment: { integerValue: "1" } }, { fieldPath: "total", increment: { integerValue: "1" } }, { fieldPath: "lastAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { exists: true } });
      history.replaceState(null, "", "/f/?c=" + cid); walletSync(cid);
      await ouvrirCarte(cid, ["ok", "✓ +1 point ajouté. Merci et à bientôt !"], true);
    } catch (x) {
      console.warn(x); history.replaceState(null, "", "/f/?c=" + cid);
      const c = await lire("fidCartes/" + cid).catch(() => null), p = c ? await lire("fidProgrammes/" + c.pid).catch(() => null) : null;
      const prochain = c && p ? tsMs(c.lastAt) + (p.delaiH || 3) * 3600000 : 0;
      const msg = prochain > Date.now() ? `Vous avez déjà eu votre point. Prochain point possible à ${new Date(prochain).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.`
        : "Ce QR a expiré : scannez le code affiché maintenant sur le téléphone de la caisse.";
      await ouvrirCarte(cid, ["info", msg]);
    }
  }

  /* ---------- un numéro = une seule carte ----------
     l'identifiant de la carte est calculé à partir du commerce + du numéro (06…, +212 6…, 00212 6… → même numéro) :
     le client qui recrée sa carte (application ajoutée à l'écran d'accueil, autre navigateur, nouveau téléphone…)
     retrouve SA carte avec ses points, au lieu d'en créer une deuxième */
  const telNorm = t => { const d = String(t || "").replace(/\D/g, ""); return d.slice(-9); };
  // affichage pendant la saisie : 06 12 34 56 78 · +212 6 12 34 56 78 · 00212 6 12 34 56 78 (rien d'autre n'est modifié)
  const telAffiche = v => {
    const plus = /^\s*\+/.test(v), d = String(v).replace(/\D/g, "");
    const paires = x => x.replace(/(\d{2})(?=\d)/g, "$1 ");
    if (plus && d.startsWith("212")) return ("+212 " + (d.length > 3 ? d.slice(3, 4) + (d.length > 4 ? " " + paires(d.slice(4)) : "") : "")).trim();
    if (d.startsWith("00212")) return ("00212 " + (d.length > 5 ? d.slice(5, 6) + (d.length > 6 ? " " + paires(d.slice(6)) : "") : "")).trim();
    return (plus ? "+" : "") + paires(d);
  };
  // ✉️ format de l'e-mail (même motif que les règles Firestore de fidClients)
  const mailOk = m => m.length <= 120 && /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(m) && !/\.\.|^\.|\.@|@-|-\./.test(m);
  // 🎂 date de naissance : "AAAA-MM-JJ", "" si rien n'est choisi, false si incomplète ou impossible (31 février, dans le futur…)
  const dateNaissance = (j, m, a) => {
    if (!j && !m && !a) return "";
    if (!j || !m || !a) return false;
    const d = new Date(Date.UTC(+a, +m - 1, +j));
    if (d.getUTCDate() !== +j || d.getUTCMonth() !== +m - 1 || d > new Date()) return false;
    return `${a}-${m}-${j}`;
  };
  async function idTel(pid, tel) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nfcwork-fid|" + pid + "|" + telNorm(tel))));
    const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "";
    for (let i = 0; i < 20; i++) s += a[h[i] % a.length];
    return s;
  }

  /* ---------- inscription ---------- */
  async function inscription(pid) {
    prog = await lire("fidProgrammes/" + pid);
    if (!prog || prog.actif === false || coupe(prog)) { etat("Programme indisponible", "Ce programme de fidélité n’est pas actif pour l’instant."); return; }
    theme(prog);
    if (window.NFCW_PREAVIS && prog.expire) NFCW_PREAVIS(prog.preavis, prog.expire);
    const deja = lsGet("nfcwork-fid-" + pid);
    if (deja) {
      const c = await lire("fidCartes/" + deja).catch(() => null);
      if (c) {
        await ouvrirCarte(deja); return;
      }
    }
    const bonusI = nbP(prog, prog.parrainBonus, 0), invite = REF && parrainOn(prog);
    // ✉️ e-mail du client, réglé par commerce (NFC WORK) : "off" (par défaut), "facultatif" ou "obligatoire"
    const modeMail = ["facultatif", "obligatoire"].includes(prog.emailMode) ? prog.emailMode : "off";
    const anMax = new Date().getFullYear();
    const opt = (v, t) => `<option value="${v}">${t}</option>`;
    const fond = FONDS[pid] || ""; fondPage(fond);
    app.innerHTML = `${fond ? fondHaut(fond) : ""}${brand(prog)}
      ${invite ? `<div class="invite">🤝 Un ami vous invite chez <b>${esc(prog.nom)}</b>.${bonusI > 0 ? ` Votre 1re visite vous rapporte <b>${esc(nbTampons(prog, bonusI))} en plus</b>.` : ""}</div>` : ""}
      <div class="paper"><h2>Votre carte fidélité</h2><p>${esc(regle(prog))}. C’est gratuit, sans application.</p>
      ${prog.guide ? `<ol style="color:var(--muted);margin:0 0 16px;padding-inline-start:20px;line-height:1.6">${prog.guide.split(/\n+/).filter(Boolean).map(l => `<li>${esc(l)}</li>`).join("")}</ol>` : ""}
      <form id="jf" novalidate>
      <div class="duo"><label>Prénom<input id="jn" required maxlength="60" autocomplete="given-name" autocapitalize="words" enterkeyhint="next" placeholder="Votre prénom"></label>
      <label>Nom<input id="jnf" required maxlength="60" autocomplete="family-name" autocapitalize="words" enterkeyhint="next" placeholder="Votre nom"></label></div>
      <label>Téléphone<input id="jt" type="tel" inputmode="tel" required maxlength="30" autocomplete="tel" placeholder="06 XX XX XX XX" enterkeyhint="next"></label>
      ${modeMail === "off" ? "" : `<label>E-mail${modeMail === "facultatif" ? ` <span class="fac">facultatif</span>` : ""}<input id="jmail" type="email" inputmode="email" maxlength="120" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="votremail@gmail.com" ${modeMail === "obligatoire" ? "required" : ""}></label>`}
      <div class="lbl-g">Date de naissance <span class="fac">facultatif</span></div>
      <div class="dn"><select id="jj" aria-label="Jour de naissance">${opt("", "Jour")}${Array.from({ length: 31 }, (_, i) => opt(String(i + 1).padStart(2, "0"), i + 1)).join("")}</select>
        <select id="jm" aria-label="Mois de naissance">${opt("", "Mois")}${["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"].map((m, i) => opt(String(i + 1).padStart(2, "0"), m)).join("")}</select>
        <select id="ja" aria-label="Année de naissance">${opt("", "Année")}${Array.from({ length: anMax - 1920 + 1 }, (_, i) => opt(anMax - i, anMax - i)).join("")}</select></div>
      <p class="aide">Pour vous souhaiter votre anniversaire.</p>
      ${modeMail === "off" ? "" : `<label class="accord"><input type="checkbox" id="joffres"><span class="coche" aria-hidden="true"></span><span>J’accepte de recevoir les offres de ${esc(prog.nom)} par e-mail.</span></label>`}
      <p class="err" id="je" role="alert"></p><button class="btn primary">Créer ma carte</button></form>
      <p class="tip" style="margin:12px 0 0">Vous avez déjà une carte ? Entrez le <b>même numéro</b> : vous retrouvez votre carte et vos points.</p></div>
      <p class="tip">Vos informations servent seulement à votre carte chez ${esc(prog.nom)}.${modeMail === "off" ? "" : " Vous recevez ses offres par e-mail seulement si vous cochez la case, et vous pouvez vous désinscrire à tout moment."}</p>${pied}`;
    app.querySelectorAll(".dn select").forEach(s => { const m = () => s.classList.toggle("vide", !s.value); m(); s.addEventListener("change", m); });
    const jt = document.getElementById("jt");
    jt.addEventListener("input", () => {
      const avant = jt.value, pos = jt.selectionStart == null ? avant.length : jt.selectionStart;
      const utiles = avant.slice(0, pos).replace(/[^\d+]/g, "").length;   // chiffres (et +) avant le curseur
      const apres = telAffiche(avant);
      if (apres === avant) return;
      jt.value = apres;
      let i = 0, n = 0; while (i < apres.length && n < utiles) { if (/[\d+]/.test(apres[i])) n++; i++; }
      try { jt.setSelectionRange(i, i); } catch (e) {}
    });
    document.getElementById("jf").onsubmit = async e => {
      e.preventDefault();
      const val = id => { const x = document.getElementById(id); return x ? x.value.replace(/\s+/g, " ").trim() : ""; };
      const nom = val("jn"), nomF = val("jnf"), tel = val("jt").replace(/\s/g, ""), b = e.target.querySelector("button"), err = document.getElementById("je");
      const mail = val("jmail").replace(/\s/g, "").toLowerCase(), offres = !!(document.getElementById("joffres") || {}).checked;
      const jj = val("jj"), jm = val("jm"), ja = val("ja");
      const faute = (msg, id) => { err.textContent = msg; const x = id && document.getElementById(id); if (x) x.focus(); };
      if (!nom) return faute("Écrivez votre prénom.", "jn");
      if (!nomF) return faute("Écrivez votre nom.", "jnf");
      if (tel.replace(/\D/g, "").length < 9) return faute("Numéro de téléphone incomplet.", "jt");
      if (modeMail === "obligatoire" && !mail) return faute("Écrivez votre e-mail.", "jmail");
      if (mail && !mailOk(mail)) return faute("Cet e-mail n’a pas l’air correct. Exemple : prenom@gmail.com", "jmail");
      if (offres && !mail) return faute("Écrivez votre e-mail pour recevoir les offres.", "jmail");
      const naissance = dateNaissance(jj, jm, ja);
      if (naissance === false) return faute("Date de naissance incomplète ou impossible : choisissez le jour, le mois et l’année, ou laissez les trois vides.", "jj");
      err.textContent = "";
      b.disabled = true; b.textContent = "Création…";
      let cid = "";
      try {
        cid = await idTel(pid, tel);
        // ce numéro a déjà une carte chez ce commerce → on la rouvre (mêmes points)
        const ex = await lire("fidCartes/" + cid);
        if (ex) {
          lsSet("nfcwork-fid-" + pid, cid);
          let sc0 = null; try { sc0 = JSON.parse(sessionStorage.getItem(SCAN) || "null"); } catch (e) {}
          if (sc0 && sc0.pid === pid && Date.now() - sc0.t < 10 * 60000) { await pointCaisse(cid, sc0.w, sc0.j); return; }
          await ouvrirCarte(cid, ["ok", `👋 Bon retour ${esc(ex.nom || nom)} ! Votre carte est retrouvée, avec vos points.`]);
          return;
        }
        const champs = { pid: enc(pid), ownerEmail: enc(prog.ownerEmail || ""), nom: enc(nom.slice(0, 60)), tel: enc(tel.slice(0, 30)),
            points: enc(0), total: enc(0), recompenses: enc(0), lastAt: enc({ ts: "1970-01-01T00:00:00Z" }) };
        const carteW = f => ({ update: { name: nomDoc("fidCartes/" + cid), fields: f },
          updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: false } });
        // la carte (lisible avec son lien) garde ses champs habituels ; nom de famille, e-mail, date de naissance et accord
        // vont dans fidClients/{cid}, lisible seulement par le gérant du commerce et NFC WORK. Les deux sont écrits ensemble.
        const fiche = { pid: enc(pid), ownerEmail: enc(prog.ownerEmail || ""), prenom: enc(nom.slice(0, 60)), nom: enc(nomF.slice(0, 60)), offresEmail: enc(offres) };
        if (mail) fiche.email = enc(mail);
        if (naissance) fiche.naissance = enc(naissance);
        const ficheW = { update: { name: nomDoc("fidClients/" + cid), fields: fiche },
          updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }, ...(offres ? [{ fieldPath: "offresDate", setToServerValue: "REQUEST_TIME" }] : [])],
          currentDocument: { exists: false } };
        try { await commit([carteW(Object.assign(naissance ? { anniv: enc(naissance.slice(5)) } : {}, champs)), ficheW]); }
        catch (x) { if (x && x.status === 409) throw x; console.warn("fiche client refusée, carte seule", x && x.body); await commit(carteW(champs)); }   // règles anciennes : la carte seule, comme avant
        lsSet("nfcwork-fid-" + pid, cid);
        if (PL) boutiqueFn(cid);   // sans attendre : la carte s'ouvre tout de suite, même si cet appel échoue
        let sc = null; try { sc = JSON.parse(sessionStorage.getItem(SCAN) || "null"); } catch (e) {}
        if (sc && sc.pid === pid && Date.now() - sc.t < 10 * 60000) { await pointCaisse(cid, sc.w, sc.j); return; }
        // 🤝 venu par un lien de parrainage : on le déclare (« en attente » jusqu'à sa 1re visite, aucun point maintenant)
        let parr = null;
        if (invite) parr = await parrainFn({ action: "filleul", cid, ref: REF, appareil: appareil() });
        autoWallet = cid;
        const bonus = parr && parr.ok && parr.bonus > 0 ? `🎁 ${esc(nbTampons(prog, parr.bonus))} en plus à votre 1re visite.` : "";
        await ouvrirCarte(cid, ["ok cree", (ANDROID ? "✓ Carte créée ! Ajoutez-la à votre écran 👇" : "✓ Carte créée ! Ajoutez-la à votre Wallet 👇") + (bonus ? "<br>" + bonus : ""), bonus]);
      } catch (x) {
        // créée entre-temps (double clic, deux onglets) → on l'ouvre
        if (cid && x && x.status === 409) { const ex = await lire("fidCartes/" + cid).catch(() => null); if (ex) { lsSet("nfcwork-fid-" + pid, cid); await ouvrirCarte(cid); return; } }
        console.error(x); b.disabled = false; b.textContent = "Créer ma carte";
        document.getElementById("je").textContent = "Impossible de créer la carte. Vérifiez la connexion et réessayez.";
      }
    };
  }

  /* ---------- employé : ses points du mois (lecture seule) ---------- */
  async function employe(eid) {
    fondPage("");
    const em = await lire("fidEmployes/" + eid);
    if (!em) { etat("Code inconnu", "Ce code employé n’existe pas."); return; }
    prog = await lire("fidProgrammes/" + em.pid);
    if (!prog) { etat("Programme introuvable", ""); return; }
    if (coupe(prog)) { etat("Programme en pause", "Le programme de fidélité de ce commerce est momentanément suspendu."); return; }
    theme(prog);
    const d = new Date(), k = moisCle(d); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
    const kp = moisCle(d), pts = (em.m || {})[k] || 0, prec = (em.m || {})[kp] || 0;
    const nom = kk => new Date(Date.UTC(+kk.slice(0, 4), +kk.slice(4) - 1, 1)).toLocaleDateString("fr-FR", { month: "long" });
    app.innerHTML = `${brand(prog)}
      <div class="paper emp"><div class="av">${esc((em.nom || "?").trim()[0].toUpperCase())}</div>
        <h2>${esc(em.nom)}</h2><p>${esc(prog.nom)}${prog.primeEmploye ? `<br>🏆 ${esc(prog.primeEmploye)}` : ""}</p>
        <div class="card" style="text-align:center"><div class="lbl">Mes points · ${esc(nom(k))}</div><div class="big" style="margin-top:8px">${pts}</div></div>
        <p class="tip">${prec ? `${esc(nom(kp))} : ${prec} points<br>` : ""}Un point par client servi, enregistré à la caisse ou confirmé par le client.</p></div>
      ${pro ? `<div class="pro"><b>Espace commerçant</b><a class="btn primary" href="/espace/fidelite.html#e=${esc(eid)}">Voir dans l’Espace</a></div>` : ""}
      ${pied}`;
  }

  /* ---------- aiguillage ---------- */
  const c = clean(qs.get("c")), p = clean(qs.get("p")), e = clean(qs.get("e")), k = clean(qs.get("k"), 60);
  const kw = parseInt(qs.get("w"), 10), kj = String(qs.get("j") || "").replace(/[^0-9a-f]/g, "").slice(0, 64);
  // lien propre nfcwork.ma/f/<nom> : si ce n'est pas l'identifiant du programme, c'est un alias (settings/fidlien-<nom>)
  const resoudre = async x => { const pr = await lire("fidProgrammes/" + x).catch(() => null); if (pr) return x; const a = await lire("settings/fidlien-" + x).catch(() => null); return (a && a.pid) || x; };
  (k && kw && kj.length === 64 ? scanCaisse(k, kw, kj) : c ? ouvrirCarte(c) : p ? resoudre(p).then(inscription) : e ? employe(e) : Promise.resolve(etat("Carte fidélité", "Scannez le QR de votre commerce pour obtenir votre carte.")))
    .catch(err => { console.error(err); etat("Connexion impossible", "Vérifiez votre connexion Internet et réessayez."); });
})();
