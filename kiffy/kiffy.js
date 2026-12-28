/* =========================================================
   KIFFY — app du commerçant (PWA, mobile d'abord) · maquettes : design/kiffy/
   Données partagées avec l'Espace (/espace/fidelite.js), les cartes clients (/f/) et le Worker Wallet :
     fidProgrammes, fidCartes, fidEmployes, fidSecrets (pins), fidFonds, kiffyPaiements, fidPlaques.
   Rôles : admin NFC WORK (Espace NFC WORK) · compte du commerce → code PIN gérant ou employé.
   Écritures sur une carte : Cloud Function « kiffyVisite » (jamais d'écriture directe des points).
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const app = $("#app");
  const SITE = "https://nfcwork.ma";
  const WALLET = window.NFCW_WALLET || "", APPLE_WS = window.NFCW_APPLE_WS || "";
  const ADMIN = String(window.ADMIN_EMAIL || "").trim().toLowerCase();
  const WHATSAPP = typeof CONFIG !== "undefined" && CONFIG.whatsapp ? CONFIG.whatsapp : "";
  const NATIF = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

  /* écran fixe comme une app : pas de zoom à deux doigts (iOS ignore user-scalable=no dans Safari) ;
     clavier ouvert → le champ actif est ramené dans la partie visible de #app (la page elle-même ne défile pas) */
  ["gesturestart", "gesturechange", "gestureend"].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
  document.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  let clavierT = 0;
  const montrerChamp = () => {
    clearTimeout(clavierT);
    clavierT = setTimeout(() => {
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "color" && a.type !== "file") a.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 80);
  };
  window.addEventListener("resize", montrerChamp);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", montrerChamp);

  // Firebase pas chargé : presque toujours une absence de réseau au tout premier lancement → message clair, relance automatique
  if (!window.FIREBASE_CONFIG || !window.firebase) {
    app.innerHTML = `<div class="ecran"><div class="page" style="padding:60px 24px;gap:14px;text-align:center"><div style="font-family:var(--logo);font-weight:800;font-size:56px;color:#16C172">kiffy</div>
      <div class="carte"><h3>Pas de connexion internet</h3><p class="muted" style="font-size:14px;margin:6px 0 0">Kiffy se relance tout seul dès que le réseau revient.</p></div>
      <button class="btn-noir" onclick="location.reload()">Réessayer</button></div></div>`;
    window.addEventListener("online", () => location.reload());
    return;
  }
  // tests en local : http://localhost:5500/kiffy/?emu → émulateurs Firebase (projet demo-kiffy, aucune vraie donnée)
  const EMU = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("emu");
  // sans authDomain : Firebase Auth ne charge plus l'iframe Google des connexions « popup / redirection » (Kiffy n'en a pas besoin).
  // Sur iPhone, en mode « écran d'accueil », cette iframe pouvait bloquer le démarrage jusqu'à 60 s (écran vert figé).
  const CFG = Object.assign({}, window.FIREBASE_CONFIG, { authDomain: undefined }, EMU ? { projectId: "demo-kiffy" } : {});
  firebase.initializeApp(CFG);
  const auth = firebase.auth(), db = firebase.firestore(), fns = firebase.app().functions("europe-west1");
  if (EMU) { auth.useEmulator("http://127.0.0.1:9099", { disableWarnings: true }); db.useEmulator("127.0.0.1", 8080); fns.useEmulator("127.0.0.1", 5001); }
  if (NATIF) db.enablePersistence({ synchronizeTabs: false }).catch(() => {});   // app : clients et cartes lisibles sans réseau
  // prix et abonnements : affichés seulement dans l'espace NFC WORK (admin) ; le gérant ne voit jamais de prix ni de paiement
  const PRIX = true;
  // session gardée sur le téléphone (persistance Firebase par défaut : IndexedDB) ; app native seulement : copie de secours dans le Keychain / Keystore
  const ID = NATIF && window.KiffyNatif && window.KiffyNatif.identifiants;
  window.addEventListener("offline", () => toast("Hors ligne : les visites seront possibles dès le retour du réseau.", true));
  window.addEventListener("online", () => toast("De nouveau en ligne"));
  const FV = firebase.firestore.FieldValue, TS = firebase.firestore.Timestamp;
  const appel = (nom, data) => fns.httpsCallable(nom)(data).then(r => r.data);

  /* ---------------- icônes ---------------- */
  // Tabler (assets/icons/ui, licence MIT) : à la place des emojis des maquettes
  const ic = (n, t, extra) => `<i class="ic${t ? " s" + t : ""}" style="--i:url('../assets/icons/${n === "whatsapp" ? "brands" : "ui"}/${n}.svg')${extra ? ";" + extra : ""}" aria-hidden="true"></i>`;
  // dessins des maquettes (design/kiffy)
  const S = {
    retour: c => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${c || "#0A0A0A"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
    fermer: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
    chev: c => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${c || "#8A938E"}" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`,
    cloche: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0A0A0A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>`,
    scan: (t, c) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c || "#0A0A0A"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/></svg>`,
    bulle: (t, c) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z"/></svg>`,
    maison: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>`,
    gens: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/></svg>`,
    reglage: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
    loupe: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8A938E" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`,
    coche: (t, c) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
    cadeau: (t, c) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="2"/><path d="M2 9h20M12 9v12M12 9c-2-4-7-4-6-1s6 1 6 1c2-4 7-4 6-1s-6 1-6 1"/></svg>`,
    plus: (t, c) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
    envoyer: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#16C172" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg>`,
    ondes: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0A0A0A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8.5q2 3.5 0 7"/><path d="M10 6q4 6 0 12"/><path d="M14 3.5q6 8.5 0 17"/></svg>`,
    faceid: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16C172" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2M9 9v1M15 9v1M9 15c1.5 1.5 4.5 1.5 6 0"/></svg>`,
    boutique: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/></svg>`,
    plaques: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 8h3v3H8zM13 8h3M13 11h3M8 13h3M14 14h2v2h-2z"/></svg>`,
    billet: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9v.01M18 15v.01"/></svg>`,
    perso: c => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>`,
    coins: `<svg class="coins" width="264" height="264" viewBox="0 0 264 264" aria-hidden="true"><g fill="none" stroke="#16C172" stroke-width="6" stroke-linecap="round"><path d="M4 50V24A20 20 0 0 1 24 4h26"/><path d="M214 4h26a20 20 0 0 1 20 20v26"/><path d="M260 214v26a20 20 0 0 1-20 20h-26"/><path d="M50 260H24A20 20 0 0 1 4 240v-26"/></g></svg>`,
    cercles: (w, h, cx) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" style="position:absolute;left:0;top:0"><g fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"><circle cx="${cx}" cy="20" r="60"/><circle cx="${cx}" cy="20" r="100"/></g></svg>`,
    vague: `<svg class="vague" viewBox="0 0 560 26" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h560v8c-70 18-140 18-210 6s-140-14-210 2S70 30 0 12z" fill="#16C172"/></svg>`
  };

  /* ---------------- métiers, couleurs ---------------- */
  // les métiers (mêmes clés que l'Espace pour les anciens) ; photo = assets/wallet/fond-<clé>.png, vignette = assets/wallet/vignettes/fond-<clé>.jpg
  const M = (nom, rec, u, idees, type, ico) => ({ nom, rec, u, idees, type: type || "visites", ico });
  const METIERS = {
    cafe: M("Café", "Le 10e café offert", "cafés", ["1 boisson au choix offerte", "1 viennoiserie offerte"]),
    the: M("Salon de thé", "Le 10e thé offert", "thés", ["1 pâtisserie offerte", "1 théière offerte"]),
    snack: M("Snack", "1 sandwich offert", "commandes", ["1 menu offert", "1 boisson offerte"]),
    fastfood: M("Fast-food", "Le 8e menu offert", "menus", ["1 portion de frites offerte", "1 boisson offerte"]),
    pizzeria: M("Pizzeria", "La 9e pizza offerte", "pizzas", ["1 boisson 1 L offerte", "1 pizza familiale offerte"]),
    resto: M("Restaurant", "-50 DH sur l’addition", "repas", ["1 dessert offert", "1 boisson offerte"]),
    patisserie: M("Boulangerie / Pâtisserie", "1 gâteau offert", "visites", ["1 viennoiserie offerte", "-20 % sur une commande de fête"]),
    glacier: M("Glacier", "1 glace offerte", "commandes", ["La 7e crêpe offerte", "1 coupe 3 boules offerte"]),
    jus: M("Jus / Smoothies", "Le 10e jus offert", "jus", ["1 smoothie offert", "1 salade de fruits offerte"]),
    epicerie: M("Épicerie / Supérette", "Bon d’achat de 25 DH", "achats", ["1 article surprise offert", "-10 % sur le prochain panier"]),
    boucherie: M("Boucherie", "1 kg de viande hachée offert", "achats", ["500 g de merguez offerts", "-10 % sur la prochaine commande"]),
    lavage: M("Lavage auto", "Le 6e lavage offert", "lavages", ["1 lavage intérieur complet offert", "1 polissage offert"]),
    garage: M("Garage / Vidange", "La 5e vidange à -50 %", "vidanges", ["1 contrôle offert", "1 lavage offert"]),
    barber: M("Barbier", "La 9e coupe offerte", "coupes", ["1 barbe offerte", "1 soin du visage offert"]),
    coiffure: M("Salon de coiffure", "Le 8e brushing offert", "visites", ["1 soin capillaire offert", "-30 % sur une coloration"]),
    beaute: M("Institut de beauté", "1 soin du visage offert", "visites", ["1 brushing offert", "1 épilation offerte"]),
    ongles: M("Onglerie", "La 6e manucure offerte", "visites", ["1 pose de vernis offerte", "1 nail art offert"]),
    hammam: M("Hammam / Spa", "La 7e séance offerte", "séances", ["1 gommage offert", "1 massage offert"]),
    sport: M("Salle de sport", "Le 4e mois à -50 %", "mois", ["1 mois offert", "1 tenue de sport offerte"]),
    pressing: M("Pressing", "5 pièces nettoyées offertes", "visites", ["1 couette nettoyée offerte", "1 costume nettoyé offert"]),
    gaming: M("Salle de jeux / PlayStation", "2 heures offertes", "heures", ["1 boisson offerte", "1 tournoi gratuit"]),
    billard: M("Billard", "1 partie offerte", "parties", ["1 heure offerte", "1 boisson offerte"]),
    terrain: M("Terrain de foot / Padel", "Le 11e match offert", "matchs", ["1 heure offerte", "Boissons offertes pour l’équipe"]),
    cyber: M("Cyber / Impression", "50 impressions offertes", "visites", ["1 heure d’internet offerte", "1 reliure offerte"]),
    pharmacie: M("Pharmacie / Parapharmacie", "Bon d’achat de 30 DH", "achats", ["1 produit de soin offert", "-15 % sur la parapharmacie"]),
    opticien: M("Opticien", "-30 % sur la prochaine paire", "achats", ["1 contrôle de la vue offert", "1 étui et un nettoyage offerts"]),
    vetement: M("Vêtements", "-20 % sur le prochain achat", "achats", ["1 accessoire offert", "Bon d’achat de 50 DH"]),
    chaussures: M("Chaussures", "-20 % sur la prochaine paire", "achats", ["1 entretien offert", "Bon d’achat de 50 DH"]),
    parfumerie: M("Parfumerie", "1 parfum 30 ml offert", "achats", ["-20 % sur le prochain achat", "1 coffret découverte offert"]),
    telephone: M("Téléphonie / Accessoires", "1 protection d’écran offerte", "achats", ["-30 % sur la 4e réparation", "1 câble ou chargeur offert"]),
    librairie: M("Librairie", "Bon d’achat de 50 DH", "achats", ["1 livre offert", "-15 % sur la rentrée scolaire"]),
    fleuriste: M("Fleuriste", "1 bouquet offert", "achats", ["-20 % sur le prochain bouquet", "Livraison offerte"]),
    veterinaire: M("Clinique vétérinaire", "1 consultation offerte", "visites", ["1 toilettage offert", "-50 % sur un vaccin"]),
    location: M("Location", "La 6e location à -50 %", "locations", ["1 jour offert", "1 nuit offerte"]),
    autre: M("Autre", "Une surprise offerte", "visites", ["-10 % sur la prochaine visite", "Cadeau surprise"], "", "sparkles")
  };
  // exemple du message (« Message à tous ») adapté au métier : une chocolaterie ne vend pas de cafés
  const SUR_METIER = { cafe: "tous les cafés", the: "tous les thés", snack: "tous les menus", fastfood: "tous les menus", pizzeria: "toutes les pizzas", resto: "l’addition",
    patisserie: "tous les gâteaux", glacier: "toutes les glaces", jus: "tous les jus", epicerie: "tout le magasin", boucherie: "toute la viande", lavage: "tous les lavages",
    garage: "toutes les vidanges", barber: "toutes les coupes", coiffure: "tous les brushings", beaute: "tous les soins", ongles: "toutes les manucures", hammam: "toutes les séances",
    sport: "tous les abonnements", pressing: "tout le pressing", gaming: "toutes les parties", billard: "toutes les parties", terrain: "toutes les réservations",
    cyber: "toutes les impressions", pharmacie: "toute la parapharmacie", opticien: "toutes les montures", vetement: "toute la collection", chaussures: "toutes les chaussures",
    parfumerie: "tous les parfums", telephone: "tous les accessoires", librairie: "toutes les fournitures", fleuriste: "tous les bouquets", veterinaire: "tous les soins",
    location: "toutes les locations" };
  const exempleMsg = p => {
    const chocolat = /chocolat|jeff de bruges|praline/i.test(`${(p && p.nom) || ""} ${(p && p.groupe && p.groupe.nom) || ""}`);   // Jeff de Bruges : métier « Autre »
    return `-20 % sur ${chocolat ? "tous les ballotins" : SUR_METIER[p && p.metier] || "tous nos produits"} samedi et dimanche`;
  };
  const AVEC_PHOTO = k => k && !METIERS[k].ico;
  const photoMetier = k => AVEC_PHOTO(k) ? `../assets/wallet/fond-${k}.png` : "";
  const vignetteMetier = k => AVEC_PHOTO(k) ? `../assets/wallet/vignettes/fond-${k}.jpg` : "";
  const nomMetier = k => (METIERS[k] || METIERS.autre).nom;
  const COULEURS = ["#16C172", "#0A0A0A", "#1C5FD4", "#0EA5E9", "#7C3AED", "#C026D3", "#DB2777", "#E11D48", "#C8453D", "#EA580C", "#F59E0B", "#EAB308", "#84CC16", "#0F766E", "#14532D", "#7A2048", "#78350F", "#64748B"];
  const clair = hex => { const h = String(hex || "#16C172").replace("#", ""); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return 0.299 * r + 0.587 * g + 0.114 * b > 170; };
  const TARIF = { installation: 299, mensuel: 149, offre: 599, moisOfferts: 3 };   // anciens abonnements (« standard » / « offre ») : inchangés
  // nouveaux abonnements (depuis décembre 2026) : pack Essentiel ou Pro, payé au mois, aux 6 mois ou à l'année (mêmes prix que nfcwork.ma/carte-fidelite)
  const PACKS_KIFFY = { essentiel: { nom: "Essentiel", mois: 199, "6mois": 995, an: 1990 }, pro: { nom: "Pro", mois: 299, "6mois": 1495, an: 2990 } };
  const PERIODES_KIFFY = { mois: { n: 1, nom: "mensuel", court: "mois" }, "6mois": { n: 6, nom: "6 mois", court: "6 mois" }, an: { n: 12, nom: "annuel", court: "an" } };
  // offre fin d'année : 149 DH une fois (plaque, stickers, installation, décembre offert), abonnement à partir de janvier 2027
  const OFFRE_FIN_ANNEE = { prix: 149, jusqua: "2026-12-31", debutAbo: "202701", plaqueSupp: 149 };
  const offreDispo = () => jourPlus(0) <= OFFRE_FIN_ANNEE.jusqua;
  // pack du commerce (fonctions) : choisi par NFC WORK dans la fiche (champ « pack »), sinon celui de l'abonnement ;
  // ancien tarif (« standard » / « offre ») = « Standard », mêmes fonctions que l'Essentiel ; vide = pas d'abonnement Kiffy
  const NOMS_PACK = { essentiel: "Essentiel", pro: "Pro", standard: "Standard (ancien tarif)" };
  // ✉️ option e-mails promo PAR COMMERCE (admin NFC WORK seulement ; le serveur vérifie la même chose, functions/emails.js) :
  // fidProgrammes.kiffy.emails ; absente → désactivée, sauf Jeff de Bruges Rabat et Kénitra (activée à la mise en place)
  const EMAILS_INITIAL = ["jeef-de-bruges-rabat", "jeff-de-bruges-kenitra"];
  const emailsActifs = p => { const v = p && p.kiffy && p.kiffy.emails; return typeof v === "boolean" ? v : !!p && EMAILS_INITIAL.includes(p.id); };
  // limite propre à chaque commerce ou groupe (kiffyAdmin/emails.limites["g:<groupe>" | "p:<commerce>"]) ; 100 proposé, Jeff de Bruges 300 pour Rabat + Kénitra
  const LIMITE_COMMERCE = 100, LIMITES_INITIALES = { "g:jeff-de-bruges": 300 };
  const cleLimite = p => p && p.groupe && typeof p.groupe === "object" && p.groupe.id ? "g:" + p.groupe.id : "p:" + (p && p.id);
  const reglagesEmails = d => { d = d || {}; const n = parseInt(d.limite != null ? d.limite : d.limiteJour, 10);
    return { periode: d.periode === "mois" ? "mois" : "jour", limite: Number.isFinite(n) && n >= 0 ? n : 300, limites: d.limites && typeof d.limites === "object" ? d.limites : {} }; };
  const limiteDe = (R, cle) => { const n = parseInt(R.limites[cle], 10); return Number.isFinite(n) && n >= 0 ? n : LIMITES_INITIALES[cle] != null ? LIMITES_INITIALES[cle] : LIMITE_COMMERCE; };
  // commerces ou groupes qui ont l'option : clé → { nom, pids } (la somme de leurs limites ne dépasse jamais la limite totale)
  const entitesEmails = progs => { const m = {}; progs.filter(p => !p.arch && emailsActifs(p)).forEach(p => { const k = cleLimite(p); if (!m[k]) m[k] = { cle: k, nom: k.startsWith("g:") ? (p.groupe.nom || p.groupe.id) : p.nom, pids: [] }; m[k].pids.push(p.id); }); return m; };
  const packDe = p => { const k = (p && p.kiffy) || {}; return NOMS_PACK[p && p.pack] ? p.pack : NOMS_PACK[k.pack] ? k.pack : k.formule && k.formule !== "pack" ? "standard" : ""; };
  // parrainage permis : « Autorisé » / « Bloqué » par NFC WORK, sinon selon le pack (Pro seulement)
  const DANS_NAVIGATEUR = () => !NATIF && !(matchMedia("(display-mode: standalone)").matches || navigator.standalone === true);
  const ACCES_PARRAIN = { pack: "Selon le pack", autorise: "Autorisé", bloque: "Bloqué" };
  // 💯 mode Points (type « montant ») : mêmes règles que le serveur (functions/points.js)
  const modePoints = p => !!p && p.type === "montant";
  const paliersDe = p => { const l = (Array.isArray(p.paliers) ? p.paliers : []).map(x => ({ points: parseInt(x && x.points, 10) || 0, cadeau: String((x && x.cadeau) || "").trim() })).filter(x => x.points >= 1 && x.cadeau).sort((a, b) => a.points - b.points);
    return l.length ? l : [{ points: Math.max(1, parseInt(p.objectif, 10) || 10), cadeau: String(p.recompense || "Une récompense") }]; };
  const etatPoints = (p, pts) => { const l = paliersDe(p), prochain = l.find(x => x.points > pts) || null, atteints = l.filter(x => x.points <= pts);
    return { l, prochain, manque: prochain ? prochain.points - pts : 0, pret: atteints.length ? atteints[atteints.length - 1] : null, cible: (prochain || l[l.length - 1]).points }; };
  const regPts = (p, k, d) => { const n = parseInt(p[k], 10); return Number.isFinite(n) ? n : d; };
  const ANNULATION_MIN = 10;
  let derniereOp = null;   // dernière opération (mode Points) : bouton « Annuler » pendant 10 minutes
  const parrainPermis = p => p.parrainAcces === "autorise" ? true : p.parrainAcces === "bloque" ? false : packDe(p) === "pro";
  const moisEntre = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(4) - +a.slice(4));

  /* ---------------- outils ---------------- */
  const toast = (m, long) => { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), long ? 5000 : 2600); };
  const erreur = e => { console.error(e); const m = e && (e.message || e.code) || ""; toast(/permission|insufficient/i.test(m) ? "Action refusée pour ce compte." : !navigator.onLine || /network|unavailable|offline|internal/i.test(m) ? "Pas de connexion internet. Réessayez dans un instant." : m.length < 120 && m ? m : "Échec. Réessayez.", true); };
  const ms = v => v && v.toMillis ? v.toMillis() : v && v.seconds ? v.seconds * 1000 : typeof v === "number" ? v : 0;
  const moisCle = d => { d = new Date(d || Date.now()); return String(d.getUTCFullYear() * 100 + d.getUTCMonth() + 1); };
  const moisPlus = (k, n) => { const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(4) - 1 + n, 1)); return moisCle(d); };
  const nomMois = k => { const s = new Date(Date.UTC(+k.slice(0, 4), +k.slice(4) - 1, 1)).toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" }); return s[0].toUpperCase() + s.slice(1); };
  const jourMMJJ = (decal = 0) => new Date(Date.now() + decal * 864e5).toLocaleDateString("fr-CA", { timeZone: "Africa/Casablanca" }).slice(5);
  const jourPlus = n => new Date(Date.now() + n * 864e5).toLocaleDateString("fr-CA", { timeZone: "Africa/Casablanca" });
  const ilya = t => { if (!t) return "jamais"; const s = (Date.now() - t) / 1000; if (s < 60) return "à l’instant"; if (s < 3600) return `il y a ${Math.floor(s / 60)} min`; if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`; const j = Math.floor(s / 86400); return j === 1 ? "hier" : `il y a ${j} jours`; };
  const dateCourte = t => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const quand = t => { const d = new Date(t), auj = new Date(); const h = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); if (d.toDateString() === auj.toDateString()) return "Aujourd’hui, " + h; if (d.toDateString() === new Date(Date.now() - 864e5).toDateString()) return "Hier, " + h; return dateCourte(t); };
  const initiale = s => (String(s || "?").trim()[0] || "?").toUpperCase();
  const prenom = s => String(s || "Client").trim().split(/\s+/)[0];
  const masque = tel => { let d = String(tel || "").replace(/\D/g, ""); if (d.startsWith("212")) d = "0" + d.slice(3); return d.length < 6 ? "" : `${d.slice(0, 2)} •• •• •${d.slice(-3, -2)} ${d.slice(-2)}`; };
  const rid = n => { const a = "abcdefghijkmnopqrstuvwxyz23456789"; let s = ""; const r = crypto.getRandomValues(new Uint8Array(n)); for (const x of r) s += a[x % a.length]; return s; };
  const slugify = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "commerce";
  // même empreinte que l'Espace : les codes restent valables partout (jamais stockés en clair)
  const hachePin = async (pid, eid, pin) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`nfcw:${pid}:${eid}:${pin}`)))].map(x => x.toString(16).padStart(2, "0")).join("");
  const unite = p => p.unite || (p.type === "montant" ? "points" : "visites");
  const objectif = p => Math.max(1, parseInt(p.objectif, 10) || 10);
  const logoSrc = p => /^data:image\//.test(p.logoData || "") ? p.logoData : /^https?:\/\//.test(p.logo || "") ? p.logo : "";
  const logoHTML = p => logoSrc(p) ? `<img src="${esc(logoSrc(p))}" alt="">` : esc(initiale(p.nom));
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
  const logoTampon = (src, col) => `<i class="lr ${formeLogo(src) || "entier"}" style="--c:${esc(col || "#16C172")}"><img src="${esc(src)}" alt=""></i>`;
  const walletSync = cid => WALLET && !EMU && fetch(WALLET + "/google/sync?c=" + encodeURIComponent(cid), { mode: "no-cors" }).catch(() => {});
  const lienCarte = p => SITE + "/f/" + (p.court || p.id);

  /* ---------------- fenêtres ---------------- */
  function feuille(html, opts = {}) {
    const v = document.createElement("div"); v.className = "voile-f" + (opts.pin ? " pin-f" : "");
    v.innerHTML = `<div class="feuille${opts.noir ? " noir" : ""}" role="dialog" aria-modal="true">${html}</div>`;
    v.addEventListener("click", e => { if (e.target === v && !opts.bloque) fermer(); });
    const fermer = () => { v.remove(); opts.surFermer && opts.surFermer(); };
    v.fermer = fermer; $$("[data-fermer]", v).forEach(b => (b.onclick = fermer));
    document.body.appendChild(v); return v;
  }
  const confirmer = (titre, texte, oui = "Confirmer", danger) => new Promise(ok => {
    const f = feuille(`<h2>${esc(titre)}</h2>${texte ? `<p class="muted" style="margin:0;font-size:14px">${esc(texte)}</p>` : ""}
      <button class="btn-noir moyen${danger ? " danger" : ""}" data-oui>${esc(oui)}</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`, { surFermer: () => ok(false) });
    $("[data-oui]", f).onclick = () => { f.remove(); ok(true); };
  });

  /* ---------------- état ---------------- */
  let user = null, estAdmin = false;
  let P = null, mesProgs = [];                  // commerce affiché
  let cartes = [], employes = [], pins = {};
  let vueAdmin = "";                            // admin « voir comme le gérant » : pid
  let session = null;                           // { mode: "gerant" | "employe", eid }
  let dernierPinGerant = 0;
  let abos = [];
  let dernierResultat = null;                   // mode employé : dernière carte servie
  let progsAdmin = [], progsArchives = [], cartesAdmin = {}, cartesTout = [], paiementsAdmin = [];
  let ADM = null;                               // module « espace NFC WORK » (kiffy-admin.js)
  const cleSession = pid => "kiffy-session-" + pid;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const ssGet = k => { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const ssSet = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const desabonner = () => { abos.forEach(f => { try { f(); } catch (e) {} }); abos = []; };

  /* ---------------- 👥 groupe multi-villes : plusieurs commerces (une carte chacun), une seule Propriétaire ----------------
     fidProgrammes.groupe { id, nom } (NFC WORK) · magasins [{ id, nom, actif }] · fidEmployes.magasin · kiffyStats/{pid} (Functions)
     Les commerces sans groupe ni magasins ne changent pas. */
  let progsG = [], cartesG = [], employesG = [], statsG = {}, pinsG = {}, pinsGPret = true, msgNonLus = 0;
  const grpId = p => { p = p || P; return p && p.groupe && typeof p.groupe === "object" && p.groupe.id ? String(p.groupe.id) : ""; };
  const enGroupe = () => !!grpId() && progsG.length > 0;
  const plusieurs = () => enGroupe() && progsG.length > 1;
  const magasins = p => { p = p || P; return (p && Array.isArray(p.magasins) ? p.magasins : []).filter(m => m && m.id); };
  const magActifs = p => magasins(p).filter(m => m.actif !== false);
  const nomMag = (id, p) => (magasins(p).find(m => m.id === id) || {}).nom || "";
  const avecMagasins = () => enGroupe();   // groupe (Jeff de Bruges) seulement : les autres commerces gardent l'ancien chemin
  // « JEFF DE BRUGES KÉNITRA » dans le groupe « Jeff de Bruges » → « KÉNITRA »
  const nomCourt = p => { const n = String((p && p.nom) || ""), g = String((p && p.groupe && p.groupe.nom) || "").trim(); if (!g) return n;
    const sa = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return sa(n).startsWith(sa(g)) && n.slice(g.length).trim() ? n.slice(g.length).replace(/^[\s·\-–]+/, "").trim() : n; };
  const sansAcc = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const cleMagTel = () => "kiffy-mag-" + (P && P.id);   // magasin où se trouve ce téléphone (opérations du gérant)
  const magTel = () => { const m = lsGet(cleMagTel()) || ""; return magActifs().some(x => x.id === m) ? m : ""; };

  /* ---------------- démarrage ---------------- */
  // 🔁 un raté au démarrage (réseau lent au réveil du téléphone, serveur qui tarde…) : UN nouvel essai automatique avant « Kiffy ne répond pas ».
  // Le moment du dernier essai est gardé pour cette session : s'il date de moins d'une minute, le message s'affiche (jamais de boucle).
  const RELANCE = "kiffy-relance-auto";
  const relanceRecente = () => { try { return Date.now() - (parseInt(sessionStorage.getItem(RELANCE), 10) || 0) < 60000; } catch (e) { return true; } };
  let relanceEnCours = false;
  app.innerHTML = `<div class="chargement"><span class="logo-kiffy">kiffy</span>${relanceRecente() ? `<span class="charge-essai">Connexion…</span>` : ""}</div>`;
  // jamais d'écran figé : si l'écran vert reste plus de 12 s, ou si une erreur survient pendant le chargement → « Réessayer »
  function ecranPanne(detail) {
    if (!$(".chargement") || relanceEnCours) return;
    if (navigator.onLine && !relanceRecente()) {   // 1re panne : on recharge tout seul, l'écran vert reste affiché
      relanceEnCours = true;
      try { sessionStorage.setItem(RELANCE, String(Date.now())); } catch (e) {}
      console.log("Kiffy : nouvel essai automatique", detail ? String(detail).slice(0, 140) : "(délai)");
      return location.reload();
    }
    app.innerHTML = `<div class="ecran"><div class="bienvenue-haut" style="height:240px"><div class="logo-kiffy" style="font-size:64px">kiffy</div></div>${S.vague}
      <div class="page" style="padding:18px 24px"><div class="carte"><h3>Kiffy ne répond pas</h3><p class="muted" style="font-size:14px;margin:6px 0 0">${navigator.onLine ? "Le chargement prend trop de temps. Touchez « Réessayer »." : "Pas de connexion internet. Kiffy se relance tout seul dès que le réseau revient."}</p>${detail ? `<p class="muted" style="font-size:11px;margin:8px 0 0">${esc(String(detail).slice(0, 140))}</p>` : ""}</div>
      <button class="btn-noir" id="rp-re">Réessayer</button><button class="btn-clair" id="rp-raz" style="padding:12px">Vider le cache et réessayer</button></div></div>`;
    $("#rp-re").onclick = () => location.reload();
    $("#rp-raz").onclick = async () => {
      try { if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch (e) {}
      location.replace(location.pathname + "?v=" + Date.now() + location.hash);
    };
  }
  setTimeout(() => ecranPanne(), navigator.onLine ? 12000 : 1500);   // sans réseau : le message tout de suite
  // le réseau revient pendant le message « Pas de connexion internet » : on relance tout seul
  window.addEventListener("online", () => { if ($("#rp-re")) location.reload(); });
  window.addEventListener("error", e => ecranPanne(e.message));
  window.addEventListener("unhandledrejection", e => ecranPanne(e.reason && (e.reason.message || e.reason.code)));
  let essaiSilencieux = false;
  auth.onAuthStateChanged(async u => {
    desabonner(); user = u; P = null; session = null; vueAdmin = ""; cartes = []; employes = []; pins = {};
    $$(".voile-f").forEach(v => v.remove());   // changement de compte : aucune fenêtre ne reste ouverte
    if (!u) return (await reconnexionSilencieuse()) || ecranConnexion();
    estAdmin = u.emailVerified && String(u.email || "").toLowerCase() === ADMIN;
    if (estAdmin) { if (!/^#\/(admin|voir)/.test(location.hash)) location.hash = "#/admin"; return route(); }
    try {
      const q = await Promise.race([db.collection("fidProgrammes").where("ownerEmail", "==", String(u.email || "").toLowerCase()).get(), new Promise((_, ko) => setTimeout(() => ko(new Error("délai dépassé")), 15000))]);
      // serveur injoignable : Firestore répond « vide » depuis le cache du téléphone → c'est une panne, pas « aucun commerce »
      if (q.empty && q.metadata && q.metadata.fromCache) throw new Error("serveur injoignable");
      mesProgs = q.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => !p.arch);
    } catch (e) {   // réseau absent ou trop lent : on propose de réessayer (et pas « aucun commerce »)
      app.innerHTML = `<div class="chargement"><span class="logo-kiffy">kiffy</span></div>`; return ecranPanne(e && e.message);
    }
    if (!mesProgs.length) return ecranAucun();
    if (!u.emailVerified) return ecranAucun("Votre e-mail n’est pas encore vérifié. Demandez à NFC WORK de renvoyer l’accès.");
    const choisi = lsGet("kiffy-pid");
    ouvrirCommerce((mesProgs.find(p => p.id === choisi) || mesProgs[0]).id);
  });

  // la session Firebase a disparu (stockage vidé par iOS…) : on se reconnecte avec les identifiants du Keychain, sans rien demander
  async function reconnexionSilencieuse() {
    if (!ID || essaiSilencieux || lsGet("kiffy-sortie") === "1") return false;
    essaiSilencieux = true;
    const c = await ID.lire().catch(() => null);
    if (!c || !c.email || !c.mdp) return false;
    app.innerHTML = `<div class="chargement"><span class="logo-kiffy">kiffy</span></div>`;
    try { await auth.signInWithEmailAndPassword(c.email, c.mdp); return true; }
    catch (x) {
      if (/wrong-password|invalid-credential|user-not-found|user-disabled|invalid-login/i.test(x.code || "")) { await ID.effacer().catch(() => {}); return false; }   // mot de passe changé
      essaiSilencieux = false;
      app.innerHTML = `<div class="ecran"><div class="bienvenue-haut" style="height:240px"><div class="logo-kiffy" style="font-size:64px">kiffy</div></div>${S.vague}
        <div class="page" style="padding:18px 24px"><div class="carte"><h3>Pas de connexion internet</h3><p class="muted" style="font-size:14px;margin:6px 0 0">Kiffy se reconnecte tout seul dès que le réseau revient.</p></div><button class="btn-noir" id="rx">Réessayer</button></div></div>`;
      $("#rx").onclick = () => reconnexionSilencieuse().then(ok => ok || ecranConnexion());
      window.addEventListener("online", () => { if (!user) reconnexionSilencieuse(); }, { once: true });
      return true;
    }
  }
  // seule sortie : « Se déconnecter » (réglages), après confirmation → on efface aussi la copie du Keychain
  async function seDeconnecter(dejaConfirme) {
    if (!dejaConfirme && !(await confirmer("Se déconnecter ?", "Il faudra retaper l’e-mail et le mot de passe sur ce téléphone.", "Se déconnecter", true))) return;
    if (jetonPush) { await appel("kiffyAppareil", { token: jetonPush, retirer: true }).catch(() => {}); jetonPush = ""; }
    if (P) ssSet(cleSession(P.id), null);
    ssSet("kiffy-admin-ok", null);
    if (ID) await ID.effacer().catch(() => {});
    lsSet("kiffy-sortie", "1");
    return auth.signOut();
  }

  function ouvrirCommerce(pid, admin) {
    desabonner(); cartes = []; employes = []; pins = {}; pinsCharges = false; progsG = []; cartesG = []; employesG = []; statsG = {}; pinsG = {}; pinsGPret = true;
    vueAdmin = admin ? pid : ""; lsSet("kiffy-pid", admin ? lsGet("kiffy-pid") : pid);
    session = admin ? { mode: "gerant" } : ssGet(cleSession(pid));
    let pret = false;
    abos.push(db.doc("fidProgrammes/" + pid).onSnapshot(d => { P = d.exists ? { id: d.id, ...d.data() } : null; if (!pret) { pret = true; route(); } else rafraichir(); }, erreur));
    const base = col => admin ? db.collection(col).where("pid", "==", pid) : db.collection(col).where("ownerEmail", "==", String(user.email).toLowerCase());
    abos.push(base("fidCartes").onSnapshot(s => { cartes = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => c.pid === pid); rafraichir(); }, erreur));
    abos.push(base("fidEmployes").onSnapshot(s => { employes = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => e.pid === pid); rafraichir(); }, erreur));
    chargerPins(pid);
    ouvrirGroupe(pid, admin);
  }
  // 👥 les autres commerces du groupe (même Propriétaire) : cartes, employés, statistiques, code du gérant
  function ouvrirGroupe(pid, admin) {
    const src = admin ? [...progsAdmin, ...mesProgs] : mesProgs, p0 = src.find(x => x.id === pid), gid = grpId(p0);
    const statsDe = id => abos.push(db.doc("kiffyStats/" + id).onSnapshot(d => { statsG[id] = d.exists ? d.data() : {}; rafraichir(); }, () => {}));
    if (!gid) return;
    const mail = String((p0 && p0.ownerEmail) || "").toLowerCase();
    progsG = src.filter((x, i, a) => grpId(x) === gid && String(x.ownerEmail || "").toLowerCase() === mail && !x.arch && a.findIndex(y => y.id === x.id) === i)
      .sort((a, b) => (ms(a.createdAt) || 0) - (ms(b.createdAt) || 0) || String(a.nom).localeCompare(String(b.nom)));   // la ville d'origine d'abord
    const ids = progsG.map(x => x.id);
    ids.forEach(statsDe);
    pinsGPret = false;
    Promise.all(ids.filter(id => id !== pid).map(id => db.doc("fidSecrets/" + id).get().then(s => { const h = s.exists && s.data().pins && s.data().pins.gerant; if (h) pinsG[id] = h; }).catch(() => {})))
      .then(() => { pinsGPret = true; rafraichir(); });
    if (admin) {   // NFC WORK « voir comme le gérant » : cartes et employés du groupe par commerce
      abos.push(db.collection("fidCartes").where("pid", "in", ids.slice(0, 10)).onSnapshot(s => { cartesG = s.docs.map(d => ({ id: d.id, ...d.data() })); rafraichir(); }, erreur));
      abos.push(db.collection("fidEmployes").where("pid", "in", ids.slice(0, 10)).onSnapshot(s => { employesG = s.docs.map(d => ({ id: d.id, ...d.data() })); rafraichir(); }, erreur));
    } else {
      abos.push(db.collection("fidCartes").where("ownerEmail", "==", String(user.email).toLowerCase()).onSnapshot(s => { cartesG = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => ids.includes(c.pid)); rafraichir(); }, erreur));
      abos.push(db.collection("fidEmployes").where("ownerEmail", "==", String(user.email).toLowerCase()).onSnapshot(s => { employesG = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => ids.includes(e.pid)); rafraichir(); }, erreur));
    }
  }
  // changer de ville sans retaper le code : la session du gérant suit (même Propriétaire)
  function changerCommerce(pid) {
    if (!P || pid === P.id) return aller("#/accueil");
    if (!progsG.some(x => x.id === pid)) return;
    if (!vueAdmin) { ssSet(cleSession(pid), { mode: "gerant" }); lsSet("kiffy-pid", pid); lsSet("kiffy-mode-" + pid, "gerant"); }
    const dp = dernierPinGerant; ouvrirCommerce(pid, !!vueAdmin); dernierPinGerant = dp;
    history.replaceState(null, "", "#/accueil");
  }
  let pinsCharges = false;
  const chargerPins = pid => db.doc("fidSecrets/" + pid).get().then(s => { pins = (s.exists && s.data().pins) || {}; pinsCharges = true; rafraichir(); })
    .catch(() => { pins = {}; pinsCharges = true; rafraichir(); });
  // un changement de données : on redessine l'écran courant (sauf pendant une saisie)
  let rafT = 0;
  function rafraichir() {
    clearTimeout(rafT);
    rafT = setTimeout(() => { const a = document.activeElement; if (a && /INPUT|TEXTAREA/.test(a.tagName) && app.contains(a)) return; if ($(".voile-f")) return; route(true); }, 120);
  }

  /* ---------------- routes ---------------- */
  window.addEventListener("hashchange", () => route());
  let scanActif = null, scanWeb = false, scanEnPause = false, routeActuelle = "", routePrecedente = "", origineScan = "#/accueil", clientDepuisScan = "";
  // aller vers un écran sans ajouter d'étape dans l'historique : le scan et la carte trouvée se remplacent,
  // donc « retour » (bouton, geste, Android) ne peut jamais boucler entre le scan et la carte
  const remplacer = h => { if (location.hash !== h) history.replaceState(null, "", h); route(); };
  function route(rafraichissement) {
    if (!rafraichissement && scanActif) { scanActif(); scanActif = null; scanWeb = false; }
    const h = location.hash.replace(/^#\/?/, "") || "", [r, a] = h.split("/");
    if (!rafraichissement && h !== routeActuelle) { routePrecedente = routeActuelle; routeActuelle = h; }
    if (r !== "fiches") fiches = null;   // ✉️ Base clients : rien ne reste en mémoire hors de l'écran
    document.body.classList.remove("sombre");
    document.body.classList.toggle("vue-admin", !!vueAdmin);
    if (!rafraichissement) app.scrollTop = 0;   // nouvel écran : on repart du haut
    if (!user) return ecranConnexion();
    if (estAdmin && !vueAdmin) {
      if (!adminOuvert()) return rafraichissement ? null : ecranVerrouAdmin();
      if (!amorceGroupesFaite) amorcerGroupes().catch(e => console.warn("amorce groupes", e)).then(() => amorcerEmails()).catch(e => console.warn("amorce e-mails", e)).then(() => amorcerJdbTextes()).catch(e => console.warn("amorce textes Jeff", e));
      if (r === "voir" && a) { ouvrirCommerce(a, true); location.hash = "#/accueil"; return; }
      if (rafraichissement) return;
      if (r === "admin" && ADM && ADM.route(h.split("/").slice(1).map(x => decodeURIComponent(x)))) return;
      if (r === "admin" && a === "creer") return adminCreer();
      if (r === "admin" && a === "modifier") return adminCreer(h.split("/")[2]);
      if (r === "admin" && a === "c") return adminCommerce(h.split("/")[2]);
      if (r === "admin" && a === "paiements") return adminPaiements();
      if (r === "admin" && a === "plaques") return adminPlaques();
      if (r === "admin" && a === "groupes") return adminGroupes(decodeURIComponent(h.split("/")[2] || ""));
      return adminAccueil();
    }
    if (!P) return vueAdmin ? null : ecranAucun("Ce commerce n’existe plus.");
    if (!session) {
      if (!pinsCharges || !pinsGPret) { app.innerHTML = `<div class="chargement"><span class="logo-kiffy">kiffy</span></div>`; return; }
      if (rafraichissement && $(".pin")) return;   // ne pas effacer un code en cours de saisie
      return ecranPin();
    }
    if (session.mode === "employe") {
      if (r === "client" && a) return ecranClient(a);
      if (rafraichissement) return;               // la caméra reste ouverte
      return ecranEmploye();
    }
    if (rafraichissement && (r === "scanner" || r === "message" || r === "equipe" || r === "mode")) return;   // ne pas couper la caméra / la saisie
    if (rafraichissement && r === "reglages") return ecranReglages(true);
    if (rafraichissement && r === "fiches") return fiches ? ecranFiches(true) : undefined;
    switch (r) {
      case "clients": return ecranClients();
      case "fiches": return ecranFiches();
      case "scanner": return ecranScanner();
      case "client": return ecranClient(a);
      case "message": return ecranMessage();
      case "anniversaires": return ecranAnniversaires();
      case "parrainage": return ecranParrainage(rafraichissement);
      case "mode": return ecranMode();
      case "reglages": return ecranReglages();
      case "equipe": return ecranEquipe();
      case "tous": return plusieurs() ? ecranTous() : ecranAccueil();
      case "stats": return avecMagasins() ? ecranStats() : ecranAccueil();
      default: return ecranAccueil();
    }
  }
  const aller = h => { if (location.hash === h) route(); else location.hash = h; };
  // liens « retour » qui remplacent l'écran courant (pas de nouvelle étape dans l'historique)
  app.addEventListener("click", e => { const a = e.target.closest("a[data-remplacer]"); if (a) { e.preventDefault(); remplacer(a.getAttribute("href")); } });

  /* ---------------- connexion ---------------- */
  function ecranConnexion() {
    document.body.classList.remove("sombre");
    app.innerHTML = `<div class="ecran" style="background:#fff">
      <div class="bienvenue-haut">
        <svg width="390" height="360" viewBox="0 0 390 360" aria-hidden="true" style="position:absolute;left:50%;top:0;transform:translateX(-50%)"><g fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"><circle cx="40" cy="70" r="70"/><circle cx="40" cy="70" r="120"/><circle cx="360" cy="320" r="60"/><circle cx="360" cy="320" r="110"/></g></svg>
        <div class="logo-kiffy">kiffy</div><div class="slogan">Approchez. Cumulez. Gagnez.</div>
      </div>${S.vague}
      <form class="page" id="cx" style="padding:18px 24px;gap:12px" novalidate>
        <div><div style="font-size:22px;font-weight:800">Connexion du commerce</div><div style="font-size:13.5px;color:#5B665F;margin-top:4px">Une seule fois sur ce téléphone, par le gérant.</div></div>
        <label class="champ grand">E-mail du commerce<input id="cx-m" type="email" autocomplete="username" autocapitalize="off" placeholder="gerant@commerce.ma" required></label>
        <label class="champ grand">Mot de passe<input id="cx-p" type="password" autocomplete="current-password" required></label>
        <p class="err" id="cx-e"></p>
        <button class="btn-noir" style="border-radius:18px;padding:16px;font-size:16px">Se connecter</button>
        <button type="button" class="lien" id="cx-o" style="align-self:center">Mot de passe oublié ?</button>
        ${DANS_NAVIGATEUR() ? `<a class="lien" href="installer.html" style="align-self:center;font-size:13.5px">Installer Kiffy sur ce téléphone</a>` : ""}
        <div class="petit" style="font-size:12px">Kiffy · propulsé par NFC WORK</div>
      </form></div>`;
    $("#cx").onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector("button.btn-noir"); $("#cx-e").textContent = ""; b.disabled = true;
      const m = $("#cx-m").value.trim(), mdp = $("#cx-p").value;
      try {
        lsSet("kiffy-sortie", null); essaiSilencieux = true;
        await auth.signInWithEmailAndPassword(m, mdp);
        if (ID) ID.enregistrer(m, mdp).catch(() => {});   // Keychain (iOS) / Keystore (Android), jamais en clair
      }
      catch (x) { $("#cx-e").textContent = /wrong-password|invalid-credential|user-not-found|invalid-login/i.test(x.code || "") ? "E-mail ou mot de passe incorrect." : /too-many/i.test(x.code || "") ? "Trop d’essais. Réessayez dans quelques minutes." : "Connexion impossible. Vérifiez internet."; b.disabled = false; }
    };
    $("#cx-o").onclick = async () => {
      const m = $("#cx-m").value.trim(); if (!m) { $("#cx-e").textContent = "Écrivez d’abord l’e-mail du commerce."; return; }
      try { await auth.sendPasswordResetEmail(m, { url: SITE + "/kiffy/" }); toast("E-mail envoyé : choisissez un nouveau mot de passe.", true); } catch (x) { $("#cx-e").textContent = "Envoi impossible pour cet e-mail."; }
    };
  }
  function ecranAucun(msg) {
    app.innerHTML = `<div class="ecran"><div class="bienvenue-haut" style="height:240px"><div class="logo-kiffy" style="font-size:64px">kiffy</div></div>${S.vague}
      <div class="page" style="padding:18px 24px"><div class="carte"><h3>Aucun commerce sur ce compte</h3><p class="muted" style="font-size:14px;margin:6px 0 0">${esc(msg || "Ce compte n’est lié à aucun commerce Kiffy. Contactez NFC WORK.")}</p></div>
      ${WHATSAPP ? `<a class="btn-vert" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Bonjour NFC WORK, j’ai besoin d’aide pour Kiffy (" + (user && user.email) + ").")}" target="_blank" rel="noopener">${ic("whatsapp", 20)} Écrire à NFC WORK</a>` : ""}
      <button class="btn-clair" id="dx" style="padding:12px">Se déconnecter</button></div></div>`;
    $("#dx").onclick = () => seDeconnecter();
  }

  /* ---------------- code PIN ---------------- */
  const actifs = () => employes.filter(e => e.actif !== false);
  async function quiEst(code) {   // → "gerant", l'id d'un employé, ou ""
    for (const [k, h] of Object.entries(pins)) {
      if (k !== "gerant" && !actifs().some(e => e.id === k)) continue;
      if (typeof h === "string" && h === await hachePin(P.id, k, code)) return k;
    }
    // 👥 groupe : le code de la Propriétaire (choisi dans une autre ville) ouvre aussi ce commerce
    for (const [id, h] of Object.entries(pinsG)) if (h === await hachePin(id, "gerant", code)) {
      if (!pins.gerant && !vueAdmin) { const mien = await hachePin(P.id, "gerant", code); db.doc("fidSecrets/" + P.id).set({ pins: { gerant: mien } }, { merge: true }).then(() => (pins.gerant = mien)).catch(() => {}); }
      return "gerant";
    }
    return "";
  }
  async function codeLibre(code, sauf) {
    for (const [k, h] of Object.entries(pins)) if (k !== sauf && typeof h === "string" && h === await hachePin(P.id, k, code)) return false;
    return true;
  }
  // Face ID / empreinte (app) : proposé après la première connexion ; ensuite il ouvre directement l'espace (gérant ou admin)
  const FN = () => NATIF && window.KiffyNatif && window.KiffyNatif.faceId ? window.KiffyNatif : null;
  const cleFace = () => estAdmin && !vueAdmin ? "kiffy-face-admin" : "kiffy-face-" + (P && P.id);
  const faceOk = () => !!FN() && (estAdmin && !vueAdmin || P) && lsGet(cleFace()) === "1";
  const faceId = raison => FN() ? FN().faceId(raison).catch(() => false) : Promise.resolve(false);
  async function proposerFaceId(force) {
    if (!FN() || !FN().faceIdDispo || (!force && (faceOk() || lsGet(cleFace() + "-non")))) return;
    if (!(await FN().faceIdDispo().catch(() => false))) { if (force) toast("Face ID n’est pas configuré sur ce téléphone.", true); return; }
    if (await confirmer("Activer Face ID ?", estAdmin && !vueAdmin ? "Ouvrez l’espace NFC WORK avec votre visage (ou votre empreinte). Le code admin reste possible en secours." : "Ouvrez l’espace du gérant avec votre visage (ou votre empreinte). Le code du gérant reste possible en secours.", "Activer Face ID")) {
      if (await faceId("Activer Face ID pour Kiffy")) { lsSet(cleFace(), "1"); lsSet(cleFace() + "-non", null); toast("Face ID activé"); return true; }
    } else lsSet(cleFace() + "-non", "1");
  }
  // clavier réutilisable : verrou (gérant, employé, admin) et confirmations
  function clavier(zone, { titre, aide, note, surCode, annuler, logo, face, auto }) {
    let code = "", bloqueJusqua = 0, essais = 0;
    zone.innerHTML = `<div class="pin">
      <div class="logo-c">${logo || (P ? logoHTML(P) : "K")}</div><div class="nom">${esc(titre)}</div><div class="aide" data-aide>${esc(aide)}</div>
      <div class="points" data-pts>${"<span></span>".repeat(4)}</div>
      <div class="clavier">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}">${n}</button>`).join("")}<button type="button" class="vide" ${face ? "data-face" : "disabled"} aria-label="${face ? "Face ID" : ""}">${face ? S.faceid.replace(/width="18" height="18"/, 'width="30" height="30"') : ""}</button><button type="button" data-n="0">0</button><button type="button" class="vide" data-x aria-label="Effacer">${ic("backspace", 24)}</button></div>
      ${face ? `<button class="faceid" data-face2>${S.faceid} Ouvrir avec Face ID</button>` : ""}
      ${note ? `<div class="note">${esc(note)}</div>` : ""}
      ${annuler ? `<button class="sortir" data-ann>${esc(annuler)}</button>` : ""}</div>`;
    const pts = $("[data-pts]", zone), aideEl = $("[data-aide]", zone);
    const dessine = () => $$("span", pts).forEach((s, i) => s.classList.toggle("on", i < code.length));
    const tape = async n => {
      if (Date.now() < bloqueJusqua) return;
      if (n === "x") code = code.slice(0, -1); else if (code.length < 4) code += n;
      dessine(); if (code.length < 4) return;
      const c = code; code = "";
      const ok = await surCode(c);
      if (ok === false) {
        essais++; pts.classList.remove("secoue"); void pts.offsetWidth; pts.classList.add("secoue"); dessine();
        if (essais >= 5) { bloqueJusqua = Date.now() + 30000; essais = 0; aideEl.textContent = "Trop d’essais : attendez 30 secondes"; setTimeout(() => (aideEl.textContent = aide), 30000); }
        else aideEl.textContent = "Code incorrect";
      } else if (typeof ok === "string") { aideEl.textContent = ok; dessine(); }
    };
    $$("[data-n]", zone).forEach(b => (b.onclick = () => tape(b.dataset.n)));
    $("[data-x]", zone).onclick = () => tape("x");
    let enCours = false;
    const lanceFace = async () => {
      if (enCours) return; enCours = true;
      const ok = await faceId(titre); enCours = false;
      if (ok) surCode(null, true); else aideEl.textContent = "Face ID non reconnu : tapez le code";
    };
    if (face) { $("[data-face]", zone).onclick = lanceFace; $("[data-face2]", zone).onclick = lanceFace; if (auto) setTimeout(lanceFace, 350); }
    const clav = e => { if (/^[0-9]$/.test(e.key)) tape(e.key); else if (e.key === "Backspace") tape("x"); };
    document.addEventListener("keydown", clav);
    if (annuler) $("[data-ann]", zone).onclick = () => { document.removeEventListener("keydown", clav); zone.dispatchEvent(new Event("annule")); };
    return () => document.removeEventListener("keydown", clav);
  }
  function ecranPin() {
    document.body.classList.add("sombre");
    app.innerHTML = `<div class="ecran noir" id="pinz"></div>`;
    const z = $("#pinz");
    if (!pins.gerant && !Object.keys(pinsG).length) {   // premier lancement (ou code effacé par NFC WORK) : le gérant choisit son code
      let premier = "";
      const fin = clavier(z, { titre: P.nom, aide: "Choisissez le code du gérant (4 chiffres)", note: "Ce code ouvre tout l’espace. Les employés auront leur propre code.",
        surCode: async c => {
          if (!premier) { premier = c; return "Retapez le même code"; }
          if (c !== premier) { premier = ""; return "Les 2 codes sont différents. Recommencez"; }
          if (!(await codeLibre(c, "gerant"))) { premier = ""; return "Ce code est déjà pris par un employé"; }
          try { await db.doc("fidSecrets/" + P.id).set({ pins: { gerant: await hachePin(P.id, "gerant", c) } }, { merge: true }); }
          catch (e) { erreur(e); premier = ""; return "Enregistrement impossible"; }
          pins.gerant = await hachePin(P.id, "gerant", c); fin(); ouvrirSession({ mode: "gerant" }); return true;
        } });
      return;
    }
    // Face ID d'abord (sauf si le téléphone était en mode employé) ; sinon le code du gérant ou d'un employé
    const fin = clavier(z, { titre: P.nom, aide: "Tapez votre code", note: "Code du gérant → tout l’espace · Code d’un employé → le scan", annuler: mesProgs.length > 1 ? "Changer de commerce" : "",
      face: faceOk(), auto: faceOk() && lsGet("kiffy-mode-" + P.id) !== "employe",
      surCode: async (c, face) => {
        const k = face ? "gerant" : await quiEst(c);
        if (!k) return false;
        fin(); ouvrirSession(k === "gerant" ? { mode: "gerant" } : { mode: "employe", eid: k }); return true;
      } });
    z.addEventListener("annule", () => choisirCommerce());
  }
  function ouvrirSession(s) {
    session = s; if (s.mode === "gerant") dernierPinGerant = Date.now();
    if (!vueAdmin) { ssSet(cleSession(P.id), s); lsSet("kiffy-mode-" + P.id, s.mode); }
    location.hash = s.mode === "employe" ? "#/emp" : "#/accueil"; route();
    if (s.mode === "gerant" && !vueAdmin) setTimeout(proposerFaceId, 600);
    if (!vueAdmin) enregistrerAppareil(enGroupe() ? s.mode : "");
    if (s.mode === "gerant") setTimeout(majNonLus, 800);
  }
  let jetonPush = "", plateformePush = "";
  // le téléphone dit aussi qui l'utilise (gérant / employé) : les messages de l'équipe ne sonnent que chez la Propriétaire
  async function enregistrerAppareil(role) {
    if (!NATIF || !window.KiffyNatif || !window.KiffyNatif.push) return;
    try {
      if (!role) {   // hors groupe : exactement l'ancien chemin (une seule fois, sans rôle)
        if (jetonPush) return; const r = await window.KiffyNatif.push(); if (r && r.token) { jetonPush = r.token; await appel("kiffyAppareil", { token: r.token, plateforme: r.plateforme }); } return;
      }
      if (!jetonPush) { const r = await window.KiffyNatif.push(); if (!r || !r.token) return; jetonPush = r.token; plateformePush = r.plateforme; }
      await appel("kiffyAppareil", { token: jetonPush, plateforme: plateformePush, role });
    } catch (e) { console.warn("notifications", e); }
  }
  function verrouiller() { if (!vueAdmin) ssSet(cleSession(P.id), null); session = null; dernierResultat = null; location.hash = "#/"; route(); }
  function choisirCommerce() {
    const f = feuille(`<h2>Quel commerce ?</h2><div class="carte liste">${mesProgs.map(p => `<button class="ligne" data-p="${esc(p.id)}"><span class="tuile" style="background:${esc(p.couleur || "#16C172")}">${logoHTML(p)}</span><span class="txt"><b>${esc(p.nom)}</b><span>${esc(nomMetier(p.metier))}</span></span>${S.chev()}</button>`).join("")}</div>
      <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`, { noir: false });
    $$("[data-p]", f).forEach(b => (b.onclick = () => { f.remove(); lsSet("kiffy-pid", b.dataset.p); ouvrirCommerce(b.dataset.p); }));
  }
  // actions sensibles : redemander le code du gérant (valable 2 minutes) — Face ID accepté
  function pinGerant() {
    if (vueAdmin || Date.now() - dernierPinGerant < 120000) return Promise.resolve(true);
    return new Promise(ok => {
      const f = feuille(`<div id="pg"></div>`, { pin: true, noir: true, bloque: true });
      const z = $("#pg", f);
      const fin = clavier(z, { titre: "Code du gérant", aide: "Pour continuer, tapez le code du gérant", annuler: "Annuler", face: faceOk(), auto: faceOk(),
        surCode: async (c, face) => { if (!face && (await quiEst(c)) !== "gerant") return false; dernierPinGerant = Date.now(); fin(); f.remove(); ok(true); return true; } });
      z.addEventListener("annule", () => { fin(); f.remove(); ok(false); });
    });
  }

  // ✉️ données personnelles des clients (Base clients, export CSV) : le code du gérant à CHAQUE fois, sans Face ID
  // (sur les téléphones des magasins, le visage enregistré peut être celui d'un employé) ; le code d'un employé est refusé.
  function codeGerantStrict(aide) {
    if (vueAdmin) return Promise.resolve(true);   // espace NFC WORK : déjà ouvert par son propre verrou
    return new Promise(ok => {
      const f = feuille(`<div id="pgs"></div>`, { pin: true, noir: true, bloque: true });
      const z = $("#pgs", f);
      const fin = clavier(z, { titre: "Code du gérant", aide: aide || "Tapez le code du gérant", note: "Le code d’un employé ne fonctionne pas ici.", annuler: "Annuler", face: false, auto: false,
        surCode: async c => { if ((await quiEst(c)) !== "gerant") return false; fin(); f.remove(); ok(true); return true; } });
      z.addEventListener("annule", () => { fin(); f.remove(); ok(false); });
    });
  }

  /* ---------------- verrou de l'espace NFC WORK (admin) : Face ID, sinon le code admin ---------------- */
  const adminOuvert = () => !!ssGet("kiffy-admin-ok");
  async function ecranVerrouAdmin() {
    document.body.classList.add("sombre");
    app.innerHTML = `<div class="ecran noir" id="pinz"></div>`;
    const z = $("#pinz"), ref = db.doc("kiffyAdmin/securite");
    let doc = null; try { doc = await ref.get(); } catch (e) { erreur(e); }
    const h = doc && doc.exists ? doc.data().pin : "", logo = `<span style="font-family:var(--logo);font-size:22px">nw</span>`;
    const ouvrir = () => { ssSet("kiffy-admin-ok", 1); document.body.classList.remove("sombre"); route(); setTimeout(proposerFaceId, 600); };
    if (!h) {   // premier lancement : choisir le code admin (secours de Face ID)
      let premier = "";
      const fin = clavier(z, { titre: "Espace NFC WORK", aide: "Choisissez votre code admin (4 chiffres)", note: "Il remplace Face ID quand le visage n’est pas reconnu. Enregistré chiffré.", logo,
        surCode: async c => {
          if (!premier) { premier = c; return "Retapez le même code"; }
          if (c !== premier) { premier = ""; return "Les 2 codes sont différents. Recommencez"; }
          try { await ref.set({ pin: await hachePin("admin", user.uid, c), maj: FV.serverTimestamp() }); } catch (e) { erreur(e); premier = ""; return "Enregistrement impossible"; }
          fin(); ouvrir(); return true;
        } });
      return;
    }
    const fin = clavier(z, { titre: "Espace NFC WORK", aide: "Face ID ou code admin", logo, face: faceOk(), auto: faceOk(),
      surCode: async (c, face) => { if (!face && (await hachePin("admin", user.uid, c)) !== h) return false; fin(); ouvrir(); return true; } });
  }
  // retour dans l'app après 5 minutes : on reverrouille (gérant → Face ID / code ; admin → Face ID / code admin ; le mode employé reste ouvert)
  let cacheLe = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { cacheLe = Date.now(); return; }
    if (!NATIF || !user || !cacheLe || Date.now() - cacheLe < 5 * 60000 || $(".voile-f.pin-f")) return;
    cacheLe = 0;
    if (estAdmin && !vueAdmin) { ssSet("kiffy-admin-ok", null); $$(".voile-f").forEach(v => v.remove()); return route(); }
    if (P && session && session.mode === "gerant" && !vueAdmin) { $$(".voile-f").forEach(v => v.remove()); verrouiller(); }
  });

  /* ---------------- barre du bas (gérant) ---------------- */
  const nav = actif => `<nav class="nav-bas">
    <a href="#/accueil" class="${actif === "accueil" ? "on" : ""}">${S.maison(actif === "accueil" ? "#0A0A0A" : "#8A938E")}Accueil</a>
    <a href="#/clients" class="${actif === "clients" ? "on" : ""}">${S.gens(actif === "clients" ? "#0A0A0A" : "#8A938E")}Clients</a>
    <a href="#/scanner" class="centre" aria-label="Scanner"><span>${S.scan(28)}</span></a>
    <a href="#/message" class="${actif === "message" ? "on" : ""}">${S.bulle(22, actif === "message" ? "#0A0A0A" : "#8A938E")}Messages${msgNonLus ? `<i class="nb">${msgNonLus > 9 ? "9+" : msgNonLus}</i>` : ""}</a>
    <a href="#/reglages" class="${actif === "reglages" ? "on" : ""}">${S.reglage(actif === "reglages" ? "#0A0A0A" : "#8A938E")}Réglages</a></nav>`;
  // deux commerces au même nom (doublon) : on montre l'identifiant pour ne jamais régler le mauvais
  const memeNom = p => (progsAdmin || []).some(x => x.id !== p.id && String(x.nom || "").trim().toLowerCase() === String(p.nom || "").trim().toLowerCase());
  const bandeauAdmin = () => vueAdmin ? `<div class="bandeau-admin"><span>Vue du gérant · ${esc(P.nom)}${memeNom(P) ? ` (${esc(P.id)})` : ""}</span><button class="lien" id="quitte-vue" style="color:#16C172">Quitter</button></div>` : "";
  function brancherAdmin() { const q = $("#quitte-vue"); if (q) q.onclick = () => { const pid = vueAdmin; desabonner(); vueAdmin = ""; P = null; session = null; document.body.classList.remove("sombre"); aller("#/admin/c/" + encodeURIComponent(pid)); }; }

  /* ---------------- calculs ---------------- */
  const pret = c => (c.points || 0) >= objectif(P);
  const absent = c => (c.total || 0) > 0 && Date.now() - ms(c.lastAt) > 30 * 864e5;
  const visitesMois = () => cartes.reduce((s, c) => s + ((c.vm && c.vm[moisCle()]) || 0), 0);
  const cadeaux = () => cartes.reduce((s, c) => s + (c.recompenses || 0), 0);
  const annivDans = c => { if (!c.anniv) return -1; for (let i = 0; i < 7; i++) if (c.anniv === jourMMJJ(i)) return i; return -1; };
  const annivJour = () => cartes.filter(c => annivDans(c) === 0);
  const progression = c => modePoints(P) ? `${c.points || 0} pts` : P.type === "montant" || objectif(P) > 15 ? `${c.points || 0}/${objectif(P)}` : `${Math.min(c.points || 0, objectif(P))}/${objectif(P)}`;
  const empNom = id => (employes.find(e => e.id === id) || {}).nom || "";

  /* ================= ACCUEIL (gérant) ================= */
  function ecranAccueil() {
    const an = annivJour(), recents = [...cartes].filter(c => ms(c.lastAt) > 0).sort((a, b) => ms(b.lastAt) - ms(a.lastAt)).slice(0, 5);
    const nouveaux = cartes.filter(c => Date.now() - ms(c.createdAt) < 7 * 864e5).length;
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">${selecteur(P.id)}
      <header class="entete">${S.cercles(390, 190, 360)}
        <div class="r"><div style="display:flex;align-items:center;gap:12px"><div class="logo-c m">${logoHTML(P)}</div>
          <div><div style="font-size:13px;font-weight:600;color:#0A3D24">Bonjour</div><div style="font-size:19px;font-weight:800">${esc(P.nom)}</div></div></div>
          <button class="rond" id="cloche" aria-label="Nouveaux clients">${S.cloche}${nouveaux ? "<i></i>" : ""}</button></div></header>
      <div class="stats"><div><div class="n">${cartes.length}</div><div class="l">Clients</div></div><div><div class="n">${visitesMois()}</div><div class="l">Visites ce mois</div></div><div><div class="n">${cadeaux()}</div><div class="l">Cadeaux</div></div></div>
      <div class="page" style="padding-top:18px">
        ${P.actif === false ? `<div class="pause">Commerce en pause : les visites sont bloquées. Contactez NFC WORK.</div>` : ""}
        <a href="#/scanner" class="grosse-action"><span class="c">${S.scan(26)}</span><span style="flex:1"><b>Ajouter une visite</b><small>Scannez le QR de la carte du client</small></span></a>
        ${an.length ? `<a href="#/anniversaires" class="bandeau-anniv">${ic("cake", 26, "color:#16C172")}<span style="flex:1"><b>${an.length} anniversaire${an.length > 1 ? "s" : ""} aujourd’hui</b><span class="s">${esc(an.slice(0, 3).map(c => prenom(c.nom)).join(" et "))}${P.annivAuto !== false ? " · message envoyé automatiquement" : ""}</span></span>${S.chev("#0A0A0A")}</a>` : ""}
        <div class="raccourcis"><a href="#/message">${S.bulle(24, "#16C172")}Message à tous</a><button id="relance">${S.cloche.replace('stroke="#0A0A0A"', 'stroke="#16C172"').replace(/width="20" height="20"/, 'width="24" height="24"')}Relancer les absents</button><button id="mode-emp">${ic("lock", 24)}Mode employé</button></div>
        ${avecMagasins() ? `<a href="#/stats" class="carte lien-stats">${ic("chart-bar", 22, "color:#16C172")}<span style="flex:1"><b>Statistiques</b><span class="s">Par magasin et par employé · ${esc(nomMois(moisCle()))}</span></span>${S.chev()}</a>` : ""}
        <div class="carte"><div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><h3>Dernières visites</h3><a href="#/clients" class="lien" style="font-weight:600">Tout voir</a></div>
          ${recents.length ? recents.map((c, i) => { const h = (c.hist || [])[0]; return `<a href="#/client/${esc(c.id)}" class="ligne" style="padding:10px 0${i === recents.length - 1 ? " 0" : ""}"><span class="av p">${esc(initiale(c.nom))}</span><span class="txt"><b style="font-size:14px">${esc(prenom(c.nom))}</b><span style="font-size:12px">${ilya(ms(c.lastAt))}${h && h.e ? " · par " + esc(h.e) : ""}</span></span>${pret(c) ? `<span class="tag vert">${S.cadeau(14, "#0A0A0A")} Cadeau</span>` : `<span style="font-size:13px;font-weight:800">${progression(c)}</span>`}</a>`; }).join("") : `<div class="vide">Pas encore de visite. Touchez « Ajouter une visite ».</div>`}
        </div></div>${nav("accueil")}</div>`;
    brancherAdmin(); brancherSelecteur();
    $("#mode-emp").onclick = () => { if (!actifs().some(e => pins[e.id])) { toast("Ajoutez d’abord un employé avec son code (Réglages → Employés).", true); return; } verrouiller(); };
    $("#relance").onclick = () => relancer();
    $("#cloche").onclick = () => {
      const L = cartes.filter(c => Date.now() - ms(c.createdAt) < 7 * 864e5).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
      const f = feuille(`<h2>Nouveaux clients (7 jours)</h2><div class="carte liste">${L.length ? L.map(c => `<a class="ligne" href="#/client/${esc(c.id)}"><span class="av">${esc(initiale(c.nom))}</span><span class="txt"><b>${esc(c.nom)}</b><span>Inscrit ${ilya(ms(c.createdAt))}</span></span></a>`).join("") : `<div class="vide">Aucun nouveau client cette semaine.</div>`}</div><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      $$("a", f).forEach(a => a.addEventListener("click", () => f.remove()));
    };
  }

  /* ================= 👥 GROUPE : sélecteur de ville, vue « Tous », statistiques ================= */
  const selecteur = actif => plusieurs() && session && session.mode === "gerant" ? `<div class="grp-sel" role="tablist" aria-label="Commerce">${progsG.map(p => `<button role="tab" data-gp="${esc(p.id)}" aria-selected="${p.id === actif}">${esc(nomCourt(p))}</button>`).join("")}<button role="tab" data-gp="tous" aria-selected="${actif === "tous"}">Tous</button></div>` : "";
  function brancherSelecteur() { $$("[data-gp]").forEach(b => (b.onclick = () => b.dataset.gp === "tous" ? aller("#/tous") : changerCommerce(b.dataset.gp))); }
  const moisAvant = () => moisPlus(moisCle(), -1);
  // compteurs kiffyStats d'un commerce pour un mois : { v: {mag: n}, c: {…}, ve: {eid: n}, ce: {…} }
  const statsMois = (pid, k) => { const s = statsG[pid] || {}, g = x => (s[x] && s[x][k]) || {}; return { v: g("v"), c: g("c"), ve: g("ve"), ce: g("ce") }; };
  const somme = o => Object.values(o || {}).reduce((a, n) => a + (+n || 0), 0);
  // tableau « magasin / employé » : nom, visites, cadeaux (mois en cours et mois dernier)
  function tableauStats(lignes, titre, vide) {
    const L = lignes.filter(l => l.v || l.c || l.v0 || l.toujours).sort((a, b) => b.v - a.v || b.v0 - a.v0 || String(a.nom).localeCompare(String(b.nom)));
    return `<div class="carte"><h3 style="margin-bottom:8px">${esc(titre)}</h3>${L.length ? `<div class="tab-stats"><div class="th"><span></span><span>Visites</span><span>Cadeaux</span><span>${esc(nomMois(moisAvant()).slice(0, 4))}.</span></div>
      ${L.map(l => `<div class="tr"><span><b>${esc(l.nom)}</b>${l.sous ? `<small>${esc(l.sous)}</small>` : ""}</span><span>${l.v}</span><span>${l.c}</span><span class="muted">${l.v0}</span></div>`).join("")}</div>` : `<div class="vide" style="padding:8px 0">${esc(vide)}</div>`}</div>`;
  }
  function lignesMagasins(progs) {
    const k = moisCle(), k0 = moisAvant(), out = [];
    for (const p of progs) {
      const a = statsMois(p.id, k), b = statsMois(p.id, k0), ville = progs.length > 1 ? nomCourt(p) : "";
      for (const m of magasins(p)) out.push({ nom: m.nom, sous: [ville, m.actif === false ? "désactivé" : ""].filter(Boolean).join(" · "), v: a.v[m.id] || 0, c: a.c[m.id] || 0, v0: b.v[m.id] || 0, toujours: m.actif !== false });
      if (a.v._ || a.c._ || b.v._) out.push({ nom: "Gérant (sans magasin)", sous: ville, v: a.v._ || 0, c: a.c._ || 0, v0: b.v._ || 0 });
    }
    return out;
  }
  function lignesEmployes(progs, emps) {
    const k = moisCle(), k0 = moisAvant(), out = [];
    for (const p of progs) {
      const a = statsMois(p.id, k), b = statsMois(p.id, k0), ville = progs.length > 1 ? nomCourt(p) : "";
      for (const e of emps.filter(x => x.pid === p.id)) out.push({ nom: e.nom, sous: [ville, nomMag(e.magasin, p), e.actif === false ? "désactivé" : ""].filter(Boolean).join(" · "), v: a.ve[e.id] || 0, c: a.ce[e.id] || 0, v0: b.ve[e.id] || 0, toujours: e.actif !== false });
      if (a.ve._ || a.ce._ || b.ve._) out.push({ nom: "Gérant", sous: ville, v: a.ve._ || 0, c: a.ce._ || 0, v0: b.ve._ || 0 });
    }
    return out;
  }
  function ecranTous() {
    const k = moisCle(), parP = progsG.map(p => { const C = cartesG.filter(c => c.pid === p.id); return { p, clients: C.length, visites: C.reduce((s, c) => s + ((c.vm && c.vm[k]) || 0), 0), cadeaux: C.reduce((s, c) => s + (c.recompenses || 0), 0), nouveaux: C.filter(c => Date.now() - ms(c.createdAt) < 7 * 864e5).length }; });
    const T = parP.reduce((t, x) => ({ clients: t.clients + x.clients, visites: t.visites + x.visites, cadeaux: t.cadeaux + x.cadeaux, nouveaux: t.nouveaux + x.nouveaux }), { clients: 0, visites: 0, cadeaux: 0, nouveaux: 0 });
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">${selecteur("tous")}
      <header class="entete">${S.cercles(390, 190, 360)}
        <div class="r"><div style="display:flex;align-items:center;gap:12px"><div class="logo-c m">${logoHTML(P)}</div>
          <div><div style="font-size:13px;font-weight:600;color:#0A3D24">Tous les commerces</div><div style="font-size:19px;font-weight:800">${esc(P.groupe.nom || P.nom)}</div></div></div></div></header>
      <div class="stats"><div><div class="n">${T.clients}</div><div class="l">Clients</div></div><div><div class="n">${T.visites}</div><div class="l">Visites ce mois</div></div><div><div class="n">${T.cadeaux}</div><div class="l">Cadeaux</div></div></div>
      <div class="page" style="padding-top:18px">
        <div class="carte liste">${parP.map(x => `<button class="ligne" data-gp="${esc(x.p.id)}"><span class="tuile" style="background:${esc(x.p.couleur || "#16C172")}">${logoHTML(x.p)}</span><span class="txt"><b>${esc(nomCourt(x.p))}</b><span>${x.clients} clients · ${x.visites} visites ce mois · ${x.cadeaux} cadeaux${x.nouveaux ? ` · +${x.nouveaux} cette semaine` : ""}</span></span>${S.chev()}</button>`).join("")}</div>
        ${tableauStats(lignesMagasins(progsG), "Par magasin · " + nomMois(k), "Pas encore de magasin.")}
        ${tableauStats(lignesEmployes(progsG, employesG), "Par employé · " + nomMois(k), "Pas encore d’employé.")}
        <div class="petit">Chaque commerce garde sa carte : les visites de Rabat et de Kénitra ne se mélangent pas.</div>
      </div>${nav("accueil")}</div>`;
    brancherAdmin(); brancherSelecteur();
  }
  function ecranStats() {
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/accueil" aria-label="Retour">${S.retour()}</a><span class="t">Statistiques · ${esc(nomCourt(P))}</span></div>
      <div class="page">
        ${tableauStats(lignesMagasins([P]), "Par magasin · " + nomMois(moisCle()), "Pas encore de magasin (Réglages → Magasins).")}
        ${tableauStats(lignesEmployes([P], employesG.length ? employesG : employes), "Par employé · " + nomMois(moisCle()), "Pas encore d’employé.")}
        <div class="petit">Visites et cadeaux comptés depuis l’activation des magasins. La dernière colonne : visites du mois dernier.</div>
      </div>${nav("accueil")}</div>`;
    brancherAdmin();
  }

  async function relancer() {
    const L = cartes.filter(absent);
    if (!L.length) { toast("Aucun client absent depuis 30 jours."); return; }
    if (!(await pinGerant())) return;
    const f = feuille(`<h2>Relancer les absents (${L.length})</h2><p class="muted" style="margin:0;font-size:13.5px">${esc(L.slice(0, 8).map(c => prenom(c.nom)).join(", "))}${L.length > 8 ? "…" : ""} · pas venus depuis 30 jours</p>
      <label class="champ">Titre<input id="rl-t" maxlength="60" value="On ne vous a pas vu depuis un moment"></label>
      <label class="champ">Message<textarea id="rl-x" rows="3" maxlength="300">${esc(`${P.nom} vous attend ! Votre carte de fidélité est toujours là : passez cette semaine.`)}</textarea></label>
      <p class="err" id="rl-e"></p><button class="btn-noir moyen" id="rl-go">Envoyer dans leur Wallet</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
    $("#rl-go", f).onclick = async () => {
      const b = $("#rl-go", f); b.disabled = true; b.textContent = "Envoi…";
      try { const r = await envoyerA(L.map(c => c.id), $("#rl-t", f).value.trim(), $("#rl-x", f).value.trim()); f.remove(); toast(`Envoyé : ${r.google} Google Wallet · ${r.iphones} iPhone`, true); }
      catch (e) { $("#rl-e", f).textContent = "Envoi impossible. Réessayez."; b.disabled = false; b.textContent = "Envoyer dans leur Wallet"; }
    };
  }
  async function envoyerA(ids, titre, texte) {
    const tok = await user.getIdToken(), h = { "Content-Type": "application/json", Authorization: "Bearer " + tok }, corps = JSON.stringify({ pid: P.id, cartes: ids, titre, texte });
    const a = APPLE_WS ? fetch(APPLE_WS + "/notifier", { method: "POST", headers: h, body: corps }).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null);
    const g = WALLET ? fetch(WALLET + "/google/notify", { method: "POST", headers: h, body: corps }).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null);
    const [ja, jg] = await Promise.all([a, g]);
    if (!ja && !jg) throw new Error("envoi");
    return { iphones: (ja && ja.iphones) || 0, google: (jg && jg.envoyes) || 0 };
  }

  /* ================= SCANNER ================= */
  // caméra : BarcodeDetector si le téléphone l'a, sinon jsQR (assets/js/jsQR.js)
  let jsqrPret = null;
  const chargerJsQR = () => jsqrPret || (jsqrPret = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = "../assets/js/jsQR.js"; s.onload = ok; s.onerror = ko; document.head.appendChild(s); }));
  function lireCode(txt) {
    const t = String(txt || "").trim();
    try { const u = new URL(t); const c = u.searchParams.get("c"); if (c && /\/f\/?$/.test(u.pathname) && /^[\w-]{6,60}$/.test(c)) return c; } catch (e) {}
    return /^[A-Za-z0-9_-]{10,60}$/.test(t) ? t : "";
  }
  // plaque Kiffy : « https://nfcwork.ma/w/?c=KF-A7K2 » ou « KF-A7K2 »
  function lirePlaque(txt) {
    let t = String(txt || "").trim();
    try { const u = new URL(t); const c = u.searchParams.get("c"); if (c && /\/w\/?$/.test(u.pathname)) t = c; } catch (e) {}
    t = t.toUpperCase(); return /^KF-[A-Z0-9]{4,8}$/.test(t) ? t : "";
  }
  // le scanner ne s'ouvre pas : un message clair (jamais l'anglais du plugin) + « Réessayer » + « Chercher par nom ou téléphone »
  function problemeScan(code, reessayer) {
    const camera = code === "camera", cherche = $("#cherche");
    const f = feuille(`<h2>${camera ? "Autorisez la caméra" : "Le scanner ne s’est pas ouvert"}</h2>
      <p class="muted" style="margin:0;font-size:14px">${camera ? "Kiffy a besoin de la caméra pour lire le QR de la carte. Ouvrez Réglages → Kiffy → Caméra, puis activez-la." : "Réessayez. Si le problème continue, retrouvez le client par son nom ou son téléphone."}</p>
      <button class="btn-noir moyen" id="ps-re">Réessayer</button>${cherche ? `<button class="btn-clair" id="ps-ch" style="padding:12px">${esc(cherche.textContent.trim())}</button>` : ""}<button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $("#ps-re", f).onclick = () => { f.remove(); reessayer(); };
    if ($("#ps-ch", f)) $("#ps-ch", f).onclick = () => { f.remove(); cherche.click(); };
  }
  // démarre la caméra et garde TOUT DE SUITE de quoi l'arrêter (même pendant la demande d'autorisation) :
  // quitter l'écran avant que la caméra soit prête ne la laisse jamais allumée en arrière-plan
  function lancerScan(cadre, surCode, opts) {
    const ctl = { arret: false, stop: null };
    scanActif = () => { ctl.arret = true; if (ctl.stop) ctl.stop(); };
    scanWeb = !(window.KiffyNatif && window.KiffyNatif.scanner);
    demarrerCamera(cadre, surCode, lireCode, ctl, opts).then(stop => { ctl.stop = stop; if (ctl.arret) stop(); });
  }
  // fermer le scan : retour à l'écran d'où il a été ouvert (jamais vers la carte d'un client)
  const fermerScan = () => remplacer(origineScan || "#/accueil");
  // gestes : glisser depuis le bord gauche vers la droite, ou vers le bas → fermer (app installée et app iOS, où le navigateur ne le fait pas)
  function gestesFermeture(el, fermer) {
    let x0 = 0, y0 = 0, t0 = 0;
    el.addEventListener("touchstart", e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
    el.addEventListener("touchend", e => {
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Date.now() - t0 > 900 || $(".voile-f")) return;
      if ((x0 < 40 && dx > 80 && Math.abs(dy) < 70) || (dy > 120 && Math.abs(dx) < 70)) fermer();
    }, { passive: true });
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && /^scanner/.test(routeActuelle) && !$(".voile-f")) fermerScan(); });
  // appli en arrière-plan : on coupe la caméra du navigateur, et on la rouvre au retour (iOS fige sinon l'image)
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (scanActif && scanWeb) { scanActif(); scanActif = null; scanEnPause = true; } }
    else if (scanEnPause) { scanEnPause = false; if (/^(scanner|emp)/.test(routeActuelle)) route(); }
  });
  async function demarrerCamera(cadre, surCode, lecteur = lireCode, ctl, opts) {
    const msg = $(".msg-cam", cadre), coupe = () => !!(ctl && ctl.arret);
    if (window.KiffyNatif && window.KiffyNatif.scanner) {   // app : scanner natif (plein écran), ouvert tout de suite
      msg.textContent = "Ouverture de la caméra…"; let actif = true, ouvert = false;
      const lance = () => {
        if (ouvert || !actif) return; ouvert = true;
        window.KiffyNatif.scanner().then(t => { ouvert = false; if (!actif || coupe()) return; if (!t) { msg.textContent = "Touchez ici pour scanner à nouveau"; return; } const c = lecteur(t); if (c) surCode(c); else { msg.textContent = "Touchez ici pour scanner à nouveau"; toast("Ce QR n’est pas une carte Kiffy."); } })
          .catch(e => { ouvert = false; msg.textContent = "Touchez ici pour scanner"; if (!actif || coupe()) return;
            if ((e && e.code) === "annule") { if (opts && opts.surAnnule) opts.surAnnule(); return; }   // la croix du scanner natif ferme le scan
            problemeScan(e && e.code, lance); });
      };
      cadre.onclick = lance; setTimeout(lance, 250); return () => { actif = false; };
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = "Caméra non disponible sur ce navigateur."; return () => {}; }
    let flux, arret = false, t = 0;
    try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }); }
    catch (e) { msg.textContent = "Autorisez la caméra pour scanner (réglages du navigateur)."; return () => {}; }
    if (coupe()) { flux.getTracks().forEach(x => x.stop()); return () => {}; }   // écran déjà quitté pendant l'autorisation
    const v = document.createElement("video"); v.setAttribute("playsinline", ""); v.muted = true; v.srcObject = flux; cadre.prepend(v);
    await v.play().catch(() => {}); msg.textContent = "";
    if (coupe()) { flux.getTracks().forEach(x => x.stop()); v.remove(); return () => {}; }
    let det = null;
    try { if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) det = new BarcodeDetector({ formats: ["qr_code"] }); } catch (e) {}
    if (!det) await chargerJsQR().catch(() => {});
    const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
    const tour = async () => {
      if (arret || coupe()) return;
      try {
        if (v.readyState >= 2) {
          let txt = "";
          if (det) { const r = await det.detect(v); txt = r[0] && r[0].rawValue; }
          else if (window.jsQR) { const w = 360, h = Math.round(w * v.videoHeight / v.videoWidth) || 360; cv.width = w; cv.height = h; g.drawImage(v, 0, 0, w, h); const r = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" }); txt = r && r.data; }
          if (txt) { const c = lecteur(txt); if (c) { if (navigator.vibrate) navigator.vibrate(60); arreter(); return surCode(c); } }
        }
      } catch (e) {}
      t = setTimeout(tour, 180);
    };
    const arreter = () => { arret = true; clearTimeout(t); flux.getTracks().forEach(x => x.stop()); v.srcObject = null; v.remove(); };
    tour(); return arreter;
  }
  // NFC : app native, ou Chrome Android (Web NFC) ; une carte / un autocollant NFC qui contient le lien de la carte
  async function lireNFC(surCode, lecteur = lireCode) {
    if (window.KiffyNatif && window.KiffyNatif.nfc) { const t = await window.KiffyNatif.nfc().catch(() => ""); const c = lecteur(t); return c ? surCode(c) : t && toast("Puce NFC non reconnue."); }
    if (!("NDEFReader" in window)) { toast("NFC : disponible sur Android (Chrome) et dans l’app Kiffy. Scannez le QR.", true); return; }
    try {
      const r = new NDEFReader(); await r.scan(); toast("Approchez la carte du téléphone…");
      r.onreading = e => { for (const rec of e.message.records) { const txt = new TextDecoder().decode(rec.data); const c = lecteur(txt); if (c) return surCode(c); } toast("Puce NFC non reconnue."); };
    } catch (e) { toast("NFC refusé ou désactivé.", true); }
  }
  function chercher(surChoix, sansTel) {
    const f = feuille(`<h2>Chercher un client</h2><label class="recherche" style="border:1px solid #D5DED9">${S.loupe}<input id="ch" placeholder="${sansTel ? "Prénom" : "Prénom ou téléphone"}" autocomplete="off"></label><div class="carte liste" id="chl" style="max-height:50vh;overflow:auto"></div><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    const dessine = () => {
      const q = $("#ch", f).value.trim().toLowerCase(), qd = q.replace(/\D/g, "");
      const L = q ? cartes.filter(c => String(c.nom || "").toLowerCase().includes(q) || (!sansTel && qd.length >= 3 && String(c.tel || "").replace(/\D/g, "").includes(qd))).slice(0, 30) : [];
      $("#chl", f).innerHTML = L.length ? L.map(c => `<button class="ligne" data-c="${esc(c.id)}"><span class="av">${esc(initiale(c.nom))}</span><span class="txt"><b>${esc(sansTel ? prenom(c.nom) : c.nom)}</b><span>${progression(c)}${sansTel ? "" : " · " + esc(masque(c.tel))}</span></span></button>`).join("") : `<div class="vide">${q ? "Aucun client trouvé." : "Tapez quelques lettres."}</div>`;
      $$("[data-c]", f).forEach(b => (b.onclick = () => { f.remove(); surChoix(b.dataset.c); }));
    };
    $("#ch", f).oninput = dessine; dessine(); setTimeout(() => $("#ch", f).focus(), 50);
  }
  function ecranScanner() {
    // on reviendra là d'où le scan a été ouvert (accueil, clients…), jamais vers une carte ni vers le scan lui-même
    if (!/^(scanner|client)(\/|$)/.test(routePrecedente)) origineScan = "#/" + (routePrecedente || "accueil");
    document.body.classList.add("sombre");
    app.innerHTML = `${bandeauAdmin()}<div class="ecran noir" id="ecran-scan">
      <div class="barre" style="justify-content:space-between"><button class="retour" id="fermer-scan" aria-label="Fermer le scan">${S.fermer}</button><span class="t">Ajouter une visite</span><span style="width:42px"></span></div>
      <div class="scan-zone"><div class="cadre" id="cadre">${S.coins}<div class="ligne-scan"></div><div class="msg-cam">Ouverture de la caméra…</div></div>
        <div class="scan-txt"><b>Scannez le QR de la carte</b><span>Le client ouvre sa carte Kiffy dans Apple Wallet ou Google Wallet</span></div>
        <div class="ou">OU</div>
        <button class="btn-ligne" id="cherche">Chercher par nom ou téléphone</button></div></div>`;
    brancherAdmin();
    const ouvrir = cid => { clientDepuisScan = cid; remplacer("#/client/" + encodeURIComponent(cid)); };
    lancerScan($("#cadre"), ouvrir, { surAnnule: fermerScan });
    $("#fermer-scan").onclick = fermerScan;
    gestesFermeture($("#ecran-scan"), fermerScan);
    $("#cherche").onclick = () => chercher(ouvrir);
  }

  /* ================= MODE EMPLOYÉ ================= */
  function ecranEmploye() {
    document.body.classList.add("sombre");
    const e = employes.find(x => x.id === session.eid) || { nom: "Employé" };
    const r = dernierResultat;
    app.innerHTML = `<div class="ecran noir">
      <div class="emp-haut"><span class="qui"><span class="av">${esc(initiale(e.nom))}</span><span><b>${esc(e.nom)}</b><small>Mode employé · ${esc(avecMagasins() ? [nomCourt(P), sansAcc(nomMag(e.magasin)) === sansAcc(nomCourt(P)) ? "" : nomMag(e.magasin)].filter(Boolean).join(" · ") : P.nom)}</small></span></span><button class="pilule" id="changer">${ic("lock", 16)} Changer</button></div>
      <div class="scan-zone"><div class="cadre" id="cadre">${S.coins}<div class="ligne-scan"></div><div class="msg-cam">Ouverture de la caméra…</div></div>
        <div class="scan-txt"><b>Scannez le QR de la carte</b><span>Le client ouvre sa carte Kiffy dans Apple Wallet ou Google Wallet</span></div>
        <div class="ou">OU</div>
        <button class="btn-ligne" id="cherche">Chercher par prénom</button>
        ${avecMagasins() ? `<button class="btn-ligne emp-msg" id="emp-msg">${S.bulle(20, "#FFFFFF")} Envoyer un message à la Propriétaire</button>` : ""}
        ${r ? `<div class="resultat${r.ok ? "" : " ko"}">${r.ok ? ic("circle-check", 24, "color:#16C172") : ic("alert-triangle", 24, "color:#FF8A8A")}<span style="flex:1"><b>${esc(r.titre)}</b><span class="s">${esc(r.sous)}</span></span>${r.ok && r.op && Date.now() - r.t < ANNULATION_MIN * 60000 ? `<button class="pilule" id="emp-annuler" style="margin-left:8px">Annuler</button>` : ""}</div>` : ""}
      </div></div>`;
    $("#changer").onclick = verrouiller;
    if ($("#emp-annuler")) $("#emp-annuler").onclick = async () => {
      if (!(await confirmer("Annuler cette opération ?", `${r.titre}. La carte revient comme avant.`, "Oui, annuler", true))) return;
      try { await appel("kiffyVisite", { cid: r.cid, eid: session.eid, action: "annuler", op: r.op }); walletSync(r.cid); dernierResultat = { ok: true, titre: "Opération annulée", sous: r.titre }; route(); } catch (e) { erreur(e); }
    };
    const ouvrir = cid => remplacer("#/client/" + encodeURIComponent(cid));
    lancerScan($("#cadre"), ouvrir);
    $("#cherche").onclick = () => chercher(ouvrir, true);
    if ($("#emp-msg")) $("#emp-msg").onclick = () => messageEmploye(e);
  }
  // 👥 un employé écrit à la Propriétaire : le message arrive dans son onglet Messages, avec une notification
  function messageEmploye(e) {
    const f = feuille(`<h2>Message à la Propriétaire</h2><p class="muted" style="margin:0;font-size:13.5px">De <b>${esc(e.nom)}</b> · ${esc([nomCourt(P), sansAcc(nomMag(e.magasin)) === sansAcc(nomCourt(P)) ? "" : nomMag(e.magasin)].filter(Boolean).join(" · "))}</p>
      <label class="champ">Message<textarea id="em-x" rows="4" maxlength="500" placeholder="Ex. Il manque des coffrets 250 g au magasin."></textarea></label>
      <p class="err" id="em-e"></p><button class="btn-noir moyen" id="em-go">${S.envoyer} Envoyer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
    setTimeout(() => $("#em-x", f).focus(), 60);
    $("#em-go", f).onclick = async () => {
      const t = $("#em-x", f).value.trim(), b = $("#em-go", f); if (!t) { $("#em-e", f).textContent = "Écrivez le message."; return; }
      b.disabled = true;
      try { await appel("kiffyEquipeMessage", { pid: P.id, eid: e.id, texte: t }); f.remove(); toast("Message envoyé à la Propriétaire", true); }
      catch (x) { $("#em-e", f).textContent = (x && x.message) || "Envoi impossible. Réessayez."; b.disabled = false; }
    };
  }

  /* ================= CARTE DU CLIENT ================= */
  // une ligne d'historique : montant, points, cadeau, qui (commerçant ou employé)
  const ligneHist = h => {
    const t = h.a === "visite" ? (h.m ? `+${h.n} points · ${h.m} DH` : `+${h.n} ${h.n > 1 ? "points" : "visite"}`) : h.a === "cadeau" ? (h.cadeau ? `Cadeau : ${esc(h.cadeau)} (${h.n} pts)` : "Cadeau offert")
      : h.a === "ajust" ? `${h.n > 0 ? "+" : ""}${h.n} point${Math.abs(h.n) > 1 ? "s" : ""} (${esc(h.motif || "correction")})` : h.a === "parrain" ? `+${h.n} parrainage` : h.a === "bienvenue" ? `+${h.n} bienvenue (parrainé)`
      : h.a === "anniv" ? `+${h.n} anniversaire` : "-1 point";
    return t + (h.e ? " · " + esc(h.e) : h.qui && h.a !== "anniv" ? " · " + esc(h.qui) : "") + (h.annule ? " · annulé" : "");
  };
  async function ecranClient(cid) {
    cid = decodeURIComponent(cid || "");
    let c = cartes.find(x => x.id === cid);
    if (!c) { try { const d = await db.doc("fidCartes/" + cid).get(); c = d.exists ? { id: d.id, ...d.data() } : null; } catch (e) { c = null; } }
    const emp = session.mode === "employe", depuisScan = !emp && clientDepuisScan === cid;
    const retour = emp ? "#/emp" : depuisScan ? "#/scanner" : routePrecedente && !/^(client|scanner)(\/|$)/.test(routePrecedente) ? "#/" + routePrecedente : "#/clients";
    if (!c || c.pid !== P.id) {
      if (emp) { dernierResultat = { ok: false, titre: "Carte inconnue", sous: "Cette carte n’est pas de ce commerce" }; return remplacer("#/emp"); }
      app.innerHTML = `${bandeauAdmin()}<div class="ecran"><div class="barre"><a class="retour" href="${retour}" data-remplacer aria-label="Retour">${S.retour()}</a><span class="t">Carte introuvable</span></div><div class="page"><div class="carte"><p class="muted" style="margin:0">Cette carte n’existe pas ou n’est pas de ce commerce.</p></div></div></div>`;
      return brancherAdmin();
    }
    const obj = objectif(P), pts = c.points || 0, u = unite(P), tamp = P.type !== "montant" && obj <= 15, PT = modePoints(P), EP = PT ? etatPoints(P, pts) : null;
    const opRecente = PT && derniereOp && derniereOp.cid === c.id && Date.now() - derniereOp.t < ANNULATION_MIN * 60000 ? derniereOp : null;
    const depuis = ms(c.createdAt) ? new Date(ms(c.createdAt)).toLocaleDateString("fr-FR", { month: "short" }) : "";
    let choisi = emp ? session.eid : "";
    const equipe = !emp && P.employes && actifs().length;
    const empGroupe = emp && avecMagasins();   // 👥 employé d'un groupe : il valide aussi les cadeaux et annule sa dernière opération
    app.innerHTML = `${bandeauAdmin()}<div class="ecran" style="padding-bottom:30px">
      <div class="barre"><a class="retour" href="${retour}" data-remplacer aria-label="Retour">${S.retour()}</a><span class="t">Carte trouvée</span></div>
      <div class="page">
        <div class="carte-client" style="background:${esc(P.couleur || "#16C172")}">
          <svg width="358" height="200" viewBox="0 0 358 200" aria-hidden="true" style="position:absolute;right:-40px;top:-40px"><g fill="none" stroke="#FFFFFF" stroke-opacity="0.2" stroke-width="2"><circle cx="300" cy="40" r="60"/><circle cx="300" cy="40" r="100"/></g></svg>
          <div class="h" style="color:${clair(P.couleur) ? "#0A0A0A" : "#FFFFFF"}"><div><div class="k" style="color:inherit;opacity:.75">CLIENT</div><div class="n">${esc(emp ? prenom(c.nom) : c.nom)}</div>${emp ? "" : `<div class="d" style="color:inherit;opacity:.8">${esc(masque(c.tel))}${depuis ? " · client depuis " + esc(depuis) : ""}</div>`}</div><div class="mk">kiffy</div></div>
          ${tamp ? `<div class="tampons">${Array.from({ length: obj }, (_, i) => i < Math.min(pts, obj) ? `<span class="plein" style="color:${esc(P.couleur || "#16C172")}">${i === obj - 1 ? S.cadeau(20, "currentColor") : logoSrc(P) ? logoTampon(logoSrc(P), P.couleur) : S.coche(20, "currentColor")}</span>` : `<span class="vide">${i === obj - 1 ? S.cadeau(20, "#0A0A0A") : ""}</span>`).join("")}</div>`
            : PT ? `<div class="jauge"><i style="width:${Math.min(100, Math.round(pts / EP.cible * 100))}%"></i></div><div style="position:relative;margin-top:8px;font-weight:800;font-size:22px">${pts} points</div>`
            : `<div class="jauge"><i style="width:${Math.min(100, Math.round(pts / obj * 100))}%"></i></div><div style="position:relative;margin-top:8px;font-weight:800;font-size:20px">${pts} / ${obj} ${esc(u)}</div>`}
          <div class="reste">${S.cadeau(18, "#0A0A0A")} ${PT ? (EP.pret ? `${esc(EP.pret.cadeau)} · prêt à offrir !` : `Encore ${EP.manque} points pour : ${esc(EP.prochain.cadeau)}`) : `${esc(P.recompense || "Une récompense")} · ${pts >= obj ? "prêt à offrir !" : `encore ${obj - pts} ${esc(u)}`}`}</div>
        </div>
        ${P.actif === false ? `<div class="pause">Commerce en pause : ajout impossible.</div>` : ""}
        ${!emp && c.parrainage === "en_attente" ? `<div class="kv carte" style="padding:12px 14px">${ic("user-plus", 18)}<span style="flex:1">Client parrainé : sa 1re visite valide le parrainage.</span></div>` : ""}
        ${opRecente ? `<div class="carte" style="display:flex;align-items:center;gap:10px;padding:12px 14px">${ic("circle-check", 20, "color:#16C172")}<span style="flex:1;font-size:14px"><b>${esc(opRecente.texte)}</b><br><span class="muted" style="font-size:12.5px">Erreur ? Annulable pendant ${ANNULATION_MIN} minutes.</span></span><button class="btn-clair" id="annuler" style="padding:8px 12px">Annuler</button></div>` : ""}
        ${P.type === "montant" ? `<label class="champ">Montant de la commande (DH)<input id="mt" type="number" inputmode="decimal" min="1" placeholder="Ex. 230"></label><div class="muted" style="font-size:12.5px;margin-top:-8px">1 point pour ${esc(P.dhParPoint || 10)} DH${PT && regPts(P, "minMontant", 0) ? ` · minimum ${regPts(P, "minMontant", 0)} DH` : ""}</div>` : ""}
        <button class="btn-noir gros" id="ajout" ${P.actif === false ? "disabled" : ""}>${S.plus(24, "#16C172")}${P.type === "montant" ? "Ajouter les points" : "Ajouter 1 visite"}</button>
        ${(!emp || empGroupe) && (PT ? !!EP.pret : pts >= obj) ? `<button class="btn-vert" id="cadeau">${S.cadeau(20, "#0A0A0A")} Offrir ${PT ? "un cadeau" : "le cadeau"}</button>` : ""}
        ${equipe ? `<div class="carte"><h3>Qui a servi le client ?</h3><div class="qui-servi">${actifs().map(e => `<button data-e="${esc(e.id)}">${esc(e.nom)}</button>`).join("")}</div></div>` : ""}
        ${emp ? "" : `<div class="carte"><h3>Historique</h3>${(c.hist || []).length ? c.hist.slice(0, 8).map(h => `<div class="histo"${h.annule ? ' style="text-decoration:line-through;opacity:.55"' : ""}><span>${ligneHist(h)}</span><span class="q">${esc(quand(h.t))}</span></div>`).join("") : `<div class="vide" style="padding:10px 0 4px">Les prochaines visites s’afficheront ici.</div>`}</div>
        <div class="actions-g"><button class="btn-clair" id="moins">Retirer 1 point</button><button class="btn-clair danger" id="suppr">${ic("trash", 16)} Supprimer</button></div>`}
      </div></div>`;
    brancherAdmin();
    $$("[data-e]").forEach(b => (b.onclick = () => { choisi = choisi === b.dataset.e ? "" : b.dataset.e; $$("[data-e]").forEach(x => x.classList.toggle("on", x.dataset.e === choisi)); }));
    $("#ajout").onclick = async () => {
      const b = $("#ajout"); const montant = $("#mt") ? Math.round((parseFloat(String($("#mt").value).replace(",", ".")) || 0) * 100) / 100 : 0;
      if (P.type === "montant" && !(montant > 0)) { toast("Écrivez le montant de la commande."); return; }
      if (PT) {   // contrôles avant l'envoi + confirmation « Ajouter 23 points pour 230 DH ? »
        const dh = Math.max(1, regPts(P, "dhParPoint", 10)), n = Math.floor(montant / dh), min = regPts(P, "minMontant", 0), maxC = regPts(P, "plafondCommande", 5000);
        if (montant < min) { toast(`Montant minimum : ${min} DH.`); return; }
        if (montant > maxC) { toast(`Montant trop élevé : ${maxC} DH maximum par commande. Vérifiez la saisie.`, true); return; }
        if (n < 1) { toast(`Montant trop petit pour un point (1 point = ${dh} DH).`); return; }
        if (!(await confirmer(`Ajouter ${n} point${n > 1 ? "s" : ""} pour ${montant.toLocaleString("fr-FR")} DH ?`, `${prenom(c.nom)} · 1 point pour ${dh} DH (arrondi vers le bas).`, "Ajouter"))) return;
      }
      b.disabled = true;
      try {
        const r = await appel("kiffyVisite", { cid: c.id, eid: choisi || "", action: "visite", montant, ...(emp || !enGroupe() ? {} : { mag: magTel() }) });
        walletSync(c.id); if (navigator.vibrate) navigator.vibrate([40, 40, 40]);
        if (PT) derniereOp = { cid: c.id, op: r.op, t: Date.now(), texte: `+${r.n} points pour ${montant.toLocaleString("fr-FR")} DH` };
        const msg = PT ? `+${r.n} points · ${r.points} points${r.prochain ? ` · encore ${r.prochain.manque} pour le cadeau` : " · cadeau disponible !"}` : `+${r.n} · ${r.points}/${r.objectif}${r.points >= r.objectif ? " · cadeau prêt !" : ""}`;
        if (emp) { dernierResultat = { ok: true, titre: `${prenom(r.nom)} · +${r.n} ${r.n > 1 ? "points" : "visite"}`, sous: PT ? `${montant.toLocaleString("fr-FR")} DH · ${r.points} points` : `${r.points}/${r.objectif} · ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`, ...(PT || empGroupe ? { cid: c.id, op: r.op, t: Date.now() } : {}) }; return remplacer("#/emp"); }
        toast(msg); route(true);
      } catch (e) {
        if (emp) { dernierResultat = { ok: false, titre: prenom(c.nom), sous: e.message || "Échec" }; return remplacer("#/emp"); }
        erreur(e); b.disabled = false;
      }
    };
    if ($("#annuler")) $("#annuler").onclick = async () => {
      if (!(await confirmer("Annuler cette opération ?", `${opRecente.texte} · ${prenom(c.nom)}. La carte revient comme avant.`, "Oui, annuler", true))) return;
      try { await appel("kiffyVisite", { cid: c.id, action: "annuler", op: opRecente.op }); derniereOp = null; walletSync(c.id); toast("Opération annulée"); route(true); } catch (e) { erreur(e); }
    };
    if ($("#cadeau") && PT) $("#cadeau").onclick = () => {   // mode Points : le commerçant choisit le cadeau (palier)
      const f = feuille(`<h2>Offrir un cadeau</h2><p class="muted" style="margin:0;font-size:14px">${esc(prenom(c.nom))} a <b>${pts} points</b>.</p>
        <div class="carte liste">${EP.l.map((x, i) => `<button class="ligne" data-pl="${i}" ${x.points > pts ? "disabled style=\"opacity:.45\"" : ""}><span class="txt"><b>${esc(x.cadeau)}</b><span>${x.points} points${x.points > pts ? ` · encore ${x.points - pts}` : ""}</span></span>${x.points <= pts ? S.chev() : ""}</button>`).join("")}</div>
        <button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $$("[data-pl]", f).forEach(b => (b.onclick = async () => {
        const x = EP.l[+b.dataset.pl]; if (x.points > pts) return;
        if (!(await confirmer(`Offrir « ${x.cadeau} » ?`, `${x.points} points seront retirés de la carte de ${prenom(c.nom)}.`, "Oui, offrir"))) return;
        try { const r = await appel("kiffyVisite", { cid: c.id, action: "cadeau", palier: +b.dataset.pl, ...(!enGroupe() ? {} : emp ? { eid: session.eid } : { mag: magTel() }) }); f.remove(); walletSync(c.id);
          if (emp) { dernierResultat = { ok: true, titre: `${prenom(c.nom)} · cadeau offert`, sous: x.cadeau, cid: c.id, op: r.op, t: Date.now() }; return remplacer("#/emp"); }
          derniereOp = { cid: c.id, op: r.op, t: Date.now(), texte: `Cadeau offert : ${x.cadeau}` }; toast("Cadeau offert"); route(true); } catch (e) { erreur(e); }
      }));
    };
    else if ($("#cadeau")) $("#cadeau").onclick = async () => {
      if (!(await confirmer("Offrir le cadeau ?", `${P.recompense || "La récompense"} pour ${prenom(c.nom)}. ${obj} ${u} seront retirés de sa carte.`, "Oui, offrir"))) return;
      try { const r = await appel("kiffyVisite", { cid: c.id, action: "cadeau", ...(!enGroupe() ? {} : emp ? { eid: session.eid } : { mag: magTel() }) }); walletSync(c.id);
        if (emp) { dernierResultat = { ok: true, titre: `${prenom(c.nom)} · cadeau offert`, sous: P.recompense || "Récompense", cid: c.id, op: r.op, t: Date.now() }; return remplacer("#/emp"); }
        toast("Cadeau offert"); } catch (e) { if (emp) { dernierResultat = { ok: false, titre: prenom(c.nom), sous: e.message || "Échec" }; return remplacer("#/emp"); } erreur(e); }
    };
    if ($("#moins")) $("#moins").onclick = async () => {
      if (!(await pinGerant())) return;
      try { await appel("kiffyVisite", { cid: c.id, action: "retirer" }); walletSync(c.id); toast("1 point retiré"); } catch (e) { erreur(e); }
    };
    if ($("#suppr")) $("#suppr").onclick = async () => {
      if (!(await pinGerant())) return;
      if (!(await confirmer("Supprimer cette carte ?", `La carte de ${c.nom} et ses ${pts} ${u} seront effacés. Impossible d’annuler.`, "Supprimer", true))) return;
      try { await db.doc("fidCartes/" + c.id).delete(); db.doc("fidClients/" + c.id).delete().catch(() => {}); toast("Carte supprimée"); aller("#/clients"); } catch (e) { erreur(e); }
    };
  }

  /* ================= CLIENTS ================= */
  let filtre = "tous", recherche = "";
  function ecranClients() {
    const F = { tous: () => true, cadeau: pret, absents: absent, anniv: c => annivDans(c) >= 0 };
    const n = k => cartes.filter(F[k]).length;
    const q = recherche.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    const L = cartes.filter(F[filtre]).filter(c => !q || String(c.nom || "").toLowerCase().includes(q) || (qd.length >= 3 && String(c.tel || "").replace(/\D/g, "").includes(qd)))
      .sort((a, b) => ms(b.lastAt) - ms(a.lastAt) || String(a.nom).localeCompare(String(b.nom)));
    const statut = c => pret(c) ? `<span class="tag vert">${S.cadeau(13, "#0A0A0A")} Prêt</span>` : absent(c) ? `<span class="tag orange">Absent</span>` : `<b style="font-size:13px">${progression(c)}</b>`;
    const detail = c => { const t = ms(c.lastAt); return `${progression(c)} · ${!t ? "nouveau client" : Date.now() - t < 864e5 && new Date(t).toDateString() === new Date().toDateString() ? "dernière visite aujourd’hui" : ilya(t)}`; };
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav"><div class="titre-page"><h1>Clients</h1><p>${cartes.length} carte${cartes.length > 1 ? "s" : ""}</p></div>
      <div class="page" style="gap:12px">
        <a class="carte lien-fiches" href="#/fiches"><span class="ico">${ic("id", 22)}</span><span class="txt"><b>Base clients</b><span>Noms, e-mails, dates de naissance · export Excel</span></span>${ic("lock", 16, "color:#8A938E")}${S.chev()}</a>
        <label class="recherche">${S.loupe}<input id="rq" placeholder="Prénom ou téléphone" value="${esc(recherche)}" autocomplete="off"></label>
        <div class="puces">${[["tous", "Tous"], ["cadeau", `${S.cadeau(14, "currentColor")} Cadeau prêt · ${n("cadeau")}`], ["absents", `${ic("zzz", 16)} Absents · ${n("absents")}`], ["anniv", `${ic("cake", 16)} · ${n("anniv")}`]].map(([k, t]) => `<button class="puce${filtre === k ? " on" : ""}" data-f="${k}">${t}</button>`).join("")}</div>
        <div class="carte liste">${L.length ? L.slice(0, 200).map(c => `<a class="ligne" href="#/client/${esc(c.id)}"><span class="av">${esc(initiale(c.nom))}</span><span class="txt"><b>${esc(c.nom)}</b><span>${esc(detail(c))}</span></span>${statut(c)}</a>`).join("") : `<div class="vide">${cartes.length ? "Aucun client ne correspond." : "Pas encore de clients : ils s’inscrivent en scannant la plaque Kiffy."}</div>`}</div>
      </div>${nav("clients")}</div>`;
    brancherAdmin();
    $$("[data-f]").forEach(b => (b.onclick = () => { filtre = b.dataset.f; ecranClients(); }));
    $("#rq").oninput = e => { recherche = e.target.value; const pos = e.target.selectionStart; ecranClients(); const r = $("#rq"); r.focus(); r.setSelectionRange(pos, pos); };
  }

  /* ================= ✉️ BASE CLIENTS (gérant seulement, code du gérant à chaque ouverture) ================= */
  // fidClients/{cid} : prénom, nom, e-mail, date de naissance, accord pour les offres (+ date). Les anciens clients n'ont pas de fiche :
  // ils apparaissent quand même (prénom et téléphone de leur carte).
  let fiches = null, rechFiche = "", filtreFiche = "tous";
  const telLisible = t => { const d = String(t || "").replace(/\D/g, "").slice(-9); return d.length === 9 ? ("0" + d).replace(/(\d{2})(?=\d)/g, "$1 ") : String(t || ""); };
  const dateFr = v => { const t = typeof v === "string" ? Date.parse(v.length === 10 ? v + "T12:00:00" : v) : ms(v); return t ? new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }) : ""; };
  const lignesFiches = () => cartes.map(c => ({ c, f: fiches.get(c.id) || null })).sort((a, b) => ms(b.c.createdAt) - ms(a.c.createdAt) || String(a.c.nom).localeCompare(String(b.c.nom)));
  const surFiches = () => /^fiches/.test(location.hash.replace(/^#\/?/, ""));
  async function ecranFiches(deja) {
    if (!deja) {
      fiches = null;
      if (!(await codeGerantStrict("Base clients : tapez le code du gérant"))) return remplacer("#/clients");
      if (!surFiches()) return;   // parti ailleurs pendant la saisie
      app.innerHTML = `${bandeauAdmin()}<div class="ecran"><div class="barre"><a class="retour" href="#/clients" data-remplacer aria-label="Retour">${S.retour()}</a><span class="t">Base clients</span></div><div class="page"><div class="carte"><div class="vide">Chargement…</div></div></div></div>`;
      let m;
      try {
        const q = vueAdmin ? db.collection("fidClients").where("pid", "==", P.id) : db.collection("fidClients").where("ownerEmail", "==", String(user.email).toLowerCase()).where("pid", "==", P.id);
        const s = await q.get();
        m = new Map(s.docs.map(d => [d.id, d.data()]));
      } catch (e) { erreur(e); return remplacer("#/clients"); }
      if (!surFiches()) return;
      fiches = m;
    }
    const L = lignesFiches(), nOffres = L.filter(x => x.f && x.f.offresEmail && x.f.email).length, nMail = L.filter(x => x.f && x.f.email).length;
    const F = { tous: () => true, offres: x => x.f && x.f.offresEmail && x.f.email, mail: x => x.f && x.f.email, anciens: x => !x.f };
    const q = rechFiche.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    const V = L.filter(F[filtreFiche]).filter(({ c, f }) => !q || [c.nom, f && f.nom, f && f.email].some(v => String(v || "").toLowerCase().includes(q)) || (qd.length >= 3 && String(c.tel || "").replace(/\D/g, "").includes(qd)));
    const ligne = ({ c, f }) => {
      const nomC = f ? `${f.prenom || c.nom} ${f.nom || ""}`.trim() : c.nom;
      const infos = [telLisible(c.tel), f && f.email, f && f.naissance ? "🎂 " + dateFr(f.naissance) : ""].filter(Boolean);
      return `<div class="ligne fiche"><span class="av">${esc(initiale(nomC))}</span><span class="txt"><b>${esc(nomC)}</b>${infos.map(t => `<span>${esc(t)}</span>`).join("")}</span>
        ${!f ? `<span class="tag gris">Ancien</span>` : f.offresEmail && f.email ? `<span class="tag vert">${ic("mail", 13)} Offres</span>` : f.desinscritLe ? `<span class="tag gris">Désinscrit</span>` : ""}</div>`;
    };
    app.innerHTML = `${bandeauAdmin()}<div class="ecran" style="padding-bottom:30px"><div class="barre"><a class="retour" href="#/clients" data-remplacer aria-label="Retour">${S.retour()}</a><span class="t">Base clients</span></div>
      <div class="page" style="gap:12px">
        <div class="fiches-stats"><div><b>${L.length}</b><span>client${L.length > 1 ? "s" : ""}</span></div><div><b>${nMail}</b><span>avec e-mail</span></div><div class="vert"><b>${nOffres}</b><span>acceptent les offres</span></div></div>
        <button class="btn-noir moyen" id="fx-csv">${ic("download", 18, "color:#16C172")} Exporter en CSV (Excel)</button>
        <label class="recherche">${S.loupe}<input id="fq" placeholder="Nom, e-mail ou téléphone" value="${esc(rechFiche)}" autocomplete="off"></label>
        <div class="puces">${[["tous", "Tous"], ["offres", `${ic("mail", 15)} Offres · ${nOffres}`], ["mail", `E-mail · ${nMail}`], ["anciens", `Anciens · ${L.length - L.filter(x => x.f).length}`]].map(([k, t]) => `<button class="puce${filtreFiche === k ? " on" : ""}" data-ff="${k}">${t}</button>`).join("")}</div>
        <div class="carte liste">${V.length ? V.slice(0, 300).map(ligne).join("") : `<div class="vide">${L.length ? "Aucun client ne correspond." : "Pas encore de clients."}</div>`}</div>
        ${V.length > 300 ? `<div class="muted" style="font-size:12.5px;text-align:center">300 premiers affichés · l’export contient tout.</div>` : ""}
        <div class="muted" style="font-size:12px;line-height:1.45;padding:0 4px">« Ancien » : client inscrit avant le nouveau formulaire (prénom et téléphone seulement). « Offres » : il a coché la case pour recevoir vos offres par e-mail. Ces informations sont réservées au gérant : ne les partagez pas.</div>
      </div></div>`;
    brancherAdmin();
    $$("[data-ff]").forEach(b => (b.onclick = () => { filtreFiche = b.dataset.ff; ecranFiches(true); }));
    $("#fq").oninput = e => { rechFiche = e.target.value; const pos = e.target.selectionStart; ecranFiches(true); const r = $("#fq"); r.focus(); r.setSelectionRange(pos, pos); };
    $("#fx-csv").onclick = async () => {
      if (!(await codeGerantStrict("Export : tapez le code du gérant"))) return;
      if (!fiches) return;
      // Excel (FR) : point-virgule, BOM UTF-8 (accents), téléphone avec espaces (le 0 reste), cellules « =+-@ » neutralisées
      const sur = v => { const t = String(v == null ? "" : v); return /^[=+\-@\t\r]/.test(t) ? "'" + t : t; };
      const lignes = [["Prénom", "Nom", "Téléphone", "E-mail", "Date de naissance", "Offres par e-mail", "Date de l'accord", "Inscription", "Visites", "Points", "Dernière visite"]];
      lignesFiches().forEach(({ c, f }) => lignes.push([f ? f.prenom || c.nom : c.nom, f ? f.nom : "", telLisible(c.tel), (f && f.email) || "", f && f.naissance ? dateFr(f.naissance) : "",
        f && f.offresEmail && f.email ? "Oui" : "Non", f && f.offresEmail && f.email ? dateFr(f.offresDate) : "", dateFr(c.createdAt), c.total || 0, c.points || 0, ms(c.lastAt) ? dateFr(c.lastAt) : ""].map(sur)));
      await csv(lignes, `clients-${slugify(P.nom || P.id) || P.id}-${new Date().toISOString().slice(0, 10)}.csv`);
    };
  }

  /* ================= MESSAGE À TOUS ================= */
  // 👥 groupe / magasins : onglet « Équipe » (messages des employés à la Propriétaire) à côté du message Wallet aux clients
  // « Clients » d'abord : Messages s'ouvre toujours sur Clients (Notification), « Équipe » seulement si on touche l'onglet
  let ongletMsg = "clients";
  const segMessages = actif => avecMagasins() ? `<div class="seg-msg" role="tablist"><button role="tab" data-om="clients" aria-selected="${actif === "clients"}">Clients</button><button role="tab" data-om="equipe" aria-selected="${actif === "equipe"}">Équipe${msgNonLus ? `<i class="nb">${msgNonLus}</i>` : ""}</button></div>` : "";
  const brancherSeg = () => {
    $$("[data-om]").forEach(b => (b.onclick = () => { ongletMsg = b.dataset.om; ecranMessage(true); }));
    // « Messages » (barre du bas) touché alors qu'on est déjà dans Messages : retour sur Clients + Notification
    const m = $('.nav-bas a[href="#/message"]');
    if (m) m.onclick = e => { e.preventDefault(); ongletMsg = "clients"; canalMsg = "notif"; magMsg = ""; ecranMessage(true); };
  };
  let nonLusT = 0;
  function majNonLus() {
    clearTimeout(nonLusT);
    if (!P || !session || session.mode !== "gerant" || !avecMagasins() || document.hidden) return;
    appel("kiffyEquipeMessages", { pid: P.id }).then(r => { const n = r.nonLus || 0; if (n !== msgNonLus) { msgNonLus = n; if (!/^message/.test(routeActuelle)) rafraichir(); } }).catch(() => {});
    nonLusT = setTimeout(majNonLus, 90000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) majNonLus(); });
  async function ecranMessagesEquipe() {
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/accueil" aria-label="Retour">${S.retour()}</a><span class="t">Messages</span></div>
      <div class="page">${segMessages("equipe")}<div class="carte" id="eq-l"><div class="vide" style="padding:10px 0">Chargement…</div></div>
        <div class="petit">Les employés écrivent depuis le mode employé (bouton « Envoyer un message »). Vous recevez une notification.</div></div>${nav("message")}</div>`;
    brancherAdmin(); brancherSeg();
    try {
      let r = await appel("kiffyEquipeMessages", { pid: P.id });
      const nouveaux = r.messages.filter(m => !m.lu).map(m => m.id);
      if (!$("#eq-l")) return;
      $("#eq-l").innerHTML = r.messages.length ? r.messages.map(m => `<div class="msg-eq${m.lu ? "" : " nouveau"}"><div class="h"><b>${esc(m.emp)}</b><span>${esc(quand(m.t))}</span></div>
        <div class="h"><span>${esc([m.ville, sansAcc(m.magasin) === sansAcc(m.ville) ? "" : m.magasin].filter(Boolean).join(" · "))}</span></div><div class="x">${esc(m.texte)}</div></div>`).join("")
        : `<div class="vide" style="padding:10px 0">Aucun message de l’équipe pour l’instant.</div>`;
      if (nouveaux.length && !vueAdmin) { r = await appel("kiffyEquipeMessages", { pid: P.id, lus: nouveaux }).catch(() => null); msgNonLus = 0; const nb = $(".nav-bas i.nb"); if (nb) nb.remove(); const sb = $(".seg-msg i.nb"); if (sb) sb.remove(); }
    } catch (e) { if ($("#eq-l")) $("#eq-l").innerHTML = `<div class="vide" style="padding:10px 0">Messages indisponibles : vérifiez la connexion.</div>`; }
  }
  // 📣 Message à tous : Notification (Wallet, inchangé), E-mail (Brevo, envoyé par le serveur) ou les deux
  let canalMsg = "notif";
  let magMsg = "";   // 🏬 e-mail : "" = toutes les boutiques, sinon l'id d'un magasin (commerces en groupe avec magasins)
  const brouillonMsg = { t: "", x: "", image: "" };
  // code du gérant tapé au clavier (pas Face ID), vérifié ici PUIS par le serveur ; le code d'un employé est refusé
  function codeGerantPour(aide) {
    if (vueAdmin) return Promise.resolve("admin");
    return new Promise(ok => {
      const f = feuille(`<div id="pge"></div>`, { pin: true, noir: true, bloque: true });
      const z = $("#pge", f);
      const fin = clavier(z, { titre: "Code du gérant", aide: aide || "Tapez le code du gérant", note: "Le code d’un employé ne fonctionne pas ici.", annuler: "Annuler", face: false, auto: false,
        surCode: async c => { if ((await quiEst(c)) !== "gerant") return false; fin(); f.remove(); ok(c); return true; } });
      z.addEventListener("annule", () => { fin(); f.remove(); ok(""); });
    });
  }
  // image de la promo : réduite sur le téléphone (1200 px, JPEG léger) avant l'envoi
  async function imagePromo(fi) {
    const url = URL.createObjectURL(fi);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
      const k = Math.min(1, 1200 / img.naturalWidth, 1600 / img.naturalHeight), L = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
      const c = document.createElement("canvas"); c.width = L; c.height = H;
      const x = c.getContext("2d"); x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, L, H); x.drawImage(img, 0, 0, L, H);
      for (const q of [0.84, 0.74, 0.62, 0.5]) { const d = c.toDataURL("image/jpeg", q); if (d.length * 0.75 < 640 * 1024) return d; }
      throw new Error("lourde");
    } finally { URL.revokeObjectURL(url); }
  }
  const idEnvoi = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");

  async function ecranMessage(deja) {
    if (!deja) { ongletMsg = "clients"; canalMsg = "notif"; magMsg = ""; }   // chaque ouverture de Messages : Clients + Notification
    if (!deja && !(await pinGerant())) return aller("#/accueil");
    if (avecMagasins() && ongletMsg === "equipe") return ecranMessagesEquipe();
    const bloque = P.kiffy && P.kiffy.promo === false, pid = P.id, avecMail = emailsActifs(P);
    if (!avecMail) canalMsg = "notif";   // ✉️ option e-mails désactivée par NFC WORK : notifications Wallet seulement
    const notif = canalMsg !== "email", mail = canalMsg !== "notif";
    // 🏬 choix de la boutique : e-mail seul, commerces en groupe avec magasins (Jeff de Bruges) ; les autres ne voient rien de nouveau
    const choixBq = canalMsg === "email" && avecMagasins() && magActifs().length > 0;
    if (!choixBq || (magMsg && !magActifs().some(m => m.id === magMsg))) magMsg = "";   // autre commerce, magasin désactivé…
    const toutesBq = canalMsg === "deux" && avecMagasins() && magActifs().length > 0;   // « Les deux » : l'e-mail part à toutes les boutiques
    const nomBq = magMsg ? nomMag(magMsg) : "", deBq = n => (/^[aeiouyàâéèêîïôû]/i.test(n) ? "d’" : "de ") + n;   // « d’Al Melia », « de Centre Ville »
    const maxT = notif ? 60 : 90, maxX = notif ? 300 : 2000;
    brouillonMsg.t = brouillonMsg.t.slice(0, maxT); brouillonMsg.x = brouillonMsg.x.slice(0, maxX);
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/accueil" aria-label="Retour">${S.retour()}</a><span class="t">Message à tous les clients</span></div>
      <div class="page">${segMessages("clients")}
        ${bloque ? `<div class="pause">Les messages promo ne sont pas activés pour ce commerce. Contactez NFC WORK.</div>` : ""}
        ${avecMail ? `<div class="seg canal" id="m-canal" role="tablist" aria-label="Comment envoyer">
          <button role="tab" data-c="notif" class="${canalMsg === "notif" ? "on" : ""}">${ic("bell", 16)}Notification</button>
          <button role="tab" data-c="email" class="${canalMsg === "email" ? "on" : ""}">${ic("mail", 16)}E-mail</button>
          <button role="tab" data-c="deux" class="${canalMsg === "deux" ? "on" : ""}">Les deux</button></div>` : ""}
        ${choixBq ? `<div class="titre-sect">Boutique</div>
        <div class="carte liste choix-bq" id="m-bq" role="radiogroup" aria-label="Boutique">
          ${[{ id: "", nom: "Toutes les boutiques" }, ...magActifs()].map(m => `<button class="ligne" role="radio" aria-checked="${m.id === magMsg}" data-bq="${esc(m.id)}"><span class="txt"><b>${esc(m.nom)}</b><span data-bqn="${esc(m.id)}">…</span></span>${m.id === magMsg ? S.coche(20, "#16C172") : ""}</button>`).join("")}
        </div>
        <div class="note-msg" style="margin-top:-6px">La boutique d’un client est celle de sa dernière visite ou, à défaut, de son inscription.</div>` : ""}
        ${toutesBq ? `<div class="plan-envoi bq-toutes">${ic("building-store", 16)}<span>L’e-mail part aux clients de <b>toutes les boutiques</b>. Pour une seule boutique, choisissez <button type="button" class="lien" id="m-vers-email">E-mail</button>.</span></div>` : ""}
        <div class="carte" style="display:flex;flex-direction:column;gap:12px">
          <label class="champ">${mail ? "Objet de l’e-mail" : "Titre"}<input id="m-t" maxlength="${maxT}" placeholder="Ce week-end chez nous" value="${esc(brouillonMsg.t)}"></label>
          <label class="champ">Message<textarea id="m-x" rows="${mail ? 5 : 3}" maxlength="${maxX}" placeholder="${esc(exempleMsg(P))}">${esc(brouillonMsg.x)}</textarea></label>
          ${notif && mail ? `<div class="note-msg" style="margin-top:-4px">Le même texte part en notification et par e-mail.</div>` : ""}
          ${mail ? `<div class="img-promo" id="m-img">${brouillonMsg.image
            ? `<img src="${brouillonMsg.image}" alt=""><span style="flex:1;font-size:14px;font-weight:600">Image de l’e-mail</span><button class="lien" id="m-img-x">Retirer</button>`
            : `<label class="btn-clair img-ajout">${ic("camera", 18)} Ajouter une image <span class="muted">(facultatif)</span><input type="file" id="m-img-f" accept="image/*" hidden></label>`}</div>` : ""}
        </div>
        ${notif ? `<div class="titre-sect">Aperçu de la notification</div>
        <div class="apercu-tel"><div class="notif"><span class="ap" style="background:${esc(P.couleur || "#16C172")}">${logoHTML(P)}</span><span style="flex:1;min-width:0"><span class="tt">${esc(String(P.nom).toUpperCase())}<span>maintenant</span></span><span class="cc" id="m-ap"></span></span></div></div>` : ""}
        ${mail ? `<div class="titre-sect">Aperçu de l’e-mail</div>
        <div class="apercu-mail"><div class="ent"><span class="de-mail"><span class="muted">De :</span> <b id="m-de-nom">${esc(P.nom)}</b> <span class="muted" id="m-de-mail"></span></span>
          <span class="muted" id="m-rep"></span><span class="obj" id="m-obj"></span></div>
          <iframe id="m-if" title="Aperçu de l’e-mail" sandbox="allow-same-origin" scrolling="no"></iframe></div>` : ""}
        ${notif ? `<div class="info-vert">${ic("bell", 18)}<span><b>${cartes.length}</b> client${cartes.length > 1 ? "s" : ""} recevront la notification (Apple et Google Wallet)</span></div>` : ""}
        ${mail ? `<div class="info-vert" id="m-nb">${ic("mail", 18)}<span>Calcul des destinataires…</span></div><div class="note-msg" id="m-lim"></div><div id="m-suites"></div>` : ""}
        <p class="err" id="m-e"></p>
        ${mail ? `<button class="btn-clair" id="m-test" style="padding:13px" ${bloque ? "disabled" : ""}>${ic("send", 18)} M’envoyer un test</button>` : ""}
        <button class="btn-noir" id="m-go" ${bloque ? "disabled" : ""}>${S.envoyer}<span id="m-go-t">Envoyer</span></button>
      </div>${nav("message")}</div>`;
    brancherAdmin(); brancherSeg();
    $$("#m-canal [data-c]").forEach(b => (b.onclick = () => { if (canalMsg === b.dataset.c) return; canalMsg = b.dataset.c; ecranMessage(true); }));
    if ($("#m-vers-email")) $("#m-vers-email").onclick = () => { canalMsg = "email"; ecranMessage(true); };
    $$("#m-bq [data-bq]").forEach(b => (b.onclick = () => { if (magMsg === b.dataset.bq) return; magMsg = b.dataset.bq; ecranMessage(true); }));
    let prep = null, modele = "";
    const val = () => ({ t: $("#m-t").value.trim(), x: $("#m-x").value.trim() });
    // « Envoyer à X clients » : e-mail = destinataires exacts (serveur) ; notification = cartes ; les deux = tous ceux qui recevront quelque chose
    const nbEnvoi = () => !mail ? cartes.length : !prep ? null : notif ? Math.max(cartes.length, prep.destinataires) : prep.destinataires;
    const libGo = () => { const n = nbEnvoi(); return n == null ? "Envoyer" : `Envoyer à ${n} client${n > 1 ? "s" : ""}`; };
    $("#m-go-t").textContent = libGo();
    const ap = () => {
      brouillonMsg.t = $("#m-t").value; brouillonMsg.x = $("#m-x").value;
      const { t, x } = val();
      if ($("#m-ap")) $("#m-ap").textContent = [t, x].filter(Boolean).join(" — ") || "Votre message apparaîtra ici";
      if ($("#m-obj")) $("#m-obj").textContent = t || "Objet de l’e-mail";
      if (modele && $("#m-if")) {
        let html = modele.split("__OBJET__").join(esc(t || "Objet de l’e-mail")).split("__MESSAGE__").join(esc(x || "Votre message apparaîtra ici.").replace(/\n/g, "<br>"));
        html = brouillonMsg.image ? html.split("__IMAGE__").join(brouillonMsg.image) : html.replace(/<img src="__IMAGE__"[^>]*>/, "");
        const fr = $("#m-if");
        fr.onload = () => { try { const dd = fr.contentDocument; fr.style.height = Math.max(420, dd.documentElement.scrollHeight) + "px"; $$("img", dd).forEach(i => i.addEventListener("load", () => (fr.style.height = Math.max(420, dd.documentElement.scrollHeight) + "px"))); } catch (e) {} };
        fr.srcdoc = html;
      }
    };
    $("#m-t").oninput = ap; $("#m-x").oninput = ap; ap();
    if ($("#m-img-f")) $("#m-img-f").onchange = async e => { const fi = e.target.files[0]; if (!fi) return; try { brouillonMsg.image = await imagePromo(fi); ecranMessage(true); } catch (x) { toast("Image illisible ou trop lourde.", true); } };
    if ($("#m-img-x")) $("#m-img-x").onclick = () => { brouillonMsg.image = ""; ecranMessage(true); };
    // le serveur donne le nombre EXACT de destinataires (case cochée, pas désinscrits, une fois par adresse) et la limite du jour
    const pl = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
    if (mail) appel("kiffyEmailPreparer", { pid, objet: "__OBJET__", message: "__MESSAGE__", avecImage: true, mag: choixBq ? magMsg : "" }).then(r => {
      if (!$("#m-nb") || P.id !== pid) return;
      prep = r; modele = r.html;
      if (choixBq && Array.isArray(r.boutiques)) {
        const nb = { "": r.total || 0 }; r.boutiques.forEach(b => (nb[b.id] = b.n));
        $$("[data-bqn]").forEach(x => { const n = nb[x.dataset.bqn] || 0; x.textContent = x.dataset.bqn ? pl(n, "client") : `${pl(n, "client")}${r.sansBoutique ? ` · dont ${r.sansBoutique} sans boutique connue` : ""}`; });
      }
      $("#m-nb").innerHTML = `${ic("mail", 18)}<span><b>${r.destinataires}</b> client${r.destinataires > 1 ? "s" : ""}${nomBq ? ` ${deBq(nomBq).startsWith("d’") ? "d’" : "de "}<b>${esc(nomBq)}</b>` : toutesBq ? " de <b>toutes les boutiques</b>" : ""} recevront l’e-mail <span class="muted">(ils ont accepté vos offres)</span></span>`;
      const pn = r.plan || { aujourdhui: Math.min(r.destinataires, r.restant), reste: Math.max(0, r.destinataires - r.restant), joursEnPlus: 0 };
      const parMois = r.periode === "mois", quandS = r.quand || "demain à 10 h";
      $("#m-lim").innerHTML = `E-mails restants ${parMois ? "ce mois-ci" : "aujourd’hui"} : <b>${r.restant}</b> sur ${r.limiteCommerce != null ? r.limiteCommerce : r.limite}.`
        + (pn.reste ? `<div class="plan-envoi">${ic("calendar", 16)}<span>${pn.aujourdhui ? `Envoi réparti : <b>${pn.aujourdhui}</b> ${parMois ? "maintenant" : "aujourd’hui"}, puis <b>${pn.reste}</b> à partir ${quandS.startsWith("le ") ? "du " + quandS.slice(3) : "de " + quandS}` : `Plus d’e-mail disponible ${parMois ? "ce mois-ci" : "aujourd’hui"} : cet envoi partira <b>${esc(quandS)}</b>`}${pn.joursEnPlus > 1 ? ` (sur ${pn.joursEnPlus} jours)` : ""}. Aucun client ne le reçoit deux fois.</span></div>` : "");
      // envois répartis encore en cours, avec « Arrêter »
      $("#m-suites").innerHTML = (r.suites || []).length ? `<div class="titre-sect">Envois en cours</div><div class="carte liste">${r.suites.map(x => `<div class="ligne"><span class="txt"><b>« ${esc(x.objet)} »</b><span>${x.magNom ? esc(x.magNom) + " · " : ""}${pl(x.envoyes, "envoyé")} · ${x.reste} restant${x.reste > 1 ? "s" : ""}${x.statut === "pause" ? ", en pause" : ", suite " + esc(quandS)}</span></span><button class="lien danger" data-stop="${esc(x.id)}">Arrêter</button></div>`).join("")}</div>` : "";
      $$("[data-stop]").forEach(b => (b.onclick = async () => {
        if (!(await confirmer("Arrêter cet envoi ?", "Les e-mails pas encore partis sont annulés. Ceux déjà envoyés restent envoyés.", "Arrêter l’envoi", true))) return;
        b.disabled = true;
        try { const a = await appel("kiffyEmailArreter", { pid, envoiId: b.dataset.stop }); toast(`Envoi arrêté : ${pl(a.annules, "e-mail")} annulé${a.annules > 1 ? "s" : ""}`, true); ecranMessage(true); }
        catch (e) { b.disabled = false; toast(e.message || "Impossible d’arrêter. Réessayez.", true); }
      }));
      $("#m-rep").textContent = "Réponses vers : " + r.reponse;
      if (r.expediteur) { $("#m-de-nom").textContent = r.expediteur.nom; $("#m-de-mail").textContent = `<${r.expediteur.email}>`; }
      $("#m-go-t").textContent = libGo();
      if (r.bloque) $("#m-e").textContent = r.bloque;
      ap();
    }).catch(e => { if ($("#m-nb")) $("#m-nb").innerHTML = `${ic("alert-triangle", 18)}<span>Impossible de compter les destinataires. Vérifiez la connexion.</span>`; console.warn(e); });

    if ($("#m-test")) $("#m-test").onclick = async () => {
      const { t, x } = val(), b = $("#m-test");
      if (!t || !x) { $("#m-e").textContent = "Écrivez l’objet et le message de l’e-mail."; return; }
      b.disabled = true; $("#m-e").textContent = "";
      try { const r = await appel("kiffyEmailTest", { pid, objet: t, message: x, image: brouillonMsg.image || "" }); toast("Test envoyé à " + r.a, true); }
      catch (e) { $("#m-e").textContent = e.message || "Le test n’est pas parti. Réessayez."; }
      b.disabled = false;
    };

    $("#m-go").onclick = async () => {
      const { t, x } = val(), b = $("#m-go");
      $("#m-e").textContent = "";
      if (mail && (!t || !x)) { $("#m-e").textContent = "Écrivez l’objet et le message de l’e-mail."; return; }
      if (!t && !x) { $("#m-e").textContent = "Écrivez un titre ou un message."; return; }
      if (mail && !prep) { $("#m-e").textContent = "Patientez : calcul des destinataires…"; return; }
      if (mail && !prep.destinataires) { $("#m-e").textContent = "Aucun client n’a encore accepté de recevoir vos offres par e-mail."; return; }
      if (mail && prep.limite <= 0) { $("#m-e").textContent = "Les e-mails promo sont arrêtés pour le moment. Contactez NFC WORK."; return; }
      const pn = mail && prep.plan ? prep.plan : { reste: 0 };
      const parts = [notif ? `${cartes.length} client${cartes.length > 1 ? "s" : ""} recevront la notification dans leur Wallet.` : "",
        mail ? `${prep.destinataires} client${prep.destinataires > 1 ? "s" : ""}${nomBq ? " " + deBq(nomBq) : toutesBq ? " de toutes les boutiques" : ""} recevront l’e-mail « ${t} »${pn.reste ? (pn.aujourdhui ? ` : ${pn.aujourdhui} ${prep.periode === "mois" ? "maintenant" : "aujourd’hui"}, ${pn.reste} à partir ${(prep.quand || "demain à 10 h").startsWith("le ") ? "du " + prep.quand.slice(3) : "de " + (prep.quand || "demain à 10 h")}` : ` ${prep.quand || "demain à 10 h"} (plus d’e-mail disponible ${prep.periode === "mois" ? "ce mois-ci" : "aujourd’hui"})`) : ""}.` : ""].filter(Boolean);
      if (mail && prep.expediteur) parts.push(`Expéditeur : ${prep.expediteur.nom} <${prep.expediteur.email}>.`);
      if (!(await confirmer(nomBq ? `Envoyer aux clients ${deBq(nomBq)} ?` : "Envoyer à tous les clients ?", parts.join(" "), libGo()))) return;
      let code = "";
      if (mail && !(code = await codeGerantPour("Envoi des e-mails : tapez le code du gérant"))) return;
      b.disabled = true;
      const res = {};
      try {
        const travaux = [];
        if (notif) travaux.push((async () => {
          const tok = await user.getIdToken(), h = { "Content-Type": "application/json", Authorization: "Bearer " + tok };
          const a = APPLE_WS ? fetch(APPLE_WS + "/annonce", { method: "POST", headers: h, body: JSON.stringify({ pid, titre: t, texte: x }) }).then(r => r.ok).catch(() => false) : Promise.resolve(false);
          const g = WALLET ? fetch(WALLET + "/google/message", { method: "POST", headers: h, body: JSON.stringify({ pid, titre: t, texte: x }) }).then(r => r.ok).catch(() => false) : Promise.resolve(false);
          const [oa, og] = await Promise.all([a, g]);
          res.notif = oa || og;
        })());
        if (mail) travaux.push(appel("kiffyEmailEnvoyer", { pid, envoiId: idEnvoi(), objet: t, message: x, image: brouillonMsg.image || "", code: code === "admin" ? "" : code, mag: choixBq ? magMsg : "", etaler: true })
          .then(r => (res.mail = r)).catch(e => (res.mailErr = e.message || "Envoi impossible. Réessayez.")));
        await Promise.all(travaux);
      } catch (e) { res.notif = false; }
      b.disabled = false;
      if (notif && !mail && !res.notif) { $("#m-e").textContent = "Envoi impossible. Réessayez."; return; }
      if (mail && res.mailErr && !notif) { $("#m-e").textContent = res.mailErr; return; }
      const ligne = (ok, txt) => `<div class="kv"><span style="display:flex;align-items:center;gap:10px"><span style="width:18px;display:grid;place-items:center">${ok ? S.coche(17, "#16C172") : ic("alert-triangle", 16)}</span><span>${txt}</span></span></div>`;
      const f = feuille(`<h2>${res.mail && res.mail.reste ? "Envoi lancé" : "Envoi terminé"}</h2><div class="resultat-envoi">
        ${notif ? ligne(res.notif, res.notif ? "Notification envoyée" : "Notification : échec") : ""}
        ${mail ? (res.mail ? `${ligne(true, `<b>${res.mail.envoyes}</b> e-mail${res.mail.envoyes > 1 ? "s" : ""} envoyé${res.mail.envoyes > 1 ? "s" : ""}`)}${ligne(!res.mail.echecs, `<b>${res.mail.echecs}</b> échec${res.mail.echecs > 1 ? "s" : ""}`)}${res.mail.reste ? ligne(true, `<b>${res.mail.reste}</b> e-mail${res.mail.reste > 1 ? "s" : ""} partiront ${esc(res.mail.quand || "demain à 10 h")}${res.mail.joursEnPlus > 1 ? ` (sur ${res.mail.joursEnPlus} jours)` : ""}`) : ""}${res.mail.deja ? `<div class="petit">Cet envoi était déjà parti : rien n’a été renvoyé.</div>` : ""}`
          : ligne(false, esc(res.mailErr || "E-mail : échec"))) : ""}</div>
        <button class="btn-noir moyen" data-fermer>OK</button>`);
      if (res.notif || (res.mail && (res.mail.envoyes || res.mail.reste))) { brouillonMsg.t = ""; brouillonMsg.x = ""; brouillonMsg.image = ""; $("[data-fermer]", f).addEventListener("click", () => ecranMessage(true)); }
    };
  }

  /* ================= ANNIVERSAIRES ================= */
  const modeleAnniv = () => P.annivMessage || `Joyeux anniversaire {prenom} ! Toute l’équipe de ${P.nom} vous offre {cadeau}. Passez cette semaine.`;
  function ecranAnniversaires() {
    const auj = annivJour(), semaine = cartes.filter(c => { const d = annivDans(c); return d > 0; }).sort((a, b) => annivDans(a) - annivDans(b));
    const auto = P.annivAuto !== false, envoye = c => c.msgWallet && new Date(c.msgWallet.date || 0).toDateString() === new Date().toDateString() && /🎂/.test(c.msgWallet.texte || "");
    const jourNom = d => new Date(Date.now() + d * 864e5).toLocaleDateString("fr-FR", { weekday: "long", timeZone: "Africa/Casablanca" });
    const dateAn = c => new Date(2000, +c.anniv.slice(0, 2) - 1, +c.anniv.slice(3)).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
    const html = modeleAnniv().replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])).replace(/\{(prenom|cadeau|commerce)\}/gi, "<b>{$1}</b>");
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/accueil" aria-label="Retour">${S.retour()}</a><span class="t">Anniversaires</span>${ic("cake", 20)}</div>
      <div class="page">
        <div class="anniv-haut">${ic("cake", 38)}<span style="flex:1"><b>${auj.length ? `${auj.length} anniversaire${auj.length > 1 ? "s" : ""} aujourd’hui` : "Aucun anniversaire aujourd’hui"}</b><span class="s">${auto ? "Le message part tout seul à 9 h" : "Envoi automatique désactivé"}</span></span>${auto ? `<span class="tag noir">AUTO ${S.coche(12, "#FFFFFF")}</span>` : ""}</div>
        <div class="carte liste" style="padding-bottom:8px">
          ${auj.map(c => `<a class="ligne" href="#/client/${esc(c.id)}"><span class="av">${esc(initiale(c.nom))}</span><span class="txt"><b>${esc(prenom(c.nom))}</b><span>${esc(dateAn(c))} · ${c.total || 0} visite${(c.total || 0) > 1 ? "s" : ""}</span></span>${envoye(c) ? `<span class="tag menthe">Envoyé ${S.coche(12, "#0A0A0A")}</span>` : auto ? `<span class="tag menthe">Auto</span>` : ""}</a>`).join("")}
          <div class="sect">CETTE SEMAINE</div>
          ${semaine.length ? semaine.map(c => `<a class="ligne" href="#/client/${esc(c.id)}"><span class="av">${esc(initiale(c.nom))}</span><span class="txt"><b>${esc(prenom(c.nom))}</b><span>${esc(dateAn(c))}</span></span><span style="font-size:12.5px;color:#5B665F">${esc(jourNom(annivDans(c)))}</span></a>`).join("") : `<div class="vide" style="padding:10px 0">Aucun anniversaire dans les 7 jours.</div>`}
        </div>
        <div class="carte" style="display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;justify-content:space-between;align-items:center"><h3>Votre message</h3><button class="lien" id="an-mod">Modifier</button></div>
          <div class="modele">${html}</div>
          <div class="kv"><span style="display:flex;align-items:center;gap:6px">${S.cadeau(16, "#0A0A0A")} Cadeau</span><b>${esc(P.cadeauAnniv || "Une surprise")}</b></div>
          <div class="kv"><span>Envoi automatique le jour J</span><button class="inter${auto ? " on" : ""}" id="an-auto" aria-label="Envoi automatique"></button></div>
        </div>
        <div class="petit">Le message part dans Apple Wallet et Google Wallet des clients qui ont donné leur date.</div>
      </div>${nav("")}</div>`;
    brancherAdmin();
    $("#an-auto").onclick = async () => { if (!(await pinGerant())) return; try { await appel("kiffyReglages", { pid: P.id, champs: { annivAuto: !auto } }); toast(!auto ? "Envoi automatique activé" : "Envoi automatique désactivé"); } catch (e) { erreur(e); } };
    $("#an-mod").onclick = async () => {
      if (!(await pinGerant())) return;
      const f = feuille(`<h2>Message d’anniversaire</h2>
        <label class="champ">Cadeau<input id="an-c" maxlength="80" value="${esc(P.cadeauAnniv || "")}" placeholder="${esc(P.recompense || "1 café offert")}"></label>
        <label class="champ">Message<textarea id="an-x" rows="4" maxlength="300">${esc(modeleAnniv())}</textarea></label>
        <div class="muted" style="font-size:12.5px">{prenom} = prénom du client · {cadeau} = le cadeau</div>
        <button class="btn-noir moyen" id="an-ok">Enregistrer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $("#an-ok", f).onclick = async () => {
        try { await appel("kiffyReglages", { pid: P.id, champs: { cadeauAnniv: $("#an-c", f).value, annivMessage: $("#an-x", f).value } }); f.remove(); toast("Message enregistré"); } catch (e) { erreur(e); }
      };
    };
  }

  /* ================= RÉGLAGES ================= */
  async function ecranReglages(deja) {
    if (!deja && !(await pinGerant())) return aller("#/accueil");
    const nbLieux = Array.isArray(P.lieux) ? P.lieux.length : 0;
    const opt = (id, icone, l, v, rouge) => `<button class="opt" id="${id}"><span class="ico">${icone}</span><span class="l${rouge ? " danger" : ""}">${esc(l)}</span><span class="v">${esc(v || "")}</span><span class="chev">${S.chev()}</span></button>`;
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav"><div class="titre-page"><h1>Réglages</h1></div>
      <div class="page">
        <div class="carte" style="display:flex;align-items:center;gap:14px"><div class="logo-c" style="width:56px;height:56px;border-radius:16px;background:${esc(P.couleur || "#16C172")};display:flex;align-items:center;justify-content:center;font-family:var(--logo);font-weight:800;font-size:26px;overflow:hidden;color:${clair(P.couleur) ? "#0A0A0A" : "#FFFFFF"}">${logoHTML(P)}</div>
          <div style="flex:1;min-width:0"><b style="display:block;font-size:17px">${esc(P.nom)}</b><span style="font-size:13px;color:#5B665F">${esc(nomMetier(P.metier))}${P.ville ? " · " + esc(P.ville) : ""}</span></div></div>
        <div class="carte menu"><div class="sect">CE QUE VOUS POUVEZ CHANGER</div>
          ${opt("r-mode", ic("chart-bar"), "Mode de fidélité", modePoints(P) ? "Points" : "Visites")}
          ${opt("r-prog", ic("target"), modePoints(P) ? "Points et cadeaux" : "Objectif et récompense", modePoints(P) ? `${paliersDe(P).length} cadeau${paliersDe(P).length > 1 ? "x" : ""}` : `${objectif(P)} ${unite(P)}`)}
          ${opt("r-anniv", ic("cake"), "Anniversaires", P.cadeauAnniv || "")}
          ${opt("r-parrain", ic("user-plus"), "Parrainage", !parrainPermis(P) ? "Pro" : P.parrainActif === true ? "activé" : "désactivé")}</div>
        ${enGroupe() ? `<div class="carte menu"><div class="sect">DESIGN DE LA CARTE</div>${opt("r-design-g", ic("palette"), "Logo, couleur, photo", nomCourt(P))}</div>` : ""}
        ${avecMagasins() ? `<div class="carte menu"><div class="sect">MAGASINS</div>${opt("r-mags", ic("building-store"), "Magasins", `${magActifs().length} actif${magActifs().length > 1 ? "s" : ""}`)}${opt("r-magtel", ic("map-pin"), "Magasin de ce téléphone", nomMag(magTel()) || "aucun")}</div>` : ""}
        <div class="carte menu"><div class="sect" style="display:flex;align-items:center;gap:6px">${ic("lock", 14)} DESIGN DE LA CARTE · NFC WORK</div>
          ${opt("r-design", ic("palette"), enGroupe() ? "Nom et règle de la carte" : "Logo, couleur, photo, nom", "")}
          ${opt("r-lieu", ic("map-pin"), "Adresses et liens", nbLieux ? `${nbLieux} lieu${nbLieux > 1 ? "x" : ""}` : "")}
          <div class="verrou-note">${ic("lock", 16)}<span>Contactez NFC WORK pour modifier le design, le nom, les adresses, la règle ou les liens de la carte.</span></div></div>
        <div class="carte menu"><div class="sect">L’ÉQUIPE</div>
          ${opt("r-equipe", ic("users"), "Employés et codes PIN", String(actifs().length))}
          ${opt("r-emp", ic("lock"), "Mode employé", "")}</div>
        <div class="carte menu"><div class="sect">COMPTE</div>
          ${NATIF && !vueAdmin ? opt("r-face", ic("face-id"), "Face ID", faceOk() ? "activé" : "désactivé") : ""}
          ${DANS_NAVIGATEUR() ? opt("r-inst", ic("device-mobile"), "Installer Kiffy sur ce téléphone", "") : ""}
          ${opt("r-plaque", ic("qrcode"), "Ma plaque Kiffy", P.plaque || "")}
          ${opt("r-lien", ic("link"), "Lien d’inscription des clients", "")}
          ${WHATSAPP ? opt("r-aide", ic("whatsapp"), "Aide NFC WORK (WhatsApp)", "") : ""}
          <button class="opt" id="r-dx" style="display:block;font-weight:700" ><span class="danger" style="font-size:15px">Se déconnecter</span></button></div>
        ${vueAdmin ? "" : `<button class="lien danger" id="r-suppr" style="align-self:center;font-weight:600;font-size:13px;padding:6px">Supprimer mon compte</button>`}
        <div class="petit"><a href="${SITE}/legal/kiffy/" target="_blank" rel="noopener" style="color:inherit">Confidentialité et données</a></div>
      </div>${nav("reglages")}</div>`;
    brancherAdmin();
    $("#r-design").onclick = () => designLecture();
    if ($("#r-design-g")) $("#r-design-g").onclick = () => designGroupe();
    if ($("#r-mags")) $("#r-mags").onclick = () => gererMagasins();
    if ($("#r-magtel")) $("#r-magtel").onclick = () => {
      const f = feuille(`<h2>Magasin de ce téléphone</h2><p class="muted" style="margin:0;font-size:13.5px">Les visites ajoutées par le gérant sur ce téléphone sont comptées pour ce magasin.</p>
        <div class="carte liste">${[{ id: "", nom: "Aucun" }, ...magActifs()].map(m => `<button class="ligne" data-mt="${esc(m.id)}"><span class="txt"><b>${esc(m.nom)}</b></span>${m.id === magTel() ? S.coche(20, "#16C172") : ""}</button>`).join("")}</div>
        <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      $$("[data-mt]", f).forEach(b => (b.onclick = () => { lsSet(cleMagTel(), b.dataset.mt || null); f.remove(); toast("Enregistré sur ce téléphone"); ecranReglages(true); }));
    };
    $("#r-prog").onclick = () => modePoints(P) ? aller("#/mode") : reglageProgramme();
    $("#r-mode").onclick = () => aller("#/mode");
    $("#r-anniv").onclick = () => aller("#/anniversaires");
    $("#r-parrain").onclick = () => aller("#/parrainage");
    $("#r-lieu").onclick = () => designLecture(true);
    if ($("#r-face")) $("#r-face").onclick = async () => {
      if (faceOk()) { if (await confirmer("Désactiver Face ID ?", "L’espace du gérant s’ouvrira avec le code du gérant.", "Désactiver")) { lsSet(cleFace(), null); lsSet(cleFace() + "-non", "1"); toast("Face ID désactivé"); ecranReglages(true); } }
      else if (await proposerFaceId(true)) ecranReglages(true);
    };
    $("#r-equipe").onclick = () => aller("#/equipe");
    if ($("#r-inst")) $("#r-inst").onclick = () => { location.href = "installer.html"; };
    $("#r-emp").onclick = () => actifs().some(e => pins[e.id]) ? verrouiller() : toast("Ajoutez d’abord un employé avec son code.", true);
    const plaque = P.plaque || "";
    $("#r-plaque").onclick = () => feuille(`<h2>Ma plaque Kiffy</h2><p class="muted" style="margin:0;font-size:14px">${plaque ? `Votre plaque : <b>${esc(plaque)}</b>. Les clients la scannent ou l’approchent pour créer leur carte.` : "Aucune plaque liée pour l’instant. NFC WORK la lie à votre commerce lors de l’installation."}</p><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $("#r-lien").onclick = () => {
      const l = lienCarte(P);
      const f = feuille(`<h2>Lien d’inscription</h2><p class="muted" style="margin:0;font-size:14px">Les clients ouvrent ce lien pour créer leur carte :</p><div class="modele" style="word-break:break-all">${esc(l)}</div><button class="btn-noir moyen" id="cp">Copier le lien</button><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      $("#cp", f).onclick = () => navigator.clipboard.writeText(l).then(() => toast("Lien copié"), () => toast(l));
    };
    if ($("#r-aide")) $("#r-aide").onclick = () => window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Bonjour NFC WORK, j’ai besoin d’aide pour Kiffy (${P.nom}).`)}`, "_blank", "noopener");
    if ($("#r-suppr")) $("#r-suppr").onclick = async () => {
      if (!(await pinGerant())) return;
      if (!(await confirmer("Supprimer le compte du commerce ?", "Votre accès Kiffy est supprimé tout de suite et le commerce est mis en pause. NFC WORK efface ensuite ses données (voir nfcwork.ma/legal/kiffy). Impossible d’annuler.", "Supprimer définitivement", true))) return;
      try { await appel("kiffySupprimerCompte", {}); ssSet(cleSession(P.id), null); toast("Compte supprimé", true); if (ID) await ID.effacer().catch(() => {}); await auth.signOut().catch(() => {}); } catch (e) { erreur(e); }
    };
    $("#r-dx").onclick = async () => { if (await confirmer("Se déconnecter ?", "Il faudra retaper l’e-mail et le mot de passe du commerce sur ce téléphone.", "Se déconnecter", true)) { if (vueAdmin) { $("#quitte-vue") && $("#quitte-vue").click(); return; } seDeconnecter(true); } };
  }
  // le design de la carte est réservé à NFC WORK : le gérant le voit, sans pouvoir le changer
  function designLecture(lieux) {
    const nbL = Array.isArray(P.lieux) ? P.lieux.length : 0, fond = P.fondMetier === "unie" ? "" : photoMetier(P.fondMetier || P.metier);
    const kv = (l, v) => `<div class="kv"><span class="muted">${esc(l)}</span><b style="text-align:right">${v}</b></div>`;
    const f = feuille(`<h2>${lieux ? "Adresses et liens" : "Design de la carte"}</h2>
      ${lieux ? "" : `<div class="apercu" style="background:${esc(P.couleur || "#16C172")}"><div class="h"><span class="lg">${logoHTML(P)}</span><span class="nm" style="color:${clair(P.couleur) ? "#0A0A0A" : "#FFFFFF"}">${esc(P.nom)}</span></div><div class="bd">${fond ? `<img src="${esc(fond)}" alt="">` : ""}<div class="voile" style="background:${esc(P.couleur || "#16C172")};opacity:${fond ? .55 : 0}"></div></div></div>`}
      <div class="carte" style="display:flex;flex-direction:column;gap:8px">
        ${lieux ? kv("Adresses", nbL ? `${nbL} enregistrée${nbL > 1 ? "s" : ""}` : "aucune") + kv("Texte près du commerce", esc(P.lieuTexte || "par défaut")) + kv("Lien avis Google", P.lienAvis ? "activé" : "non")
          : kv("Nom affiché", esc(P.nom)) + kv("Métier", esc(nomMetier(P.metier))) + kv("Couleur", `<span style="display:inline-block;width:14px;height:14px;border-radius:7px;background:${esc(P.couleur || "#16C172")};vertical-align:-2px"></span> ${esc(P.couleur || "#16C172")}`) + kv("Règle", `${P.type === "montant" ? "points selon le montant" : "1 tampon par visite"} · ${esc(unite(P))}`)}
      </div>
      <div class="verrou-note">${ic("lock", 16)}<span>Réservé à NFC WORK. Contactez NFC WORK pour modifier ${lieux ? "les adresses et les liens" : "le logo, la couleur, la photo, le nom ou la règle"}.</span></div>
      ${vueAdmin ? `<button class="btn-noir moyen" id="dl-adm">${ic("palette", 18)} Modifier (NFC WORK)</button>` : WHATSAPP ? `<a class="btn-vert" href="https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Bonjour NFC WORK, je voudrais modifier ${lieux ? "les adresses / liens" : "le design"} de ma carte Kiffy (${P.nom}).`)}" target="_blank" rel="noopener">${ic("whatsapp", 20)} Contacter NFC WORK</a>` : ""}
      <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    if ($("#dl-adm", f)) $("#dl-adm", f).onclick = () => { const pid = P.id; f.remove(); $("#quitte-vue") && $("#quitte-vue").click(); setTimeout(() => aller("#/admin/modifier/" + encodeURIComponent(pid)), 50); };
  }
  // 🏬 magasins du commerce : ajouter, renommer, désactiver (jamais supprimer : les statistiques restent)
  function gererMagasins() {
    const L = magasins().map(m => ({ ...m }));
    const dessiner = f => { $("#mg-l", f).innerHTML = L.length ? L.map((m, i) => `<div class="ligne"><span class="txt"><b style="${m.actif === false ? "opacity:.5" : ""}">${esc(m.nom)}</b><span>${m.actif === false ? "désactivé" : "actif"}</span></span>
      <button class="lien" data-mr="${i}">Renommer</button><button class="lien${m.actif === false ? "" : " danger"}" data-ma="${i}">${m.actif === false ? "Réactiver" : "Désactiver"}</button></div>`).join("") : `<div class="vide" style="padding:8px 0">Aucun magasin.</div>`;
      $$("[data-mr]", f).forEach(b => (b.onclick = async () => { const m = L[+b.dataset.mr], n = await demander("Renommer le magasin", m.nom); if (!n) return; m.nom = n; await enreg(f); }));
      $$("[data-ma]", f).forEach(b => (b.onclick = async () => { const m = L[+b.dataset.ma]; m.actif = m.actif === false; await enreg(f); })); };
    const enreg = async f => {
      try { await appel("kiffyReglages", { pid: P.id, champs: { magasins: L } }); P.magasins = L.map(m => ({ ...m })); toast("Magasins enregistrés"); dessiner(f); }
      catch (e) { erreur(e); L.splice(0, L.length, ...magasins().map(m => ({ ...m }))); dessiner(f); }
    };
    const f = feuille(`<h2>Magasins · ${esc(nomCourt(P))}</h2><div class="carte liste" id="mg-l"></div>
      <div style="display:flex;gap:8px"><input id="mg-n" class="champ-libre" maxlength="40" placeholder="Nouveau magasin" style="flex:1;min-width:0"><button class="btn-noir" id="mg-add" style="width:auto;padding:12px 16px">Ajouter</button></div>
      <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`, { surFermer: () => route() });
    dessiner(f);
    $("#mg-add", f).onclick = async () => {
      const n = $("#mg-n", f).value.trim(); if (!n) return;
      let id = slugify(n).slice(0, 24) || "magasin"; for (let i = 2; L.some(m => m.id === id); i++) id = slugify(n).slice(0, 22) + "-" + i;
      L.push({ id, nom: n.slice(0, 40), actif: true }); $("#mg-n", f).value = ""; await enreg(f);
    };
  }
  const demander = (titre, v) => new Promise(ok => {
    const f = feuille(`<h2>${esc(titre)}</h2><label class="champ">Nom<input id="dq" maxlength="40" value="${esc(v || "")}"></label><button class="btn-noir moyen" id="dq-ok">Enregistrer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`, { surFermer: () => ok("") });
    setTimeout(() => $("#dq", f).focus(), 50);
    $("#dq-ok", f).onclick = () => { const x = $("#dq", f).value.trim(); f.remove(); ok(x); };
  });
  // 🎨 la Propriétaire d'un groupe règle le design de chaque carte : logo, couleur, photo (Apple et Google Wallet suivent)
  async function designGroupe() {
    if (!(await pinGerant())) return;
    const fd = await db.doc("fidFonds/" + P.id).get().catch(() => null), perso0 = fd && fd.exists && fd.data().png ? fd.data() : null;
    const s0 = { couleur: P.couleur || "#16C172", logoData: logoSrc(P), logoPng: P.logoPng || "", fond: P.fondMetier || "", perso: perso0 ? { png: perso0.png, jpg: perso0.jpg || "", deja: true } : null };
    const s1 = JSON.parse(JSON.stringify(s0));
    const metiersPhoto = [...new Set([P.metier, "patisserie", "cafe", "the", "glacier", "resto", "vetement", "parfumerie", "beaute"])].filter(k => k && METIERS[k] && AVEC_PHOTO(k)).slice(0, 7);
    const palette = COULEURS.some(c => c.toLowerCase() === s0.couleur.toLowerCase()) ? COULEURS : [s0.couleur, ...COULEURS.slice(0, 17)];
    const f = feuille(`<h2>Design · ${esc(nomCourt(P))}</h2>
      <div class="apercu" id="dg-ap"></div>
      <div class="carte" style="display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;align-items:center;gap:12px"><label class="logo-btn" id="dg-lg" style="display:flex;align-items:center;justify-content:center;cursor:pointer"></label><span class="muted" style="font-size:13px">Touchez pour changer le logo</span></div>
        <div><div class="muted" style="font-size:13px;font-weight:600;margin-bottom:8px">Couleur</div><div class="couleurs" id="dg-c">${palette.map(c => `<button type="button" data-c="${esc(c)}" style="background:${esc(c)}" aria-label="Couleur ${esc(c)}"></button>`).join("")}</div></div>
        <div><div class="muted" style="font-size:13px;font-weight:600;margin-bottom:8px">Photo de la carte</div><div class="grille3" id="dg-p">
          <button type="button" data-f="perso" class="photo-choix" id="dg-perso"><span>Ma photo</span></button>
          <button type="button" data-f="unie" class="photo-choix"><span style="color:var(--noir);text-shadow:none">Couleur unie</span></button>
          ${metiersPhoto.map(k => `<button type="button" data-f="${k}" class="photo-choix"><img src="${vignetteMetier(k)}" alt=""><span>${esc(nomMetier(k))}</span></button>`).join("")}</div>
          <input type="file" accept="image/*" id="dg-pf" hidden></div>
      </div>
      <p class="err" id="dg-e"></p><button class="btn-noir moyen" id="dg-ok">Enregistrer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
    const majAp = () => {
      const col = s1.couleur, ink = clair(col) ? "#0A0A0A" : "#FFFFFF", photo = s1.perso ? s1.perso.png : s1.fond && s1.fond !== "unie" ? photoMetier(s1.fond) : "";
      $("#dg-ap", f).style.background = col;
      $("#dg-ap", f).innerHTML = `<div class="h"><span class="lg">${s1.logoData ? `<img src="${esc(s1.logoData)}" alt="">` : esc(initiale(P.nom))}</span><span class="nm" style="color:${ink}">${esc(P.nom)}</span></div>${photo ? `<div class="bd" style="background-image:url('${photo}');background-size:cover;background-position:center;height:92px;border-radius:12px;margin-top:10px"></div>` : `<div style="height:92px"></div>`}`;
      $("#dg-lg", f).innerHTML = (s1.logoData ? `<img src="${esc(s1.logoData)}" alt="">` : "+ Logo") + `<input type="file" accept="image/*" id="dg-lf" hidden>`;
      $("#dg-lf", f).onchange = surLogo;
      $$("[data-c]", f).forEach(b => b.classList.toggle("on", b.dataset.c.toLowerCase() === col.toLowerCase()));
      $("#dg-perso", f).innerHTML = (s1.perso ? `<img src="${esc(s1.perso.jpg || s1.perso.png)}" alt="">` : "") + `<span${s1.perso ? "" : ' style="color:var(--noir);text-shadow:none"'}>${s1.perso ? "Ma photo ✓" : "+ Ma photo"}</span>`;
      $$("[data-f]", f).forEach(b => b.classList.toggle("on", b.dataset.f === (s1.perso ? "perso" : s1.fond || "unie")));
    };
    const surLogo = async e => { const fi = e.target.files[0]; if (!fi) return; try { const r = await lireLogo(fi); s1.logoData = r.data; s1.logoPng = r.png; majAp(); } catch (x) { toast("Image illisible : essayez une capture d’écran du logo.", true); } };
    $$("[data-c]", f).forEach(b => (b.onclick = () => { s1.couleur = b.dataset.c; majAp(); }));
    $$("[data-f]", f).forEach(b => (b.onclick = () => { if (b.dataset.f === "perso") { $("#dg-pf", f).click(); return; } s1.perso = null; s1.fond = b.dataset.f; majAp(); }));
    $("#dg-pf", f).onchange = async e => { const fi = e.target.files[0]; if (!fi) return; try { const r = await lireFond(fi); s1.perso = { png: r.png, jpg: r.jpg }; majAp(); } catch (x) { toast("Photo illisible ou trop lourde.", true); } };
    majAp();
    $("#dg-ok", f).onclick = async () => {
      const champs = {};
      if (s1.couleur !== s0.couleur) champs.couleur = s1.couleur;
      if (s1.logoData !== s0.logoData) { champs.logoData = s1.logoData; champs.logoPng = s1.logoPng; }
      if (s1.perso && !s1.perso.deja) champs.fondPerso = { png: s1.perso.png, jpg: s1.perso.jpg };
      else if (!s1.perso) { if (s0.perso) champs.fondPerso = null; if (s1.fond !== s0.fond || s0.perso) champs.fondMetier = s1.fond === "unie" ? "unie" : s1.fond; }
      if (!Object.keys(champs).length) { f.remove(); return; }
      const b = $("#dg-ok", f); b.disabled = true; b.textContent = "Enregistrement…";
      try { await appel("kiffyDesign", { pid: P.id, champs }); f.remove(); toast("Design enregistré : les cartes Wallet se mettent à jour", true); }
      catch (e) { $("#dg-e", f).textContent = (e && e.message) || "Enregistrement impossible."; b.disabled = false; b.textContent = "Enregistrer"; }
    };
  }
  function reglageProgramme() {
    const f = feuille(`<h2>Objectif et récompense</h2>
      <label class="champ">Objectif (${P.type === "montant" ? "points" : "nombre de visites"})<input id="po" type="number" inputmode="numeric" min="1" max="1000" value="${objectif(P)}"></label>
      <label class="champ">Récompense<input id="pr" maxlength="80" value="${esc(P.recompense || "")}"></label>
      <div class="muted" style="font-size:12.5px">Unité : ${esc(unite(P))} (règle fixée par NFC WORK). Les cartes de vos clients se mettent à jour toutes seules.</div>
      <button class="btn-noir moyen" id="p-ok">Enregistrer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
    $("#p-ok", f).onclick = async () => {
      try { await appel("kiffyReglages", { pid: P.id, champs: { objectif: parseInt($("#po", f).value, 10), recompense: $("#pr", f).value } }); f.remove(); toast("Enregistré"); } catch (e) { erreur(e); }
    };
  }
  // photo du commerce → 750×246 PNG (le Worker Wallet la lit sans librairie)
  // photo personnalisée : recadrée au centre en 1125 × 369 (JPEG < 1 Mo, la version HD) + 750 × 246 en PNG (lu par le Worker Wallet) ;
  // les deux tiennent dans un seul document Firestore (< 1 Mo)
  function lireFond(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier), img = new Image();
      img.onload = () => {
        const toile = (W, H, src, flou) => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
          const k = Math.max(W / sw, H / sh), w = sw * k, h = sh * k; g.imageSmoothingQuality = "high"; if (flou) g.filter = `blur(${flou}px)`; g.drawImage(src, (W - w) / 2, (H - h) / 2, w, h); return c; };
        const hd = toile(1125, 369, img);
        let q = 0.86, jpg = hd.toDataURL("image/jpeg", q);
        while (jpg.length > 280000 && q > 0.45) { q -= 0.08; jpg = hd.toDataURL("image/jpeg", q); }
        let png = "";
        for (const flou of [0.6, 1.6, 3]) { png = toile(750, 246, hd, flou).toDataURL("image/png"); if (png.length <= 700000) break; }
        URL.revokeObjectURL(url);
        png.length + jpg.length > 1000000 ? ko(new Error("trop lourde")) : ok({ png, jpg });
      };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("illisible")); };
      img.src = url;
    });
  }
  function lireLogo(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier), img = new Image();
      img.onload = () => {
        const n = 256, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d");
        const k = Math.min(n / img.naturalWidth, n / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
        g.fillStyle = "#fff"; g.fillRect(0, 0, n, n); g.drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
        const px = g.getImageData(0, 0, n, n).data; let r = 0, gg = 0, b = 0, t = 0;
        for (let q = 0; q < px.length; q += 16) { const R = px[q], G = px[q + 1], B = px[q + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B); if (mx < 40 || mn > 215 || mx - mn < 40) continue; const wgt = mx - mn; r += R * wgt; gg += G * wgt; b += B * wgt; t += wgt; }
        const hex = t ? "#" + [r, gg, b].map(v => Math.round(v / t).toString(16).padStart(2, "0")).join("") : "";
        let data = c.toDataURL("image/webp", 0.85); if (!data.startsWith("data:image/webp")) data = c.toDataURL("image/jpeg", 0.85);
        const cp = document.createElement("canvas"); cp.width = cp.height = 160; cp.getContext("2d").drawImage(c, 0, 0, 160, 160);
        URL.revokeObjectURL(url); ok({ data, png: cp.toDataURL("image/png"), couleur: hex });
      };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("illisible")); };
      img.src = url;
    });
  }

  /* ================= MODE DE FIDÉLITÉ : VISITES OU POINTS ================= */
  // Visites : 1 tampon par visite. Points (pack Pro) : montant saisi au scan, points calculés, paliers de cadeaux.
  // Changer de mode quand le commerce a des clients demande une confirmation ; les cartes gardent leur solde.
  let MO = null;
  function ecranMode() {
    const pro = packDe(P) === "pro", deja = modePoints(P);
    if (!MO || MO.pid !== P.id) MO = { pid: P.id, type: deja ? "montant" : "visites", dhParPoint: regPts(P, "dhParPoint", 10), minMontant: regPts(P, "minMontant", 0),
      plafondCommande: regPts(P, "plafondCommande", 5000), plafondJour: regPts(P, "plafondJour", 5000), annivPoints: regPts(P, "annivPoints", 0),
      paliers: deja ? paliersDe(P).map(x => ({ ...x })) : [{ points: 100, cadeau: P.recompense || "1 cadeau offert" }, { points: 200, cadeau: "" }] };
    const champ = (id, l, v, aide) => `<label class="champ">${esc(l)}<input id="${id}" type="number" inputmode="numeric" min="0" value="${esc(v)}">${aide ? `<span class="muted" style="font-size:12px;font-weight:500">${aide}</span>` : ""}</label>`;
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/reglages" aria-label="Retour">${S.retour()}</a><span class="t">Mode de fidélité</span></div>
      <div class="page">
        <div class="carte" style="display:flex;flex-direction:column;gap:10px">
          <div class="seg" role="radiogroup" aria-label="Mode"><button data-mo="visites" class="${MO.type === "visites" ? "on" : ""}">Visites</button>
            <button data-mo="montant" class="${MO.type === "montant" ? "on" : ""}" ${pro || deja ? "" : "disabled"}>${pro || deja ? "" : ic("lock", 14) + " "}Points</button></div>
          <div class="muted" style="font-size:13px">${MO.type === "visites" ? "1 tampon par visite, le cadeau après un nombre de visites." : "Vous saisissez le montant de la commande au scan : les points sont calculés tout seuls."}</div>
          ${pro || deja ? "" : `<div class="verrou-note">${ic("lock", 16)}<span>Le mode Points est disponible avec le pack Pro. Contactez NFC WORK pour passer au Pro.</span></div>`}</div>
        ${MO.type === "visites" ? `<div class="carte" style="display:flex;flex-direction:column;gap:8px"><div class="kv"><span>Cadeau</span><b>${esc(P.recompense || "")}</b></div><div class="kv"><span>Après</span><b>${objectif(P)} ${esc(unite(P))}</b></div>
            ${deja ? "" : `<button class="btn-clair" id="mo-obj" style="padding:10px">Modifier l’objectif et la récompense</button>`}</div>` : `
        <div class="carte" style="display:flex;flex-direction:column;gap:12px"><h3>Calcul des points</h3>
          ${champ("mo-dh", "1 point pour (DH)", MO.dhParPoint, "Arrondi vers le bas : 239 DH = 23 points avec 10 DH.")}
          ${champ("mo-min", "Montant minimum d’une commande (DH)", MO.minMontant, "0 = pas de minimum.")}
          ${champ("mo-pc", "Plafond par commande (DH)", MO.plafondCommande, "Contre les erreurs de saisie.")}
          ${champ("mo-pj", "Plafond par jour et par client (DH)", MO.plafondJour, "")}</div>
        <div class="carte" style="display:flex;flex-direction:column;gap:10px"><h3>Cadeaux (paliers)</h3>
          ${MO.paliers.map((x, i) => `<div style="display:flex;gap:8px;align-items:center"><input data-pp="${i}" type="number" inputmode="numeric" min="1" value="${esc(x.points)}" aria-label="Points" style="width:92px;border:1px solid var(--bord);border-radius:12px;padding:11px;font-size:16px">
            <input data-pc="${i}" maxlength="80" value="${esc(x.cadeau)}" placeholder="Cadeau" aria-label="Cadeau" style="flex:1;min-width:0;border:1px solid var(--bord);border-radius:12px;padding:11px;font-size:16px">
            ${MO.paliers.length > 1 ? `<button class="lien danger" data-px="${i}" aria-label="Retirer ce palier">✕</button>` : ""}</div>`).join("")}
          ${MO.paliers.length < 6 ? `<button class="lien" id="mo-add" style="align-self:flex-start">+ Ajouter un palier</button>` : ""}
          <div class="muted" style="font-size:12.5px">Ex. 100 points = livraison offerte, 200 points = un menu. Le client voit « Encore 27 points pour votre cadeau » dans son Wallet.</div></div>
        <div class="carte" style="display:flex;flex-direction:column;gap:10px"><h3>Bonus</h3>
          ${champ("mo-anniv", "Anniversaire (points offerts le jour J)", MO.annivPoints, "0 = pas de bonus.")}
          <div class="muted" style="font-size:12.5px">Parrainage : les récompenses se règlent dans Réglages → Parrainage (en points).</div></div>`}
        <button class="btn-noir moyen" id="mo-ok">Enregistrer</button>
      </div>${nav("reglages")}</div>`;
    brancherAdmin();
    const lire = () => { if (MO.type !== "montant") return; [["mo-dh", "dhParPoint"], ["mo-min", "minMontant"], ["mo-pc", "plafondCommande"], ["mo-pj", "plafondJour"], ["mo-anniv", "annivPoints"]].forEach(([id, k]) => { if ($("#" + id)) MO[k] = parseInt($("#" + id).value, 10) || 0; });
      $$("[data-pp]").forEach(e => { MO.paliers[+e.dataset.pp].points = parseInt(e.value, 10) || 0; }); $$("[data-pc]").forEach(e => { MO.paliers[+e.dataset.pc].cadeau = e.value; }); };
    $$("[data-mo]").forEach(b => (b.onclick = () => { if (b.disabled) return; lire(); MO.type = b.dataset.mo; ecranMode(); }));
    if ($("#mo-obj")) $("#mo-obj").onclick = () => reglageProgramme();
    if ($("#mo-add")) $("#mo-add").onclick = () => { lire(); const d = MO.paliers[MO.paliers.length - 1]; MO.paliers.push({ points: (d ? d.points : 0) + 100, cadeau: "" }); ecranMode(); };
    $$("[data-px]").forEach(b => (b.onclick = () => { lire(); MO.paliers.splice(+b.dataset.px, 1); ecranMode(); }));
    $("#mo-ok").onclick = async () => {
      lire();
      if (!(await pinGerant())) return;
      const change = MO.type !== (deja ? "montant" : "visites"), champs = {};
      if (change) champs.type = MO.type;
      if (MO.type === "montant") {
        const l = MO.paliers.filter(x => x.points > 0 || String(x.cadeau).trim());
        if (!l.length || l.some(x => !(x.points > 0) || !String(x.cadeau).trim())) { toast("Chaque palier a un nombre de points et un cadeau.", true); return; }
        Object.assign(champs, { dhParPoint: MO.dhParPoint, minMontant: MO.minMontant, plafondCommande: MO.plafondCommande, plafondJour: MO.plafondJour, annivPoints: MO.annivPoints, paliers: l.map(x => ({ points: x.points, cadeau: String(x.cadeau).trim() })) });
      }
      if (!Object.keys(champs).length) { toast("Rien à enregistrer."); return; }
      if (change && cartes.length) {
        const ex = cartes.find(x => (x.points || 0) > 0), v = ex ? ex.points : 7;
        const ok = await confirmer(MO.type === "montant" ? "Passer en mode Points ?" : "Revenir au mode Visites ?",
          MO.type === "montant" ? `Vos ${cartes.length} clients gardent leur solde : ${v} visite${v > 1 ? "s" : ""} devien${v > 1 ? "nent" : "t"} ${v} point${v > 1 ? "s" : ""}. Leurs cartes Wallet se mettent à jour toutes seules.`
            : `Vos ${cartes.length} clients gardent leur solde : leurs points deviennent des visites. Leurs cartes Wallet se mettent à jour toutes seules.`, "Oui, changer");
        if (!ok) return;
        champs.confirmer = true;
      }
      try { await appel("kiffyReglages", { pid: P.id, champs }); toast(change ? (MO.type === "montant" ? "Mode Points activé" : "Mode Visites activé") : "Enregistré", true); MO = null; aller("#/reglages"); } catch (e) { erreur(e); }
    };
  }

  /* ================= PARRAINAGE ================= */
  // réglages par commerce (désactivé par défaut) + liste des parrainages (Cloud Function kiffyParrainage, la collection est fermée)
  const nbTampons = (p, n) => `${n} ${p.type === "montant" ? "point" : "tampon"}${n > 1 ? "s" : ""}`;
  const reglesParrain = p => { const n = (v, d, a, b) => { const x = parseInt(v, 10); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
    return { actif: p.parrainActif === true && parrainPermis(p), tampons: n(p.parrainTampons, 1, 1, modePoints(p) ? 10000 : 20), bonus: n(p.parrainBonus, 0, 0, modePoints(p) ? 10000 : 20), plafond: n(p.parrainPlafond, 5, 1, 100) }; };
  let parrainages = null, parrainagesPid = "";
  async function ecranParrainage(rafraichi) {
    const R = reglesParrain(P), dateC = t => t ? new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "";
    if (parrainagesPid !== P.id) { parrainages = null; parrainagesPid = P.id; }
    const ligneP = x => `<a class="ligne" href="#/client/${esc(x.filleulCid)}"><span class="av">${esc(initiale(x.filleul))}</span><span class="txt"><b>${esc(prenom(x.parrain))} → ${esc(prenom(x.filleul))}</b>
      <span>${x.statut === "valide" ? `Validé le ${esc(dateC(x.valideLe))}${x.tampons ? ` · +${x.tampons} au parrain` : ""}${x.bonus ? ` · +${x.bonus} au filleul` : ""}${x.motif ? ` · ${esc(x.motif)}` : ""}` : x.statut === "annule" ? `Annulé · ${esc(x.motif || "")}` : `Inscrit le ${esc(dateC(x.creeLe))} · attend sa 1re visite`}</span></span>
      <span class="tag ${x.statut === "valide" ? "menthe" : x.statut === "annule" ? "rouge" : "jaune"}">${x.statut === "valide" ? "Validé" : x.statut === "annule" ? "Annulé" : "En attente"}</span></a>`;
    const L = parrainages || [], att = L.filter(x => x.statut === "en_attente"), val = L.filter(x => x.statut !== "en_attente");
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/reglages" aria-label="Retour">${S.retour()}</a><span class="t">Parrainage</span>${ic("user-plus", 20)}</div>
      <div class="page">
        <div class="carte" style="display:flex;flex-direction:column;gap:10px">
          ${parrainPermis(P) ? `<div class="kv"><b style="font-size:15px">Parrainage ${R.actif ? "activé" : "désactivé"}</b><button class="inter${R.actif ? " on" : ""}" id="pa-on" aria-label="Activer le parrainage"></button></div>`
            : `<div class="kv"><b style="font-size:15px;display:flex;align-items:center;gap:6px">${ic("lock", 16)} Parrainage</b><span class="tag noir">Pro</span></div>
            <div class="verrou-note">${ic("lock", 16)}<span>${P.parrainAcces === "bloque" && packDe(P) === "pro" ? "Parrainage désactivé par NFC WORK. Contactez NFC WORK." : "Disponible avec le pack Pro. Contactez NFC WORK pour passer au Pro."}</span></div>`}
          <div class="kv"><span class="muted">Cartes de ce commerce</span><b>${cartes.length}</b></div>
          <div class="muted" style="font-size:13px">Chaque client reçoit son lien dans sa carte Wallet. Quand un ami crée sa carte avec ce lien, le parrain gagne ses ${esc(P.type === "montant" ? "points" : "tampons")} à la <b>1re visite</b> de l’ami (validée par vous).</div></div>
        <div class="carte" style="display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;justify-content:space-between;align-items:center"><h3>Récompenses</h3>${parrainPermis(P) ? '<button class="lien" id="pa-mod">Modifier</button>' : ""}</div>
          <div class="kv"><span>Offert au parrain</span><b>${esc(nbTampons(P, R.tampons))}</b></div>
          <div class="kv"><span>Bonus pour le filleul</span><b>${R.bonus ? esc(nbTampons(P, R.bonus)) : "aucun"}</b></div>
          <div class="kv"><span>Plafond par parrain et par mois</span><b>${R.plafond}</b></div></div>
        <div class="carte liste" style="padding-bottom:8px">
          ${parrainages === null ? `<div class="vide">Chargement…</div>` : !L.length ? `<div class="vide">Aucun parrainage pour l’instant.</div>`
            : `<div class="sect">EN ATTENTE (${att.length})</div>${att.length ? att.map(ligneP).join("") : `<div class="vide" style="padding:8px 0">Aucun.</div>`}
               <div class="sect">VALIDÉS (${val.length})</div>${val.length ? val.map(ligneP).join("") : `<div class="vide" style="padding:8px 0">Aucun.</div>`}`}</div>
        <div class="petit">Un client ne peut pas se parrainer lui-même, un ami n’est parrainé qu’une fois, et seulement s’il n’avait pas de carte ici.</div>
      </div>${nav("reglages")}</div>`;
    brancherAdmin();
    if ($("#pa-on")) $("#pa-on").onclick = async () => {
      if (!(await pinGerant())) return;
      try { await appel("kiffyReglages", { pid: P.id, champs: { parrainActif: !R.actif } }); toast(!R.actif ? "Parrainage activé : les cartes Wallet se mettent à jour" : "Parrainage désactivé", true); } catch (e) { erreur(e); }
    };
    if ($("#pa-mod")) $("#pa-mod").onclick = async () => {
      if (!parrainPermis(P)) { toast("Disponible avec le pack Pro.", true); return; }
      if (!(await pinGerant())) return;
      const u = P.type === "montant" ? "points" : "tampons";
      const f = feuille(`<h2>Récompenses du parrainage</h2>
        <label class="champ">${u.charAt(0).toUpperCase() + u.slice(1)} offerts au parrain<input id="pa-t" type="number" inputmode="numeric" min="1" max="${modePoints(P) ? 10000 : 20}" value="${R.tampons}"></label>
        <label class="champ">Bonus pour le filleul (à sa 1re visite, 0 = aucun)<input id="pa-b" type="number" inputmode="numeric" min="0" max="${modePoints(P) ? 10000 : 20}" value="${R.bonus}"></label>
        <label class="champ">Plafond de parrainages récompensés, par parrain et par mois<input id="pa-p" type="number" inputmode="numeric" min="1" max="100" value="${R.plafond}"></label>
        <button class="btn-noir moyen" id="pa-ok">Enregistrer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $("#pa-ok", f).onclick = async () => {
        try { await appel("kiffyReglages", { pid: P.id, champs: { parrainTampons: parseInt($("#pa-t", f).value, 10), parrainBonus: parseInt($("#pa-b", f).value, 10), parrainPlafond: parseInt($("#pa-p", f).value, 10) } }); f.remove(); toast("Enregistré"); } catch (e) { erreur(e); }
      };
    };
    if (rafraichi && parrainages !== null) return;
    try { const r = await appel("kiffyParrainage", { action: "liste", pid: P.id }); if (parrainagesPid !== P.id) return; parrainages = r.parrainages || []; }
    catch (e) { console.warn("parrainages", e); if (parrainages === null) parrainages = []; }
    if (/^#\/parrainage/.test(location.hash)) ecranParrainage(true);
  }

  /* ================= ÉQUIPE ================= */
  function ecranEquipe() {
    const L = [...employes].sort((a, b) => (b.actif !== false) - (a.actif !== false) || String(a.nom).localeCompare(String(b.nom)));
    app.innerHTML = `${bandeauAdmin()}<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/reglages" aria-label="Retour">${S.retour()}</a><span class="t">Employés et codes PIN</span></div>
      <div class="page">
        <div class="carte menu"><button class="opt" id="e-ger"><span class="ico">${ic("key")}</span><span class="l">Code du gérant</span><span class="v">${pins.gerant ? "défini" : "à créer"}</span><span class="chev">${S.chev()}</span></button></div>
        <div class="carte liste">${L.length ? L.map(e => `<div class="ligne"><span class="av" style="${e.actif === false ? "opacity:.45" : ""}">${esc(initiale(e.nom))}</span><span class="txt"><b>${esc(e.nom)}</b><span>${e.actif === false ? "désactivé" : pins[e.id] ? "code défini" : "pas de code"}${avecMagasins() ? ` · ${esc(nomMag(e.magasin) || "sans magasin")}` : ""}${e.m && e.m[moisCle()] ? ` · ${e.m[moisCle()]} visite${e.m[moisCle()] > 1 ? "s" : ""} ce mois` : ""}</span></span>${e.actif === false ? `<button class="lien" data-r="${esc(e.id)}">Réactiver</button>` : `<button class="lien" data-p="${esc(e.id)}">${pins[e.id] ? "Changer le code" : "Donner un code"}</button>`}</div>`).join("") : `<div class="vide">Aucun employé. Ajoutez-en un : il aura son propre code et ne pourra que scanner.</div>`}</div>
        <button class="btn-noir moyen" id="e-add">${ic("user-plus", 20)} Ajouter un employé</button>
        <div class="petit">${avecMagasins() ? "Un employé ne voit que le scan de son commerce : ajouter une visite, valider un cadeau, annuler sa dernière opération (10 min) et écrire à la Propriétaire. Pas de statistiques, de réglages ni de liste de clients." : "Un employé ne voit que le scan : pas de liste de clients, pas de téléphones, pas de messages ni de réglages."}</div>
      </div>${nav("reglages")}</div>`;
    brancherAdmin();
    $("#e-ger").onclick = () => nouveauCode("gerant", "le gérant");
    $$("[data-p]").forEach(b => (b.onclick = () => { const e = employes.find(x => x.id === b.dataset.p); gererEmploye(e); }));
    $$("[data-r]").forEach(b => (b.onclick = async () => { try { await db.doc("fidEmployes/" + b.dataset.r).update({ actif: true }); toast("Employé réactivé"); } catch (e) { erreur(e); } }));
    $("#e-add").onclick = () => {
      const M = enGroupe() ? magActifs() : [];
      const f = feuille(`<h2>Nouvel employé${avecMagasins() ? " · " + esc(nomCourt(P)) : ""}</h2><label class="champ">Prénom<input id="en" maxlength="40" placeholder="Karim"></label>
        ${M.length ? `<label class="champ">Magasin<select id="em">${M.map(m => `<option value="${esc(m.id)}"${m.id === magTel() ? " selected" : ""}>${esc(m.nom)}</option>`).join("")}</select></label>` : avecMagasins() ? `<p class="err" style="margin:0">Ajoutez d’abord un magasin (Réglages → Magasins).</p>` : ""}<button class="btn-noir moyen" id="en-ok">Ajouter puis choisir son code</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      setTimeout(() => $("#en", f).focus(), 50);
      $("#en-ok", f).onclick = async () => {
        const nom = $("#en", f).value.trim(); if (!nom) return;
        const mag = $("#em", f) ? $("#em", f).value : "";
        if (avecMagasins() && !mag) { toast("Choisissez le magasin de l’employé."); return; }
        try {
          const ref = db.collection("fidEmployes").doc(rid(14));
          await ref.set({ pid: P.id, ownerEmail: P.ownerEmail, nom, m: {}, actif: true, lastAt: TS.fromMillis(0), createdAt: FV.serverTimestamp(), ...(mag ? { magasin: mag } : {}) });
          f.remove(); nouveauCode(ref.id, nom);
        } catch (e) { erreur(e); }
      };
    };
  }
  function gererEmploye(e) {
    const f = feuille(`<h2>${esc(e.nom)}</h2><button class="btn-noir moyen" id="g-c">${pins[e.id] ? "Changer son code" : "Donner un code"}</button>${pins[e.id] ? `<button class="btn-clair" id="g-x" style="padding:12px">Retirer son code</button>` : ""}${enGroupe() && magActifs().length ? `<button class="btn-clair" id="g-m" style="padding:12px">Magasin : ${esc(nomMag(e.magasin) || "aucun")}</button>` : ""}<button class="btn-clair danger" id="g-d" style="padding:12px">Désactiver ${esc(e.nom)}</button><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $("#g-c", f).onclick = () => { f.remove(); nouveauCode(e.id, e.nom); };
    if ($("#g-m", f)) $("#g-m", f).onclick = () => {
      f.remove();
      const g = feuille(`<h2>Magasin de ${esc(e.nom)}</h2><div class="carte liste">${magActifs().map(m => `<button class="ligne" data-mg="${esc(m.id)}"><span class="txt"><b>${esc(m.nom)}</b></span>${m.id === e.magasin ? S.coche(20, "#16C172") : ""}</button>`).join("")}</div><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      $$("[data-mg]", g).forEach(b => (b.onclick = async () => { try { await db.doc("fidEmployes/" + e.id).update({ magasin: b.dataset.mg }); g.remove(); toast("Magasin enregistré"); } catch (x) { erreur(x); } }));
    };
    if ($("#g-x", f)) $("#g-x", f).onclick = async () => { try { await db.doc("fidSecrets/" + P.id).update({ ["pins." + e.id]: FV.delete() }); f.remove(); await chargerPins(P.id); toast("Code retiré"); } catch (x) { erreur(x); } };
    $("#g-d", f).onclick = async () => { if (!(await confirmer(`Désactiver ${e.nom} ?`, "Son code ne marchera plus. Ses visites restent comptées.", "Désactiver", true))) return; try { await db.doc("fidEmployes/" + e.id).update({ actif: false }); await db.doc("fidSecrets/" + P.id).update({ ["pins." + e.id]: FV.delete() }).catch(() => {}); f.remove(); await chargerPins(P.id); toast("Employé désactivé"); } catch (x) { erreur(x); } };
  }
  async function nouveauCode(cle, nom) {
    if (!(await pinGerant())) return;
    const f = feuille(`<div id="nc"></div>`, { pin: true, noir: true, bloque: true }), z = $("#nc", f);
    let premier = "";
    const fin = clavier(z, { titre: `Code de ${nom}`, aide: "Choisissez 4 chiffres", note: "Chaque code est unique dans le commerce. Il est enregistré chiffré, jamais en clair.", annuler: "Annuler",
      surCode: async c => {
        if (!premier) { if (!(await codeLibre(c, cle))) return "Ce code est déjà pris. Choisissez-en un autre"; premier = c; return "Retapez le même code"; }
        if (c !== premier) { premier = ""; return "Les 2 codes sont différents. Recommencez"; }
        try { await db.doc("fidSecrets/" + P.id).set({ pins: { [cle]: await hachePin(P.id, cle, c) } }, { merge: true }); }
        catch (e) { erreur(e); return "Enregistrement impossible"; }
        fin(); f.remove(); await chargerPins(P.id); toast(`Code enregistré pour ${nom}. Donnez-le-lui.`, true); if (/^#\/equipe/.test(location.hash)) ecranEquipe(); return true;
      } });
    z.addEventListener("annule", () => { fin(); f.remove(); });
  }

  /* ================= ESPACE NFC WORK (admin) ================= */
  const navAdmin = actif => { const c = k => actif === k ? "on" : ""; return `<nav class="nav-bas">
    <a href="#/admin" class="${c("accueil")}">${S.boutique(actif === "accueil" ? "#0A0A0A" : "#8A938E")}Commerces</a>
    <a href="#/admin/stats" class="${c("stats")}">${ic("chart-bar")}Stats</a>
    <a href="#" class="centre" id="na-plus" aria-label="Ajouter"><span>${S.plus(30, "#0A0A0A")}</span></a>
    <a href="#/admin/ventes" class="${c("ventes")}">${ic("receipt")}Ventes</a>
    <a href="#/admin/plus" class="${c("plus")}">${ic("dots")}Plus</a></nav>`; };
  function brancherNavAdmin() {
    const b = $("#na-plus"); if (!b) return;
    b.onclick = e => {
      e.preventDefault();
      const f = feuille(`<h2>Ajouter</h2><div class="carte menu">
        <a class="opt" href="#/admin/vente/nouvelle"><span class="ico">${ic("receipt")}</span><span class="l">Nouvelle vente</span><span class="chev">${S.chev()}</span></a>
        <a class="opt" href="#/admin/creer"><span class="ico">${ic("building-store")}</span><span class="l">Nouveau commerce</span><span class="chev">${S.chev()}</span></a>
        <a class="opt" href="#/admin/plaques"><span class="ico">${ic("qrcode")}</span><span class="l">Générer des plaques</span><span class="chev">${S.chev()}</span></a></div>
        <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      $$("a", f).forEach(a => a.addEventListener("click", () => f.remove()));
    };
  }
  // journal d'activité : ce que fait l'admin depuis l'app (le reste est écrit par les Functions)
  const journal = (action, detail, p, x = {}) => db.collection("kiffyJournal").add({ t: FV.serverTimestamp(), role: "admin", qui: String(user.email || "").toLowerCase(), action, pid: (p && p.id) || "", commerce: String((p && p.nom) || "").slice(0, 60), detail: String(detail || "").slice(0, 300),
    ...(x.avant ? { avant: String(x.avant).slice(0, 600) } : {}), ...(x.apres ? { apres: String(x.apres).slice(0, 600) } : {}), ...(x.motif ? { motif: String(x.motif).slice(0, 200) } : {}) }).catch(e => console.warn("journal", e));
  // fichier à donner à l'utilisateur : app → feuille de partage (Enregistrer dans Fichiers, WhatsApp, Mail…) ; web → partage ou téléchargement
  async function fichier(nom, blob, titre, partager) {
    if (window.KiffyNatif && window.KiffyNatif.partager) {
      const b64 = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = ko; r.readAsDataURL(blob); });
      return window.KiffyNatif.partager(nom, b64, titre || nom).catch(e => { if (!/cancel|annul/i.test(e && e.message || "")) toast("Partage impossible."); });
    }
    const f = new File([blob], nom, { type: blob.type });
    if (partager && navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], title: titre || nom }).catch(() => {});
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const csv = (lignes, nom) => fichier(nom, new Blob(["\ufeff" + lignes.map(l => l.map(v => { const t = String(v == null ? "" : v); return /[";\n,]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(";")).join("\n") + "\n"], { type: "text/csv" }), nom);
  async function chargerAdmin(force) {
    if (progsAdmin.length && !force) return;
    const [p, c, pa] = await Promise.all([db.collection("fidProgrammes").get(), db.collection("fidCartes").get(), db.collection("kiffyPaiements").get()]);
    const tous = p.docs.map(d => ({ id: d.id, ...d.data() }));
    progsAdmin = tous.filter(x => !x.arch); progsArchives = tous.filter(x => x.arch);
    cartesTout = c.docs.map(d => ({ id: d.id, ...d.data() }));
    cartesAdmin = {}; cartesTout.forEach(x => { const k = x.pid; if (!cartesAdmin[k]) cartesAdmin[k] = { n: 0, vm: 0 }; cartesAdmin[k].n++; cartesAdmin[k].vm += (x.vm && x.vm[moisCle()]) || 0; });
    paiementsAdmin = pa.docs.map(d => ({ id: d.id, ...d.data() }));
    // facture du mois en cours pour les commerces Kiffy (créée une seule fois)
    const b = db.batch(); let n = 0;
    for (const x of progsAdmin) { const doc = factureDue(x); if (doc && !paiementsAdmin.some(y => y.id === doc.id)) { b.set(db.doc("kiffyPaiements/" + doc.id), doc.data); paiementsAdmin.push({ id: doc.id, ...doc.data }); n++; } }
    if (n) await b.commit().catch(erreur);
  }
  // standard : installation + 149 DH chaque mois (dès le 1er) · offre : 599 DH couvre les 3 premiers mois · essai en cours : rien
  function factureDue(p) {
    if (!p.kiffy || p.actif === false || p.kiffy.resilie) return null;
    const k = moisCle(), debut = moisCle(ms(p.kiffy.cree) || ms(p.createdAt) || Date.now());
    if (p.kiffy.prochaine && k < moisCle(new Date(p.kiffy.prochaine + "T12:00:00"))) return null;
    if (p.essai && p.expire && p.expire >= jourPlus(0)) return null;
    if (p.kiffy.formule === "pack") {
      const per = PERIODES_KIFFY[p.kiffy.periode] || PERIODES_KIFFY.mois, d0 = p.kiffy.debutAbo || debut;
      if (k < d0 || moisEntre(d0, k) % per.n) return null;
      return { id: `${p.id}-${k}`, data: { pid: p.id, mois: k, libelle: per.n > 1 ? `${nomMois(k)} · ${PACKS_KIFFY[p.kiffy.pack] ? PACKS_KIFFY[p.kiffy.pack].nom : ""} ${per.nom}` : nomMois(k),
        montant: p.kiffy.prix != null ? p.kiffy.prix : (PACKS_KIFFY[p.kiffy.pack] || PACKS_KIFFY.pro)[p.kiffy.periode || "mois"], paye: false, cree: FV.serverTimestamp() } };
    }
    if (p.kiffy.formule === "offre" && k < moisPlus(debut, TARIF.moisOfferts)) return null;
    return { id: `${p.id}-${k}`, data: { pid: p.id, mois: k, libelle: nomMois(k), montant: p.kiffy.mensuel || TARIF.mensuel, paye: false, cree: FV.serverTimestamp() } };
  }
  const impayes = pid => paiementsAdmin.filter(x => x.pid === pid && !x.paye && !x.annule);
  function statut(p) {
    if (p.arch) return `<span class="tag" style="background:#EEF2EF;color:#5B665F">Archivé</span>`;
    if (p.kiffy && p.kiffy.resilie) return `<span class="tag" style="background:#EEF2EF;color:#5B665F">Résilié</span>`;
    if (p.actif === false) return `<span class="tag" style="background:#EEF2EF;color:#5B665F">En pause</span>`;
    if (p.suppressionDemandee) return `<span class="tag rouge">Suppression demandée</span>`;
    if (PRIX && impayes(p.id).length) return `<span class="tag rouge">Impayé</span>`;
    if (p.essai && p.expire >= jourPlus(0)) { const j = Math.max(0, Math.round((new Date(p.expire) - new Date(jourPlus(0))) / 864e5)); return `<span class="tag jaune">Essai · ${j} j</span>`; }
    return `<span class="tag menthe">Actif</span>`;
  }
  let rechercheAdmin = "", filtreAdmin = "tous";
  // ☑️ « Sélectionner » : plusieurs commerces archivés (ou restaurés) en une seule confirmation ; null = liste normale
  let selAdmin = null;
  const abonne = p => !!(p.kiffy && !p.kiffy.resilie && packDe(p));
  const nbClientsAdmin = p => (cartesAdmin[p.id] || { n: 0 }).n;
  const enOrange = p => nbClientsAdmin(p) > 0 || abonne(p);   // à vérifier avant d'archiver : des clients ou un abonnement
  const tagOrange = p => { const n = nbClientsAdmin(p), a = abonne(p); return enOrange(p) ? `<span class="tag orange">${n ? `${n} client${n > 1 ? "s" : ""}` : ""}${n && a ? " · " : ""}${a ? "Abonnement" : ""}</span>` : ""; };
  const etat = p => p.arch ? "archive" : p.actif === false ? "pause" : impayes(p.id).length ? "impaye" : p.essai && p.expire >= jourPlus(0) ? "essai" : "actif";
  async function adminAccueil() {
    document.body.classList.remove("sombre");
    if (!progsAdmin.length) app.innerHTML = `<div class="chargement"><span class="logo-kiffy">kiffy</span></div>`;
    try { await chargerAdmin(); } catch (e) { erreur(e); }
    const k = moisCle(), encaisse = paiementsAdmin.filter(x => x.paye && moisCle(ms(x.payeLe)) === k).reduce((s, x) => s + (x.montant || 0), 0);
    const nAct = progsAdmin.filter(p => p.actif !== false && !(p.essai && p.expire >= jourPlus(0)) && !impayes(p.id).length).length;
    const nEss = progsAdmin.filter(p => p.actif !== false && p.essai && p.expire >= jourPlus(0)).length, nImp = progsAdmin.filter(p => impayes(p.id).length).length;
    const q = rechercheAdmin.trim().toLowerCase();
    const base = filtreAdmin === "archive" ? progsArchives : progsAdmin.filter(p => filtreAdmin === "tous" || etat(p) === filtreAdmin);
    const L = base.filter(p => !q || String(p.nom).toLowerCase().includes(q) || String(p.ville || "").toLowerCase().includes(q) || String(p.ownerEmail || "").includes(q)).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
    const nb = k => k === "archive" ? progsArchives.length : progsAdmin.filter(p => k === "tous" || etat(p) === k).length;
    const cochables = L.filter(p => !enOrange(p)), toutCoche = !!selAdmin && cochables.length > 0 && cochables.every(p => selAdmin.has(p.id));   // « Tout sélectionner » ne coche jamais les commerces en orange
    app.innerHTML = `<div class="ecran nav${selAdmin ? " avec-sel" : ""}">
      <div class="haut-fixe" style="padding:var(--haut) 20px 6px;display:flex;justify-content:space-between;align-items:center"><div><div class="eyebrow">ESPACE NFC WORK</div><div style="font-size:26px;font-weight:800">Mes commerces</div></div><span style="font-family:var(--logo);font-weight:800;font-size:22px">kiffy</span></div>
      <div class="page" style="padding-top:8px;gap:12px">
        <div class="ca">${PRIX ? `<div class="t">Encaissé ce mois</div><div class="m">${encaisse.toLocaleString("fr-FR")} <span>DH</span></div>` : `<div class="t">Commerces</div><div class="m">${progsAdmin.length}</div>`}
          <div class="g"><div><b>${nAct}</b><span>Actifs</span></div><div><b>${nEss}</b><span>En essai</span></div>${PRIX ? `<div class="rouge"><b>${nImp}</b><span>Impayés</span></div>` : `<div><b>${progsAdmin.filter(p => p.actif === false).length}</b><span>En pause</span></div>`}</div></div>
        <label class="recherche">${S.loupe}<input id="aq" placeholder="Nom, ville ou e-mail" value="${esc(rechercheAdmin)}" autocomplete="off"></label>
        <div class="puces">${[["tous", "Tous"], ["actif", "Actifs"], ["essai", "Essai"], ["impaye", "Impayés"], ["pause", "En pause"], ["archive", "Archivés"]].map(([k, t]) => `<button class="puce${filtreAdmin === k ? " on" : ""}" data-fa="${k}">${t} · ${nb(k)}</button>`).join("")}</div>
        ${L.length ? `<div class="sel-tete"><span>${L.length} commerce${L.length > 1 ? "s" : ""}</span><span>${selAdmin && (cochables.length || selAdmin.size) ? `<button class="lien" id="sel-tout">${toutCoche || !cochables.length ? "Tout désélectionner" : "Tout sélectionner"}</button>` : ""}<button class="lien" id="sel-mode">${selAdmin ? "Annuler" : "Sélectionner"}</button></span></div>` : ""}
        ${selAdmin && L.some(enOrange) ? `<div class="note-msg sel-note">En orange : des clients ou un abonnement. « Tout sélectionner » ne les coche pas : touchez-les un par un. Archiver n’efface rien, mais vérifiez avant.</div>` : ""}
        <div class="carte liste">${L.length && selAdmin ? L.map(p => { const on = selAdmin.has(p.id); return `<button type="button" class="ligne sel-ligne${on ? " on" : ""}${enOrange(p) ? " orange" : ""}" data-sel="${esc(p.id)}" role="checkbox" aria-checked="${on}"><span class="rond">${on ? S.coche(15, "#FFFFFF") : ""}</span><span class="tuile" style="background:${esc(p.couleur || "#16C172")};color:${clair(p.couleur) ? "#0A0A0A" : "#FFFFFF"}">${logoHTML(p)}</span><span class="txt"><b>${esc(p.nom)}</b><span>${esc(nomMetier(p.metier))}${p.ville ? " · " + esc(p.ville) : ""}${memeNom(p) ? ` · <b style="color:#9B1C1C">${esc(p.id)}</b>` : ""}</span>${tagOrange(p)}</span></button>`; }).join("")
          : L.length ? L.map(p => `<a class="ligne" href="#/admin/c/${esc(p.id)}"><span class="tuile" style="background:${esc(p.couleur || "#16C172")};color:${clair(p.couleur) ? "#0A0A0A" : "#FFFFFF"}">${logoHTML(p)}</span><span class="txt"><b>${esc(p.nom)}</b><span>${esc(nomMetier(p.metier))} · ${(cartesAdmin[p.id] || { n: 0 }).n} clients${p.ville ? " · " + esc(p.ville) : ""}${memeNom(p) ? ` · <b style="color:#9B1C1C">${esc(p.id)}</b>` : ""}</span></span>${memeNom(p) ? `<span class="tag rouge">Même nom</span>` : ""}${statut(p)}</a>`).join("") : `<div class="vide">Aucun commerce. Touchez + pour en créer un.</div>`}</div>
      </div>${selAdmin ? `<div class="barre-sel"><span><b>${selAdmin.size}</b> sélectionné${selAdmin.size > 1 ? "s" : ""}</span><button class="btn-noir moyen${filtreAdmin === "archive" ? "" : " danger"}" id="sel-go" ${selAdmin.size ? "" : "disabled"}>${filtreAdmin === "archive" ? `${ic("refresh", 18)} Restaurer` : `${ic("archive", 18)} Archiver`}</button></div>` : ""}${navAdmin("accueil")}</div>`;
    brancherNavAdmin();
    $$("[data-fa]").forEach(b => (b.onclick = () => { filtreAdmin = b.dataset.fa; if (selAdmin) selAdmin = new Set(); adminAccueil(); }));   // autre filtre : sélection vidée
    if ($("#sel-mode")) $("#sel-mode").onclick = () => { selAdmin = selAdmin ? null : new Set(); adminAccueil(); };
    if ($("#sel-tout")) $("#sel-tout").onclick = () => { if (toutCoche || !cochables.length) selAdmin.clear(); else cochables.forEach(p => selAdmin.add(p.id)); adminAccueil(); };   // orange : seulement à la main
    $$("[data-sel]").forEach(b => (b.onclick = () => { const id = b.dataset.sel; selAdmin.has(id) ? selAdmin.delete(id) : selAdmin.add(id); adminAccueil(); }));
    if ($("#sel-go")) $("#sel-go").onclick = () => archiverSelection(base.filter(p => selAdmin.has(p.id)), filtreAdmin === "archive");
    $("#aq").oninput = e => { rechercheAdmin = e.target.value; const pos = e.target.selectionStart; adminAccueil(); const r = $("#aq"); r.focus(); r.setSelectionRange(pos, pos); };
  }
  // ☑️ archiver (ou restaurer) plusieurs commerces : UNE confirmation, sans taper les noms ; mêmes champs que « Supprimer » / « Restaurer » d'un seul commerce
  // (rien n'est effacé : cartes, clients, historique et paiements restent ; restauration possible dans « Archivés »)
  function archiverSelection(P0, restaurer) {
    if (!P0.length) return;
    const n = P0.length, k = P0.filter(enOrange).length, mot = restaurer ? "Restaurer" : "Archiver";
    const f = feuille(`<h2>${mot} ${n} commerce${n > 1 ? "s" : ""} ?</h2>
      <p class="muted" style="margin:0;font-size:14px">${restaurer ? "Ils reviennent dans la liste, en pause : réactivez ensuite ceux qui doivent fonctionner." : "Ils sont mis en pause et retirés de la liste. Rien n’est effacé : cartes des clients, historique et paiements sont conservés. Restauration possible dans « Archivés »."}</p>
      ${!restaurer && k ? `<div class="avert-orange">${ic("alert-triangle", 16)}<span><b>${k}</b> ${k > 1 ? "ont" : "a"} des clients ou un abonnement.</span></div>` : ""}
      <div class="carte liste sel-recap">${P0.map(p => `<div class="ligne${enOrange(p) ? " orange" : ""}"><span class="txt"><b>${esc(p.nom)}</b><span>${esc(nomMetier(p.metier))}${p.ville ? " · " + esc(p.ville) : ""}</span>${tagOrange(p)}</span></div>`).join("")}</div>
      <button class="btn-noir moyen${restaurer ? "" : " danger"}" id="sel-ok">${mot} ${n} commerce${n > 1 ? "s" : ""}</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
    $("#sel-ok", f).onclick = async () => {
      const b = $("#sel-ok", f); b.disabled = true; b.textContent = restaurer ? "Restauration…" : "Archivage…";
      try {
        for (let i = 0; i < P0.length; i += 400) {   // tout ou rien par paquet de 400 (limite Firestore : 500)
          const lot = db.batch();
          P0.slice(i, i + 400).forEach(p => lot.update(db.doc("fidProgrammes/" + p.id), restaurer ? { arch: false, maj: FV.serverTimestamp() } : { arch: true, actif: false, archiveLe: FV.serverTimestamp(), maj: FV.serverTimestamp() }));
          await lot.commit();
        }
        await Promise.all(P0.map(p => journal(restaurer ? "restauration" : "suppression", restaurer ? "Commerce restauré (sélection)" : "Commerce supprimé (archivé, sélection)", p).catch(() => {})));
        f.remove(); toast(`${n} commerce${n > 1 ? "s" : ""} ${restaurer ? "restauré" : "archivé"}${n > 1 ? "s" : ""}`);
        selAdmin = null; progsAdmin = []; adminAccueil();
      } catch (e) { b.disabled = false; b.textContent = `${mot} ${n} commerce${n > 1 ? "s" : ""}`; erreur(e); }
    };
  }
  async function adminPaiements() {
    try { await chargerAdmin(); } catch (e) { erreur(e); }
    const L = paiementsAdmin.filter(x => !x.paye).sort((a, b) => String(a.mois).localeCompare(String(b.mois)));
    const nom = pid => (progsAdmin.find(p => p.id === pid) || { nom: pid }).nom;
    app.innerHTML = `<div class="ecran nav"><div class="titre-page"><h1>Paiements</h1><p>${L.length} à encaisser · ${L.reduce((s, x) => s + (x.montant || 0), 0)} DH</p></div>
      <div class="page"><div class="carte liste">${L.length ? L.map(x => `<a class="ligne" href="#/admin/c/${esc(x.pid)}"><span class="txt"><b>${esc(nom(x.pid))}</b><span>${esc(x.libelle || x.mois)} · ${x.montant} DH</span></span><span class="tag jaune">À payer</span></a>`).join("") : `<div class="vide">Tout est payé.</div>`}</div></div>${navAdmin("paiements")}</div>`;
    brancherNavAdmin();
  }
  async function adminCommerce(pid) {
    pid = decodeURIComponent(pid || ""); lsSet("kiffy-admin-pid", pid);
    try { await chargerAdmin(); } catch (e) { erreur(e); }
    let p = progsAdmin.find(x => x.id === pid) || progsArchives.find(x => x.id === pid);
    if (!p) { const d = await db.doc("fidProgrammes/" + pid).get().catch(() => null); p = d && d.exists ? { id: d.id, ...d.data() } : null; }
    if (!p) { app.innerHTML = `<div class="ecran"><div class="barre"><a class="retour" href="#/admin">${S.retour()}</a><span class="t">Commerce introuvable</span></div></div>`; return; }
    const empsTous = (await db.collection("fidEmployes").where("pid", "==", pid).get().catch(() => ({ docs: [] }))).docs.map(d => ({ id: d.id, ...d.data() }));
    const emps = empsTous.filter(e => e.actif !== false).length;
    const pl = await db.collection("fidPlaques").where("pid", "==", pid).limit(1).get().then(s => s.empty ? "" : s.docs[0].id).catch(() => "");
    const paies = paiementsAdmin.filter(x => x.pid === pid).sort((a, b) => (a.mois === "installation") - (b.mois === "installation") || String(b.mois).localeCompare(String(a.mois)));
    const du = paies.filter(x => !x.paye && !x.annule).sort((a, b) => (b.mois === "installation") - (a.mois === "installation") || String(a.mois).localeCompare(String(b.mois)))[0];
    const st = cartesAdmin[pid] || { n: 0, vm: 0 }, ech = ADM ? ADM.echeance(p) : "";
    const opt = (id, icone, l, v, rouge) => `<button class="opt" id="${id}" style="padding:13px 0"><span class="ico">${icone}</span><span class="l${rouge ? " danger" : ""}" ${rouge ? 'style="font-weight:700"' : ""}>${esc(l)}</span><span class="v">${esc(v || "")}</span>${rouge ? "" : `<span class="chev">${S.chev()}</span>`}</button>`;
    app.innerHTML = `<div class="ecran nav">
      <div class="barre"><a class="retour" href="#/admin" aria-label="Retour">${S.retour()}</a><span class="t">Fiche commerce</span></div>
      <div class="page" style="gap:12px">
        <div class="fiche-haut" style="background:${esc(p.couleur || "#16C172")};color:${clair(p.couleur) ? "#0A0A0A" : "#FFFFFF"}"><span class="logo-c" style="color:#0A0A0A">${logoHTML(p)}</span><span style="flex:1;min-width:0"><b>${esc(p.nom)}</b><span class="s" style="color:inherit;opacity:.8">${esc(p.ownerEmail || "sans e-mail")}${ms(p.createdAt) ? " · depuis " + new Date(ms(p.createdAt)).toLocaleDateString("fr-FR", { month: "short", year: "numeric" }) : ""}</span></span>${statut(p)}</div>
        ${p.arch ? `<div class="pause">Commerce archivé (supprimé de la liste). Ses cartes clients sont conservées.</div>` : ""}
        <div class="mini-stats"><div><b>${st.n}</b><span>Clients</span></div><div><b>${st.vm}</b><span>Visites ce mois</span></div><div><b>${emps}</b><span>Employés</span></div></div>
        <div class="carte" style="padding:14px 16px"><div style="display:flex;justify-content:space-between;align-items:center"><h3>Abonnement</h3>${du ? `<span class="tag jaune">${esc(du.libelle || du.mois)} à payer</span>` : paies.length ? `<span class="tag menthe">À jour</span>` : ""}</div>
          ${ech ? `<div class="kv" style="padding:8px 0 4px"><span class="muted">Prochaine échéance</span><b>${esc(ech)}</b></div>` : ""}
          ${paies.length ? paies.slice(0, 8).map(x => `<button class="paie" data-pa="${esc(x.id)}" style="width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left;color:inherit"><span>${esc(x.libelle || x.mois)} · ${x.montant} DH${x.mode ? " · " + esc(x.mode) : ""}</span>${x.annule ? `<b style="color:#8A938E">Annulé</b>` : x.paye ? `<b class="ok">Payé ${S.coche(13, "#0E8A51")}</b>` : `<b class="ko">À payer</b>`}</button>`).join("") : `<div class="vide" style="padding:10px 0">${p.kiffy ? "Aucun paiement." : "Commerce créé dans l’Espace (pas d’abonnement Kiffy)."}</div>`}
          ${p.kiffy ? `<button class="btn-clair" id="a-abo" style="padding:10px;margin-top:10px">${ic("pencil", 16)} Modifier l’abonnement</button>` : ""}
          ${du ? `<div class="actions-g" style="margin-top:10px"><button class="btn-noir moyen" id="enc">Encaisser ${du.montant} DH</button><button class="btn-clair" id="rap">${ic("bell", 16)} Rappeler</button></div>` : ""}</div>
        <div class="carte menu"><div class="sect">OFFRE</div>
          ${opt("a-pack", ic("star"), "Pack", NOMS_PACK[packDe(p)] || "aucun")}
          ${opt("a-parr", ic("user-plus"), "Parrainage", `${ACCES_PARRAIN[p.parrainAcces] || ACCES_PARRAIN.pack} · ${parrainPermis(p) ? (p.parrainActif === true ? "activé" : "permis") : "non autorisé"}`)}
          ${opt("a-mail", ic("mail"), "Option e-mails promo", emailsActifs(p) ? "activée" : "désactivée")}</div>
        <div class="carte menu"><div class="sect">CARTE ET CLIENTS</div>
          ${opt("a-mod", ic("palette"), "Modifier tout le design de la carte", "")}
          ${opt("a-voir", ic("eye"), "Voir comme le gérant", "")}
          ${opt("a-cli", ic("users"), "Clients du commerce", String(st.n))}
          ${opt("a-msg", ic("send"), "Message Wallet aux clients", "")}
          ${opt("a-pl", ic("qrcode"), "Plaque liée", pl || "aucune")}</div>
        <div class="carte menu"><div class="sect">GROUPE ET MAGASINS</div>
          ${opt("a-grp", ic("world"), "Groupe", grpId(p) ? p.groupe.nom || p.groupe.id : "aucun")}
          ${grpId(p) ? "" : `<div class="petit" style="text-align:left">Magasins et mode équipe : seulement pour un commerce rattaché à un groupe.</div>`}
          ${!grpId(p) ? "" : opt("a-mags", ic("building-store"), "Magasins", magasins(p).length ? `${magActifs(p).length} actif${magActifs(p).length > 1 ? "s" : ""}` : "aucun")}</div>
        <div class="carte menu"><div class="sect">ACCÈS DU GÉRANT</div>
          ${opt("a-acc", ic("mail"), "Renvoyer l’e-mail d’accès", "")}
          ${opt("a-mdp", ic("key"), "Réinitialiser le mot de passe", "")}
          ${opt("a-pin", ic("lock"), "Réinitialiser le code PIN du gérant", "")}
          ${opt("a-emp", ic("users"), "Codes PIN des employés", String(emps))}</div>
        <div class="carte menu"><div class="sect">COMPTE</div>
          ${opt("a-essai", ic("calendar"), "Prolonger l’essai", p.essai && p.expire ? "jusqu’au " + new Date(p.expire).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "")}
          ${p.arch ? opt("a-rest", ic("refresh"), "Restaurer le commerce", "") : opt("a-pause", ic(p.actif === false ? "player-play" : "player-pause"), p.actif === false ? "Réactiver" : "Mettre en pause", "", p.actif !== false)}
          ${p.arch ? "" : opt("a-suppr", ic("trash"), "Supprimer le commerce", "", true)}</div>
      </div>${navAdmin("")}</div>`;
    brancherNavAdmin();
    const recharger = async () => { progsAdmin = []; await chargerAdmin(true).catch(erreur); adminCommerce(pid); };
    $("#a-mod").onclick = () => aller("#/admin/modifier/" + encodeURIComponent(pid));
    // choix du pack et de l'accès au parrainage : n'ouvre aucune facture (la facturation suit l'abonnement)
    const choix = (titre, aide, options, actuel, enregistrer) => {
      const f = feuille(`<h2>${esc(titre)}</h2><p class="muted" style="margin:0;font-size:13.5px">${esc(aide)}</p>
        <div class="carte liste">${options.map(([v, l, d]) => `<button class="ligne" data-v="${esc(v)}"><span class="txt"><b>${esc(l)}</b>${d ? `<span>${esc(d)}</span>` : ""}</span>${v === actuel ? S.coche(18, "#16C172") : ""}</button>`).join("")}</div>
        <button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $$("[data-v]", f).forEach(b => (b.onclick = async () => { try { await enregistrer(b.dataset.v); f.remove(); toast("Enregistré"); recharger(); } catch (e) { erreur(e); } }));
    };
    $("#a-pack").onclick = () => choix("Pack du commerce", "Donne les fonctions du commerce (le parrainage est réservé au Pro). Le tarif et les factures ne changent pas.",
      [["essentiel", "Essentiel", ""], ["pro", "Pro", "Parrainage inclus"], ["standard", "Standard (ancien tarif)", "Fonctions de l’Essentiel"], ["", "Selon l’abonnement", "Aucun choix manuel"]], NOMS_PACK[p.pack] ? p.pack : "",
      async v => { await db.doc("fidProgrammes/" + pid).update({ pack: v ? v : FV.delete(), maj: FV.serverTimestamp() }); journal("pack", `Pack : ${NOMS_PACK[v] || "selon l’abonnement"}`, p); });
    $("#a-parr").onclick = () => choix("Parrainage", "Selon le pack : permis seulement en Pro. Autorisé : offert à ce commerce. Bloqué : coupé, même en Pro.",
      [["pack", "Selon le pack", "Pro : oui · Essentiel et Standard : non"], ["autorise", "Autorisé", "Même sans le pack Pro"], ["bloque", "Bloqué", "Même en Pro"]], p.parrainAcces || "pack",
      async v => { await db.doc("fidProgrammes/" + pid).update({ parrainAcces: v === "pack" ? FV.delete() : v, maj: FV.serverTimestamp() }); journal("parrainage", `Accès au parrainage : ${ACCES_PARRAIN[v]}`, p); });
    $("#a-mail").onclick = () => feuilleOptionEmails(p, recharger);
    $("#a-voir").onclick = () => { if (!p.ownerEmail) { toast("Ajoutez d’abord l’e-mail du gérant."); return; } location.hash = "#/voir/" + encodeURIComponent(pid); };
    $("#a-cli").onclick = () => aller("#/admin/clients/" + encodeURIComponent(pid));
    $("#a-msg").onclick = () => ADM && ADM.messageClients(p);
    $("#a-pl").onclick = () => feuillePlaqueCommerce(p, () => adminCommerce(pid));
    $("#a-grp").onclick = () => aller("#/admin/groupes" + (grpId(p) ? "/" + encodeURIComponent(grpId(p)) : ""));
    if ($("#a-mags")) $("#a-mags").onclick = () => magasinsAdmin(p, recharger);
    $("#a-acc").onclick = () => envoyerAcces(p);
    $("#a-mdp").onclick = async () => {
      if (!p.ownerEmail) return toast("Pas d’e-mail de gérant.");
      if (!(await confirmer("Réinitialiser le mot de passe ?", `${p.ownerEmail} reçoit un e-mail pour choisir un nouveau mot de passe. L’ancien ne marchera plus après le changement.`, "Envoyer l’e-mail"))) return;
      try { await auth.sendPasswordResetEmail(p.ownerEmail, { url: SITE + "/kiffy/" }); journal("mot-de-passe", "Lien de nouveau mot de passe envoyé à " + p.ownerEmail, p); toast("E-mail envoyé à " + p.ownerEmail, true); } catch (e) { erreur(e); }
    };
    $("#a-pin").onclick = async () => {
      if (!(await confirmer("Réinitialiser le code du gérant ?", "Le code actuel est effacé. À la prochaine ouverture, le gérant choisira un nouveau code (Face ID reste possible).", "Réinitialiser", true))) return;
      try { await db.doc("fidSecrets/" + pid).set({ pins: { gerant: FV.delete() } }, { merge: true }); journal("pin", "Code du gérant réinitialisé", p); toast("Code du gérant effacé"); } catch (e) { erreur(e); }
    };
    $("#a-emp").onclick = () => codesEmployes(p, empsTous);
    $("#a-essai").onclick = () => {
      const f = feuille(`<h2>Prolonger l’essai</h2><p class="muted" style="margin:0;font-size:14px">${p.essai && p.expire ? "Fin actuelle : " + new Date(p.expire).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "Pas d’essai en cours : un nouvel essai commence aujourd’hui."}</p>
        <div class="choix">${[7, 14, 30].map(n => `<button data-j="${n}">+${n} jours</button>`).join("")}</div><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $$("[data-j]", f).forEach(b => (b.onclick = async () => {
        const base = p.essai && p.expire && p.expire >= jourPlus(0) ? new Date(p.expire + "T12:00:00") : new Date();
        const fin = new Date(base.getTime() + (+b.dataset.j) * 864e5).toLocaleDateString("fr-CA", { timeZone: "Africa/Casablanca" });
        try { await db.doc("fidProgrammes/" + pid).update({ essai: true, expire: fin, preavis: new Date(new Date(fin + "T12:00:00").getTime() - 2 * 864e5).toLocaleDateString("fr-CA"), actif: true, maj: FV.serverTimestamp() }); journal("essai", "Essai prolongé jusqu’au " + fin, p); f.remove(); toast("Essai prolongé jusqu’au " + new Date(fin).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })); recharger(); } catch (e) { erreur(e); }
      }));
    };
    if ($("#a-pause")) $("#a-pause").onclick = async () => {
      const pause = p.actif !== false;
      if (!(await confirmer(pause ? "Mettre en pause ?" : "Réactiver ?", pause ? "Les visites seront bloquées et les nouvelles inscriptions refusées. Les clients gardent leurs points." : "Le commerce peut de nouveau ajouter des visites.", pause ? "Mettre en pause" : "Réactiver", pause))) return;
      try { await db.doc("fidProgrammes/" + pid).update({ actif: !pause, maj: FV.serverTimestamp() }); journal(pause ? "pause" : "reactivation", pause ? "Commerce mis en pause" : "Commerce réactivé", p); toast(pause ? "Commerce en pause" : "Commerce réactivé"); recharger(); } catch (e) { erreur(e); }
    };
    // supprimer = archiver (rien n'est effacé : les cartes des clients restent) ; double confirmation
    if ($("#a-suppr")) $("#a-suppr").onclick = async () => {
      if (!(await confirmer(`Supprimer ${p.nom} ?`, "Le commerce est mis en pause et retiré de la liste. Les cartes des clients et l’historique sont conservés (restauration possible dans « Archivés »).", "Continuer", true))) return;
      const f = feuille(`<h2>Dernière confirmation</h2><p class="muted" style="margin:0;font-size:14px">Tapez le nom du commerce pour confirmer :</p><div class="modele"><b>${esc(p.nom)}</b></div>
        <label class="champ">Nom du commerce<input id="sx" autocomplete="off" autocapitalize="off"></label><button class="btn-noir moyen danger" id="sx-ok">Supprimer définitivement de la liste</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $("#sx-ok", f).onclick = async () => {
        if ($("#sx", f).value.trim().toLowerCase() !== String(p.nom).trim().toLowerCase()) return toast("Le nom ne correspond pas.");
        try { await db.doc("fidProgrammes/" + pid).update({ arch: true, actif: false, archiveLe: FV.serverTimestamp(), maj: FV.serverTimestamp() }); journal("suppression", "Commerce supprimé (archivé)", p); f.remove(); toast("Commerce supprimé (archivé)"); progsAdmin = []; aller("#/admin"); } catch (e) { erreur(e); }
      };
    };
    if ($("#a-rest")) $("#a-rest").onclick = async () => {
      if (!(await confirmer(`Restaurer ${p.nom} ?`, "Il revient dans la liste, en pause : réactivez-le ensuite.", "Restaurer"))) return;
      try { await db.doc("fidProgrammes/" + pid).update({ arch: false, maj: FV.serverTimestamp() }); journal("restauration", "Commerce restauré", p); toast("Commerce restauré"); recharger(); } catch (e) { erreur(e); }
    };
    if ($("#enc")) $("#enc").onclick = async () => {
      if (!(await confirmer(`Encaisser ${du.montant} DH ?`, `${p.nom} · ${du.libelle || du.mois}`, "Encaisser"))) return;
      try { await db.doc("kiffyPaiements/" + du.id).update({ paye: true, payeLe: FV.serverTimestamp(), par: user.email }); du.paye = true; du.payeLe = Date.now(); journal("encaissement", `${du.libelle || du.mois} · ${du.montant} DH`, p); toast("Paiement enregistré"); adminCommerce(pid); } catch (e) { erreur(e); }
    };
    if ($("#rap")) $("#rap").onclick = () => ADM && ADM.rappel(p, du);
    $$("[data-pa]").forEach(b => (b.onclick = () => ADM && ADM.paiementAbo(paies.find(x => x.id === b.dataset.pa), p, recharger)));
    if ($("#a-abo")) $("#a-abo").onclick = () => ADM && ADM.abonnementReglages(p, recharger);
  }
  // ✉️ activer l'option e-mails : la limite du commerce (ou du groupe) doit tenir dans la limite totale.
  // Rend { cle, lim, periode, ajuste } à enregistrer, ou lève une erreur claire (« il reste X »). Rien n'est écrit ici.
  async function limitePourOption(p) {
    await chargerAdmin(true);
    const cfg = await db.doc("kiffyAdmin/emails").get({ source: "server" }), R = reglagesEmails(cfg.exists ? cfg.data() : {}), cle = cleLimite(p);
    const autres = entitesEmails(progsAdmin.filter(x => x.id !== p.id));
    const per = R.periode === "mois" ? "mois" : "jour";
    if (autres[cle]) return null;   // 👥 l'autre ville du groupe a déjà l'option : la limite du groupe est déjà comptée
    const pris = Object.keys(autres).reduce((t, k) => t + limiteDe(R, k), 0), reste = Math.max(0, R.limite - pris);
    const voulu = limiteDe(R, cle);
    if (reste <= 0) throw new Error(`Impossible d’activer : la limite totale (${R.limite} e-mails par ${per}) est déjà répartie entre les autres commerces. Il reste 0 e-mail. Baissez d’abord une limite dans Plus › E-mails promo.`);
    return { cle, lim: Math.min(voulu, reste), periode: per, ajuste: voulu > reste, reste };
  }
  const enregistrerLimiteOption = o => db.doc("kiffyAdmin/emails").set({ limites: { [o.cle]: o.lim }, maj: FV.serverTimestamp() }, { merge: true });
  async function basculerEmails(p, on) {
    const lim = on ? await limitePourOption(p) : null;
    if (lim) await enregistrerLimiteOption(lim);
    await db.doc("fidProgrammes/" + p.id).update({ "kiffy.emails": on, maj: FV.serverTimestamp() });
    journal("emails", on ? `Option e-mails activée${lim ? ` (limite ${lim.lim} par ${lim.periode})` : ""}` : "Option e-mails désactivée (envois répartis en pause, accords des clients gardés)", p);
    return lim;
  }
  function feuilleOptionEmails(p, apres) {
    const on = emailsActifs(p);
    const f = feuille(`<h2>Option e-mails promo</h2><p class="muted" style="margin:0;font-size:13.5px">${esc(p.nom)}</p>
      <div class="kv"><span>${on ? "Activée" : "Désactivée"}</span><button class="inter${on ? " on" : ""}" id="oe-i" aria-label="Option e-mails"></button></div>
      <div class="muted" style="font-size:12.5px">${on ? "Désactivée : la partie e-mails disparaît chez le gérant (les notifications Wallet restent). Un envoi réparti en cours est mis en pause. Les accords des clients et les désinscriptions sont gardés." : "Activée : le gérant peut envoyer ses offres par e-mail, dans la limite que vous donnez à ce commerce (Plus › E-mails promo)."}</div>
      <p class="err" id="oe-e"></p><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $("#oe-i", f).onclick = async e => {
      const b = e.currentTarget; b.disabled = true; $("#oe-e", f).textContent = "";
      if (on && !(await confirmer("Désactiver les e-mails ?", "Le gérant ne verra plus la partie e-mails. Les envois répartis en cours passent en pause.", "Désactiver", true))) { b.disabled = false; return; }
      try { const lim = await basculerEmails(p, !on); f.remove(); toast(on ? "Option e-mails désactivée" : `Option e-mails activée${lim ? ` · limite ${lim.lim} par ${lim.periode}${lim.ajuste ? " (ce qui reste)" : ""}` : ""}`, true); apres && apres(); }
      catch (x) { $("#oe-e", f).textContent = x.message; b.disabled = false; }
    };
  }
  // admin : les codes PIN des employés (on ne voit jamais un code : on voit qui en a un, on l'efface ou on en donne un nouveau)
  async function codesEmployes(p, emps) {
    const sec = await db.doc("fidSecrets/" + p.id).get().catch(() => null), pn = (sec && sec.exists && sec.data().pins) || {};
    const f = feuille(`<h2>Codes PIN · ${esc(p.nom)}</h2>
      <div class="carte liste">${`<div class="ligne"><span class="av">${ic("key", 18)}</span><span class="txt"><b>Gérant</b><span>${pn.gerant ? "code défini" : "pas de code"}</span></span></div>` + (emps.length ? emps.map(e => `<div class="ligne"><span class="av" style="${e.actif === false ? "opacity:.45" : ""}">${esc(initiale(e.nom))}</span><span class="txt"><b>${esc(e.nom)}</b><span>${e.actif === false ? "désactivé" : pn[e.id] ? "code défini" : "pas de code"}</span></span>${e.actif === false ? "" : `<button class="lien" data-n="${esc(e.id)}">Nouveau</button>${pn[e.id] ? `<button class="lien danger" data-x="${esc(e.id)}" style="margin-left:10px">Effacer</button>` : ""}`}</div>`).join("") : `<div class="vide">Aucun employé.</div>`)}</div>
      <div class="muted" style="font-size:12.5px">Les codes sont chiffrés : personne ne peut les lire. « Nouveau » donne un code que vous communiquez à l’employé.</div>
      <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $$("[data-x]", f).forEach(b => (b.onclick = async () => {
      const e = emps.find(x => x.id === b.dataset.x);
      if (!(await confirmer(`Effacer le code de ${e.nom} ?`, "Son code ne marchera plus.", "Effacer", true))) return;
      try { await db.doc("fidSecrets/" + p.id).update({ ["pins." + e.id]: FV.delete() }); journal("pin", `Code de ${e.nom} effacé`, p); f.remove(); toast("Code effacé"); } catch (x) { erreur(x); }
    }));
    $$("[data-n]", f).forEach(b => (b.onclick = async () => {
      const e = emps.find(x => x.id === b.dataset.n), pris = async c => { for (const [k, h] of Object.entries(pn)) if (k !== e.id && h === await hachePin(p.id, k, c)) return true; return false; };
      let c = ""; for (let i = 0; i < 20; i++) { c = String(crypto.getRandomValues(new Uint16Array(1))[0] % 10000).padStart(4, "0"); if (!(await pris(c))) break; }
      if (!(await confirmer(`Nouveau code pour ${e.nom}`, `Code : ${c}. Notez-le et donnez-le à ${e.nom} : il ne sera plus affiché.`, "Enregistrer ce code"))) return;
      try { await db.doc("fidSecrets/" + p.id).set({ pins: { [e.id]: await hachePin(p.id, e.id, c) } }, { merge: true }); journal("pin", `Nouveau code pour ${e.nom}`, p); f.remove(); toast(`Code de ${e.nom} : ${c}`, true); } catch (x) { erreur(x); }
    }));
  }
  async function envoyerAcces(p) {
    if (!p.ownerEmail) { toast("Pas d’e-mail de gérant."); return false; }
    try {
      const r = await appel("kiffyAcces", { pid: p.id });
      await auth.sendPasswordResetEmail(r.email, { url: SITE + "/kiffy/" });
      toast(`Accès envoyé à ${r.email} (e-mail « choisir le mot de passe »)`, true); return true;
    } catch (e) { erreur(e); return false; }
  }

  /* ---------- 🪧 plaques à code unique (fidPlaques/{code} : { pid | null, creeLe }) ---------- */
  const ALPHA_PL = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // sans O/0/I/1 : lisible sur la plaque
  const codePlaque = () => "KF-" + [...crypto.getRandomValues(new Uint8Array(4))].map(x => ALPHA_PL[x % 32]).join("");
  const lienPlaque = c => SITE + "/w/?c=" + c;
  async function genererPlaques(n) {
    const codes = [];
    while (codes.length < n) { const c = codePlaque(); if (codes.includes(c)) continue; if ((await db.doc("fidPlaques/" + c).get()).exists) continue; codes.push(c); }
    const lot = Date.now();
    for (let i = 0; i < codes.length; i += 400) { const b = db.batch(); codes.slice(i, i + 400).forEach(c => b.set(db.doc("fidPlaques/" + c), { pid: null, creeLe: FV.serverTimestamp(), lot })); await b.commit(); }
    journal("plaque", `${codes.length} plaque(s) générée(s)`);
    return codes;
  }
  function telechargerCSV(codes, nom) {
    return fichier(nom, new Blob(["code,url\n" + codes.map(c => `${c},${lienPlaque(c)}`).join("\n") + "\n"], { type: "text/csv" }), nom);
  }
  // PDF à imprimer : une plaque de 10 × 10 cm par page (QR + code), au vert Kiffy
  const chargerJs = src => new Promise((ok, ko) => { if ($(`script[data-src="${src}"]`)) return ok(); const x = document.createElement("script"); x.src = src; x.dataset.src = src; x.onload = ok; x.onerror = () => ko(new Error("Chargement impossible : " + src)); document.head.appendChild(x); });
  async function pdfPlaques(codes, nom) {
    await Promise.all([chargerJs("vendor/jspdf.umd.min.js"), chargerJs("vendor/qrcode.min.js")]);
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: [100, 100] });
    codes.forEach((c, i) => {
      if (i) pdf.addPage([100, 100]);
      pdf.setFillColor(22, 193, 114); pdf.rect(0, 0, 100, 100, "F");
      pdf.setTextColor(10, 10, 10); pdf.setFont("helvetica", "bold"); pdf.setFontSize(22); pdf.text("kiffy", 50, 13, { align: "center" });
      pdf.setFillColor(255, 255, 255); pdf.roundedRect(21, 18, 58, 58, 4, 4, "F");
      const q = window.qrcode(0, "M"); q.addData(lienPlaque(c)); q.make();
      const n = q.getModuleCount(), t = 50 / n; pdf.setFillColor(10, 10, 10);
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) pdf.rect(25 + k * t, 22 + r * t, t + 0.02, t + 0.02, "F");
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(10.5); pdf.text("Scannez ou approchez le téléphone", 50, 84, { align: "center" });
      pdf.setFontSize(13); pdf.text(c, 50, 93, { align: "center" });
    });
    return fichier(nom, pdf.output("blob"), nom);
  }
  async function lierPlaque(code, pid, nom, mag) {
    const ref = db.doc("fidPlaques/" + code), d = await ref.get();
    if (!d.exists) { toast(`Plaque ${code} inconnue : générez-la d’abord (onglet Plaques).`, true); return false; }
    const ex = d.data().pid;
    if (ex === pid && (d.data().magasin || "") === (mag || "")) { toast(`${code} est déjà liée à ${nom}.`); return true; }
    if (ex === pid) { await ref.update({ magasin: mag || null }); journal("plaque", `${code} : magasin ${mag || "aucun"}`, { id: pid, nom }); toast(`${code} · magasin enregistré`); return true; }
    if (ex) { const autre = (progsAdmin.find(x => x.id === ex) || { nom: ex }).nom; if (!(await confirmer("Plaque déjà liée", `${code} est liée à ${autre}. La déplacer vers ${nom} ?`, "Déplacer"))) return false; }
    const b = db.batch();
    journal("plaque", `${code} liée${ex ? " (déplacée)" : ""}`, { id: pid, nom });
    b.update(ref, { pid, ...(mag || d.data().magasin ? { magasin: mag || null } : {}), lieLe: FV.serverTimestamp() });   // hors groupe : comme avant
    b.update(db.doc("fidProgrammes/" + pid), { plaque: code });   // le gérant lit sa plaque ici (la liste des plaques est réservée à l'admin)
    if (ex) b.update(db.doc("fidProgrammes/" + ex), { plaque: FV.delete() });
    await b.commit(); toast(`${code} liée à ${nom}`); return true;
  }
  async function delierPlaque(code) {
    const ref = db.doc("fidPlaques/" + code), d = await ref.get(), pid = d.exists && d.data().pid;
    const b = db.batch(); b.update(ref, { pid: null, ...(d.exists && d.data().magasin ? { magasin: null } : {}), lieLe: null });
    journal("plaque", `${code} déliée`, { id: pid || "", nom: pid ? (progsAdmin.find(x => x.id === pid) || { nom: pid }).nom : "" });
    if (pid) { const p = await db.doc("fidProgrammes/" + pid).get(); if (p.exists && p.data().plaque === code) b.update(p.ref, { plaque: FV.delete() }); }
    await b.commit();
  }
  // caméra (QR de la plaque) ou code tapé à la main → code « KF-XXXX »
  function scannerPlaque() {
    return new Promise(ok => {
      let fini = false, stop = () => {};
      const f = feuille(`<h2>Scanner la plaque</h2><div class="cadre" style="margin:0 auto">${S.coins}<div class="ligne-scan"></div><div class="msg-cam">Ouverture de la caméra…</div></div>
        <label class="champ" style="color:#fff">Ou tapez le code<input id="pl-c" placeholder="KF-A7K2" autocapitalize="characters" style="text-transform:uppercase;color:#0A0A0A"></label>
        <button class="btn-vert" id="pl-ok">Valider</button><button class="btn-ligne" id="pl-nfc">${S.ondes.replace('stroke="#0A0A0A"', 'stroke="#FFFFFF"')} Approcher la plaque (NFC)</button><button class="btn-ligne" data-fermer>Annuler</button>`, { noir: true, surFermer: () => { stop(); if (!fini) { fini = true; ok(""); } } });
      const fin = c => { if (fini) return; fini = true; stop(); f.remove(); ok(c); };
      demarrerCamera($(".cadre", f), fin, lirePlaque).then(s0 => { stop = s0; if (fini) s0(); });
      $("#pl-ok", f).onclick = () => { const c = lirePlaque($("#pl-c", f).value); c ? fin(c) : toast("Code invalide (ex. KF-A7K2)"); };
      $("#pl-nfc", f).onclick = () => lireNFC(fin, lirePlaque);
    });
  }
  // fiche commerce : la plaque liée (scanner, délier)
  async function feuillePlaqueCommerce(p, apres) {
    const liees = (await db.collection("fidPlaques").where("pid", "==", p.id).get()).docs.map(d => d.id);
    const f = feuille(`<h2>Plaque Kiffy · ${esc(p.nom)}</h2>
      ${liees.length ? `<div class="carte liste">${liees.map(c => `<div class="ligne"><span class="txt"><b>${esc(c)}</b><span>${esc(lienPlaque(c))}</span></span><button class="lien danger" data-d="${esc(c)}">Délier</button></div>`).join("")}</div>` : `<p class="muted" style="margin:0;font-size:14px">Aucune plaque liée. Scannez le QR de la plaque à installer.</p>`}
      <button class="btn-noir moyen" id="pl-scan">${ic("qrcode", 20)} Scanner une plaque</button><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
    $$("[data-d]", f).forEach(b => (b.onclick = async () => { if (!(await confirmer(`Délier ${b.dataset.d} ?`, "La plaque affichera « pas encore activée » jusqu’à une nouvelle liaison.", "Délier", true))) return; try { await delierPlaque(b.dataset.d); toast("Plaque déliée"); f.remove(); apres && apres(); } catch (e) { erreur(e); } }));
    $("#pl-scan", f).onclick = async () => { f.remove(); const c = await scannerPlaque(); if (c) { try { await lierPlaque(c, p.id, p.nom); } catch (e) { erreur(e); } } apres && apres(); };
  }
  let filtrePl = "tous";
  async function adminPlaques() {
    document.body.classList.remove("sombre");
    let L = [];
    try { await chargerAdmin(); L = (await db.collection("fidPlaques").get()).docs.map(d => ({ code: d.id, ...d.data() })); } catch (e) { erreur(e); }
    L.sort((a, b) => (b.lot || 0) - (a.lot || 0) || a.code.localeCompare(b.code));
    const nom = pid => (progsAdmin.find(p => p.id === pid) || { nom: pid }).nom;
    const progDe = pid => progsAdmin.find(p => p.id === pid) || {};
    const nL = L.filter(x => x.pid).length, V = L.filter(x => filtrePl === "tous" || (filtrePl === "libres" ? !x.pid : !!x.pid));
    app.innerHTML = `<div class="ecran nav"><div class="titre-page"><h1>Plaques</h1><p>${L.length} plaque${L.length > 1 ? "s" : ""} · ${nL} liée${nL > 1 ? "s" : ""} · ${L.length - nL} libre${L.length - nL > 1 ? "s" : ""}</p></div>
      <div class="page" style="gap:12px">
        <div class="actions-g"><button class="btn-noir moyen" id="pl-gen">${S.plus(20, "#16C172")} Générer des plaques</button></div>
        <div class="puces">${[["tous", "Toutes"], ["libres", "Libres"], ["liees", "Liées"]].map(([k, t]) => `<button class="puce${filtrePl === k ? " on" : ""}" data-f="${k}">${t}</button>`).join("")}<button class="puce" id="pl-pdf">${ic("file-text", 16)} PDF</button><button class="puce" id="pl-csv">${ic("qrcode", 16)} CSV (NFC)</button></div>
        <div class="carte liste">${V.length ? V.slice(0, 300).map(x => `<button class="ligne" data-c="${esc(x.code)}"><span class="tuile" style="background:${x.pid ? "#16C172" : "#D5DED9"};color:#0A0A0A">${ic("qrcode", 20)}</span><span class="txt"><b>${esc(x.code)}</b><span>${x.pid ? esc(nom(x.pid) + (x.magasin && nomMag(x.magasin, progDe(x.pid)) ? " · " + nomMag(x.magasin, progDe(x.pid)) : "")) : "libre"}</span></span>${x.pid ? `<span class="tag menthe">Liée</span>` : `<span class="tag" style="background:#EEF2EF;color:#5B665F">Libre</span>`}</button>`).join("") : `<div class="vide">Aucune plaque. Touchez « Générer des plaques ».</div>`}</div>
        <div class="petit">PDF à imprimer : une plaque de 10 × 10 cm par page (QR + code). CSV : pour programmer les puces NFC.</div>
      </div>${navAdmin("plaques")}</div>`;
    brancherNavAdmin();
    $$("[data-f]").forEach(b => (b.onclick = () => { filtrePl = b.dataset.f; adminPlaques(); }));
    $("#pl-csv").onclick = () => { const c = V.map(x => x.code); if (!c.length) return toast("Aucune plaque."); telechargerCSV(c, `Kiffy-Plaques-${c.length}.csv`); };
    $("#pl-pdf").onclick = async () => { const c = V.map(x => x.code); if (!c.length) return toast("Aucune plaque."); toast("Préparation du PDF…"); try { await pdfPlaques(c, `Kiffy-Plaques-${c.length}.pdf`); } catch (e) { erreur(e); } };
    $("#pl-gen").onclick = () => {
      const f = feuille(`<h2>Générer des plaques</h2><label class="champ">Combien ?<input id="pn" type="number" inputmode="numeric" min="1" max="200" value="20"></label><p class="muted" style="margin:0;font-size:13px">Chaque plaque reçoit un code unique (ex. KF-A7K2) et son lien nfcwork.ma/w/?c=…</p><button class="btn-noir moyen" id="pn-ok">Générer</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $("#pn-ok", f).onclick = async () => {
        const n = Math.max(1, Math.min(200, parseInt($("#pn", f).value, 10) || 0)), b = $("#pn-ok", f); b.disabled = true; b.textContent = "Génération…";
        try {
          const codes = await genererPlaques(n); f.remove(); adminPlaques();
          const g = feuille(`<h2>${n} plaques créées</h2><p class="muted" style="margin:0;font-size:14px">${esc(codes.slice(0, 6).join(" · "))}${codes.length > 6 ? "…" : ""}</p><button class="btn-noir moyen" id="g-pdf">${ic("file-text", 18)} PDF à imprimer</button><button class="btn-clair" id="g-csv" style="padding:12px">CSV pour les puces NFC</button><button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
          $("#g-pdf", g).onclick = () => pdfPlaques(codes, `Kiffy-Plaques-${n}.pdf`).catch(erreur);
          $("#g-csv", g).onclick = () => telechargerCSV(codes, `Kiffy-Plaques-${n}.csv`);
        } catch (e) { erreur(e); b.disabled = false; b.textContent = "Générer"; }
      };
    };
    $$("[data-c]").forEach(b => (b.onclick = () => {
      const x = L.find(y => y.code === b.dataset.c);
      const f = feuille(`<h2>${esc(x.code)}</h2><div class="modele" style="word-break:break-all">${esc(lienPlaque(x.code))}</div>
        <p class="muted" style="margin:0;font-size:14px">${x.pid ? `Liée à <b>${esc(nom(x.pid))}</b>.` : "Libre : pas encore liée."}</p>
        <label class="champ">Magasin<select id="pm"></select></label>
        <label class="champ">Lier à un commerce<select id="pc">${`<option value="">— choisir —</option>` + progsAdmin.slice().sort((a, c) => String(a.nom).localeCompare(String(c.nom))).map(p => `<option value="${esc(p.id)}"${p.id === x.pid ? " selected" : ""}>${esc(p.nom)}</option>`).join("")}</select></label>
        <button class="btn-noir moyen" id="pc-ok">Lier</button>${x.pid ? `<button class="btn-clair danger" id="pc-d" style="padding:12px">Délier</button>` : ""}<button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`);
      // 🏬 le magasin où la plaque est posée (commerces avec magasins)
      const pm = $("#pm", f), majMags = () => { const M = magActifs(progDe($("#pc", f).value)); pm.innerHTML = `<option value="">${M.length ? "— choisir le magasin —" : "Pas de magasin pour ce commerce"}</option>` + M.map(m => `<option value="${esc(m.id)}"${m.id === x.magasin ? " selected" : ""}>${esc(m.nom)}</option>`).join(""); pm.closest("label").hidden = !M.length; };
      $("#pc", f).closest("label").after(pm.closest("label")); $("#pc", f).onchange = majMags; majMags();
      $("#pc-ok", f).onclick = async () => { const pid = $("#pc", f).value; if (!pid) return toast("Choisissez un commerce."); if (magActifs(progDe(pid)).length && !pm.value) return toast("Choisissez le magasin.");
        try { if (await lierPlaque(x.code, pid, nom(pid), pm.value)) { f.remove(); adminPlaques(); } } catch (e) { erreur(e); } };
      if ($("#pc-d", f)) $("#pc-d", f).onclick = async () => { try { await delierPlaque(x.code); toast("Plaque déliée"); f.remove(); adminPlaques(); } catch (e) { erreur(e); } };
    }));
  }

  /* ---------- 👥 groupes multi-villes (admin) ---------- */
  // un groupe = des commerces du même compte (même e-mail de gérant = la Propriétaire) ; chacun garde sa carte et ses clients
  function groupesAdmin() {
    const G = {};
    progsAdmin.forEach(p => { const g = grpId(p); if (g) (G[g] = G[g] || { id: g, nom: p.groupe.nom || g, progs: [] }).progs.push(p); });
    Object.values(G).forEach(g => g.progs.sort((a, b) => (ms(a.createdAt) || 0) - (ms(b.createdAt) || 0) || String(a.nom).localeCompare(String(b.nom))));
    return Object.values(G).sort((a, b) => a.nom.localeCompare(b.nom));
  }
  async function adminGroupes(gid) {
    document.body.classList.remove("sombre");
    try { await chargerAdmin(); } catch (e) { erreur(e); }
    const L = groupesAdmin(), g = gid ? L.find(x => x.id === gid) : null;
    if (gid && !g) return aller("#/admin/groupes");
    if (!g) {
      app.innerHTML = `<div class="ecran nav"><div class="barre"><a class="retour" href="#/admin/plus" aria-label="Retour">${S.retour()}</a><span class="t">Groupes</span></div>
        <div class="page" style="gap:12px"><p class="muted" style="margin:0;font-size:13.5px">Un groupe réunit plusieurs commerces (une carte par ville) avec un seul compte Propriétaire : elle passe d’une ville à l’autre et voit les totaux.</p>
          <div class="carte liste">${L.length ? L.map(x => `<a class="ligne" href="#/admin/groupes/${esc(encodeURIComponent(x.id))}"><span class="tuile" style="background:${esc(x.progs[0].couleur || "#16C172")}">${logoHTML(x.progs[0])}</span><span class="txt"><b>${esc(x.nom)}</b><span>${x.progs.map(p => esc(nomCourt(p))).join(" · ")}</span></span>${S.chev()}</a>`).join("") : `<div class="vide" style="padding:10px 0">Aucun groupe.</div>`}</div>
          <button class="btn-noir moyen" id="gr-new">${S.plus(20, "#16C172")} Nouveau groupe</button></div>${navAdmin("plus")}</div>`;
      brancherNavAdmin();
      $("#gr-new").onclick = () => {
        const P0 = progsAdmin.filter(p => !grpId(p) && p.ownerEmail).sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
        const f = feuille(`<h2>Nouveau groupe</h2><label class="champ">Nom du groupe<input id="gn" maxlength="40" placeholder="Jeff de Bruges"></label>
          <label class="champ">Premier commerce (son gérant devient la Propriétaire)<select id="gp"><option value="">— choisir —</option>${P0.map(p => `<option value="${esc(p.id)}">${esc(p.nom)}</option>`).join("")}</select></label>
          <button class="btn-noir moyen" id="gn-ok">Créer le groupe</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
        $("#gn-ok", f).onclick = async () => {
          const nom = $("#gn", f).value.trim(), pid = $("#gp", f).value; if (!nom || !pid) return toast("Nom et premier commerce.");
          let id = slugify(nom); for (let i = 2; L.some(x => x.id === id); i++) id = slugify(nom) + "-" + i;
          try { await db.doc("fidProgrammes/" + pid).update({ groupe: { id, nom }, maj: FV.serverTimestamp() }); journal("groupe", `Groupe « ${nom} » créé`, progsAdmin.find(p => p.id === pid)); f.remove(); progsAdmin = []; aller("#/admin/groupes/" + encodeURIComponent(id)); } catch (e) { erreur(e); }
        };
      };
      return;
    }
    const proprio = String(g.progs[0].ownerEmail || "").toLowerCase();
    const libres = progsAdmin.filter(p => !grpId(p) && String(p.ownerEmail || "").toLowerCase() === proprio);
    app.innerHTML = `<div class="ecran nav"><div class="barre"><a class="retour" href="#/admin/groupes" aria-label="Retour">${S.retour()}</a><span class="t">Groupe · ${esc(g.nom)}</span></div>
      <div class="page" style="gap:12px">
        <div class="carte" style="display:flex;flex-direction:column;gap:6px"><div class="kv"><span class="muted">Propriétaire (compte de connexion)</span><b style="text-align:right;word-break:break-all">${esc(proprio || "—")}</b></div>
          <p class="muted" style="margin:0;font-size:12.5px">Avec cette seule connexion, elle passe d’un commerce à l’autre (sélecteur en haut de l’app) et voit « Tous ».</p></div>
        <div class="carte liste">${g.progs.map(p => `<div class="ligne"><span class="tuile" style="background:${esc(p.couleur || "#16C172")}">${logoHTML(p)}</span><span class="txt"><b>${esc(p.nom)}</b><span>${magasins(p).length ? esc(magActifs(p).map(m => m.nom).join(", ")) : "aucun magasin"}</span></span>
          <button class="lien" data-ouvre="${esc(p.id)}">Ouvrir</button>${g.progs.length > 1 ? `<button class="lien danger" data-det="${esc(p.id)}">Retirer</button>` : ""}</div>`).join("")}</div>
        <button class="btn-noir moyen" id="gr-ville">${S.plus(20, "#16C172")} Ajouter une ville (copie d’une carte)</button>
        ${libres.length ? `<button class="btn-clair" id="gr-att" style="padding:12px">Rattacher un commerce existant</button>` : ""}
        <button class="btn-clair" id="gr-ren" style="padding:12px">Renommer le groupe</button>
        <div class="petit">Seuls les commerces du même compte (${esc(proprio)}) peuvent être rattachés : leurs cartes clients en dépendent.</div>
      </div>${navAdmin("plus")}</div>`;
    brancherNavAdmin();
    $$("[data-ouvre]").forEach(b => (b.onclick = () => aller("#/admin/c/" + encodeURIComponent(b.dataset.ouvre))));
    $$("[data-det]").forEach(b => (b.onclick = async () => { const p = g.progs.find(x => x.id === b.dataset.det);
      if (!(await confirmer(`Retirer ${p.nom} du groupe ?`, "Sa carte et ses clients ne changent pas. La Propriétaire ne le verra plus dans « Tous ».", "Retirer", true))) return;
      try { await db.doc("fidProgrammes/" + p.id).update({ groupe: FV.delete(), maj: FV.serverTimestamp() }); journal("groupe", `Retiré du groupe « ${g.nom} »`, p); progsAdmin = []; adminGroupes(g.id); } catch (e) { erreur(e); } }));
    $("#gr-ren").onclick = async () => { const n = await demander("Renommer le groupe", g.nom); if (!n) return;
      try { const b = db.batch(); g.progs.forEach(p => b.update(db.doc("fidProgrammes/" + p.id), { groupe: { id: g.id, nom: n } })); await b.commit(); progsAdmin = []; adminGroupes(g.id); } catch (e) { erreur(e); } };
    if ($("#gr-att")) $("#gr-att").onclick = () => {
      const f = feuille(`<h2>Rattacher un commerce</h2><div class="carte liste">${libres.map(p => `<button class="ligne" data-a="${esc(p.id)}"><span class="txt"><b>${esc(p.nom)}</b></span>${S.chev()}</button>`).join("")}</div><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $$("[data-a]", f).forEach(b => (b.onclick = async () => { try { await db.doc("fidProgrammes/" + b.dataset.a).update({ groupe: { id: g.id, nom: g.nom }, maj: FV.serverTimestamp() }); f.remove(); progsAdmin = []; adminGroupes(g.id); } catch (e) { erreur(e); } }));
    };
    $("#gr-ville").onclick = () => {
      const src = g.progs[0];
      const f = feuille(`<h2>Nouvelle ville · ${esc(g.nom)}</h2><p class="muted" style="margin:0;font-size:13px">Nouvelle carte, séparée : même design, même logo, mêmes récompenses (modifiables ensuite). Aucun client copié.</p>
        <label class="champ">Copier la carte de<select id="gv-s">${g.progs.map(p => `<option value="${esc(p.id)}">${esc(p.nom)}</option>`).join("")}</select></label>
        <label class="champ">Ville<input id="gv-v" maxlength="30" placeholder="Kénitra"></label>
        <label class="champ">Nom de la carte<input id="gv-n" maxlength="40" placeholder="${esc(String(g.nom).toUpperCase())} VILLE"></label>
        <label class="champ">Magasins (un par ligne)<textarea id="gv-m" rows="2" placeholder="Kénitra"></textarea></label>
        <p class="err" id="gv-e"></p><button class="btn-noir moyen" id="gv-ok">Créer la carte</button><button class="btn-clair" data-fermer style="padding:12px">Annuler</button>`);
      $("#gv-v", f).oninput = () => { const v = $("#gv-v", f).value.trim(); $("#gv-n", f).placeholder = `${String(g.nom).toUpperCase()} ${v.toUpperCase() || "VILLE"}`; $("#gv-m", f).placeholder = v || "Kénitra"; };
      $("#gv-ok", f).onclick = async () => {
        const ville = $("#gv-v", f).value.trim(), nom = $("#gv-n", f).value.trim() || $("#gv-n", f).placeholder, mags = ($("#gv-m", f).value.trim() || ville).split(/\n+/).map(x => x.trim()).filter(Boolean);
        if (!ville) { $("#gv-e", f).textContent = "Écrivez la ville."; return; }
        const b = $("#gv-ok", f); b.disabled = true; b.textContent = "Création…";
        try { const id = await creerVille(progsAdmin.find(p => p.id === $("#gv-s", f).value) || src, { nom, ville, magasins: mags, groupe: { id: g.id, nom: g.nom } }); f.remove(); progsAdmin = []; toast(`${nom} créée`, true); aller("#/admin/c/" + encodeURIComponent(id)); }
        catch (e) { $("#gv-e", f).textContent = (e && e.message) || "Création impossible."; b.disabled = false; b.textContent = "Créer la carte"; }
      };
    };
  }
  const magsDe = noms => { const out = []; noms.forEach(n => { let id = slugify(n).slice(0, 24) || "magasin"; for (let i = 2; out.some(m => m.id === id); i++) id = slugify(n).slice(0, 22) + "-" + i; out.push({ id, nom: String(n).slice(0, 40), actif: true }); }); return out; };
  // nouvelle carte pour une autre ville : copie du design et des règles (jamais des clients, de l'abonnement ni de la plaque)
  const CHAMPS_COPIE = ["metier", "couleur", "logoData", "logoPng", "logo", "fondMetier", "type", "unite", "objectif", "recompense", "dhParPoint", "minMontant", "plafondCommande", "plafondJour", "paliers", "annivPoints",
    "modeClient", "modeEmploye", "employes", "delaiH", "annivAuto", "annivMessage", "cadeauAnniv", "pack", "parrainAcces", "parrainTampons", "parrainBonus", "parrainPlafond", "lienAvis", "emailMode"];
  async function creerVille(src, { nom, ville, magasins: mags, groupe, id: idVoulu }) {
    if (!src || !src.ownerEmail) throw new Error("Carte d’origine introuvable.");
    let id = idVoulu || slugify(nom);
    for (let i = 2; ; i++) { const [x, y] = await Promise.all([db.doc("fidProgrammes/" + id).get(), db.doc("settings/fidlien-" + id).get()]); if (!x.exists && !y.exists) break; if (idVoulu) throw new Error("Ce commerce existe déjà."); id = slugify(nom) + "-" + i; }
    const data = { nom: String(nom).slice(0, 40), ville: String(ville).slice(0, 30), ownerEmail: String(src.ownerEmail).toLowerCase(), actif: true, groupe, magasins: magsDe(mags), lieux: [], parrainActif: false,
      kiffy: { wallet: !src.kiffy || src.kiffy.wallet !== false, promo: !src.kiffy || src.kiffy.promo !== false, relance: !src.kiffy || src.kiffy.relance !== false, cree: FV.serverTimestamp() },
      copieDe: src.id, createdAt: FV.serverTimestamp(), maj: FV.serverTimestamp() };
    CHAMPS_COPIE.forEach(k => { if (src[k] !== undefined) data[k] = src[k]; });
    await db.doc("fidProgrammes/" + id).set(data);
    const fd = await db.doc("fidFonds/" + src.id).get().catch(() => null);
    if (fd && fd.exists) await db.doc("fidFonds/" + id).set({ ...fd.data(), maj: Date.now() });
    journal("groupe", `Nouvelle ville « ${data.nom} » (copie de ${src.nom})`, { id, nom: data.nom });
    return id;
  }
  // magasins d'un commerce (admin) : ajouter, renommer, désactiver
  function magasinsAdmin(p, apres) {
    const L = magasins(p).map(m => ({ ...m }));
    const f = feuille(`<h2>Magasins · ${esc(p.nom)}</h2><div class="carte liste" id="ma-l"></div>
      <div style="display:flex;gap:8px"><input id="ma-n" maxlength="40" placeholder="Nouveau magasin" style="flex:1;min-width:0;padding:12px;border-radius:12px;border:1px solid var(--bord);font:inherit;font-size:16px"><button class="btn-noir" id="ma-add" style="width:auto;padding:12px 16px">Ajouter</button></div>
      <button class="btn-clair" data-fermer style="padding:12px">Fermer</button>`, { surFermer: apres });
    const enreg = async () => { await db.doc("fidProgrammes/" + p.id).update({ magasins: L, maj: FV.serverTimestamp() }); p.magasins = L.map(m => ({ ...m })); journal("magasins", L.map(m => m.nom + (m.actif === false ? " (désactivé)" : "")).join(", "), p); dessiner(); };
    const dessiner = () => { $("#ma-l", f).innerHTML = L.length ? L.map((m, i) => `<div class="ligne"><span class="txt"><b style="${m.actif === false ? "opacity:.5" : ""}">${esc(m.nom)}</b><span>${m.actif === false ? "désactivé" : "actif"}</span></span><button class="lien" data-r="${i}">Renommer</button><button class="lien${m.actif === false ? "" : " danger"}" data-x="${i}">${m.actif === false ? "Réactiver" : "Désactiver"}</button></div>`).join("") : `<div class="vide" style="padding:8px 0">Aucun magasin.</div>`;
      $$("[data-r]", f).forEach(b => (b.onclick = async () => { const n = await demander("Renommer le magasin", L[+b.dataset.r].nom); if (!n) return; L[+b.dataset.r].nom = n.slice(0, 40); enreg().catch(erreur); }));
      $$("[data-x]", f).forEach(b => (b.onclick = () => { const m = L[+b.dataset.x]; m.actif = m.actif === false; enreg().catch(erreur); })); };
    dessiner();
    $("#ma-add", f).onclick = () => { const n = $("#ma-n", f).value.trim(); if (!n) return; if (L.some(m => slugify(m.nom) === slugify(n))) return toast("Ce magasin existe déjà.");
      const [m] = magsDe([n]); let id = m.id; for (let i = 2; L.some(x => x.id === id); i++) id = m.id + "-" + i; L.push({ ...m, id }); $("#ma-n", f).value = ""; enreg().catch(erreur); };
  }
  // 👥 Jeff de Bruges (une seule fois, à l'ouverture de l'espace NFC WORK) : groupe, magasins de Rabat, carte de Kénitra
  const AMORCE_GROUPES = [{ cle: "groupe-jdb-1", rabat: "jeef-de-bruges-rabat", groupe: { id: "jeff-de-bruges", nom: "Jeff de Bruges" },
    magasins: ["Marjane Hay Riad", "Al Melia", "Centre Ville"], ville: "Rabat", nouvelle: { id: "jeff-de-bruges-kenitra", nom: "JEFF DE BRUGES KÉNITRA", ville: "Kénitra", magasins: ["Kénitra"] } }];
  // ✉️ e-mail obligatoire à l'inscription pour Jeff de Bruges Rabat et Kénitra (une seule fois ; ensuite réglable dans « Modifier la carte »)
  const AMORCE_EMAILS = { cle: "email-jdb-1", pids: ["jeef-de-bruges-rabat", "jeff-de-bruges-kenitra"], mode: "obligatoire" };
  async function amorcerEmails() {
    const ref = db.doc("kiffyAdmin/amorces"), fait = await ref.get().catch(() => null);
    if (fait && fait.exists && fait.data()[AMORCE_EMAILS.cle]) return;
    let tous = true;
    for (const pid of AMORCE_EMAILS.pids) {
      const d = await db.doc("fidProgrammes/" + pid).get({ source: "server" }).catch(() => null);
      if (!d || !d.exists) { tous = false; continue; }
      if (!d.data().emailMode) { await d.ref.update({ emailMode: AMORCE_EMAILS.mode }); journal("reglages", "E-mail du client à l’inscription : obligatoire", { id: pid, nom: d.data().nom }); }
    }
    if (tous) await ref.set({ [AMORCE_EMAILS.cle]: true }, { merge: true });
  }
  // 🔗 Jeff de Bruges (une seule fois, à l'ouverture de l'espace NFC WORK) :
  //  - lien affiché nfcwork.ma/f/jeff-de-bruges-rabat : alias settings/fidlien-… + champ « court » (comme « Nom du lien » de l'Espace).
  //    L'identifiant interne « jeef-de-bruges-rabat » ne change pas : anciens liens, plaques, QR codes et cartes continuent de marcher.
  //  - « Kénitra » avec l'accent dans les textes visibles (nom de la carte, pages NFC WORK), jamais dans les identifiants, liens ou comptes Instagram.
  const AMORCE_JDB = { cle: "jdb-lien-accent-1", lien: { pid: "jeef-de-bruges-rabat", court: "jeff-de-bruges-rabat" }, cartes: ["jeff-de-bruges-kenitra"],
    pages: ["jeff-de-bruges", "jeff-de-bruges-kenitra", "jeff-de-bruges-kenitra-2"] };
  const accentKenitra = s => String(s).replace(/\bKENITRA\b/g, "KÉNITRA").replace(/\bKenitra\b/g, "Kénitra");
  const CLES_TECHNIQUES = new Set(["slug", "id", "type", "theme", "couleur", "langue", "v", "amorce", "instagram", "tiktok", "site", "maps", "lienGoogle", "photo", "og", "email", "tel", "whatsapp"]);
  const accentTextes = (x, k = "") => typeof x === "string" ? (CLES_TECHNIQUES.has(k) || /^(https?:|data:)/.test(x) ? x : accentKenitra(x))
    : Array.isArray(x) ? x.map(v => accentTextes(v, k))
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([kk, v]) => [CLES_TECHNIQUES.has(kk) ? kk : accentKenitra(kk), accentTextes(v, kk)])) : x;
  async function amorcerJdbTextes() {
    const ref = db.doc("kiffyAdmin/amorces"), fait = await ref.get().catch(() => null);
    if (fait && fait.exists && fait.data()[AMORCE_JDB.cle]) return;
    const qui = String(user.email || "").toLowerCase();
    let change = false;
    // lien court de Rabat (on ne remplace jamais un lien déjà choisi, ni le nom d'un autre commerce)
    const { pid, court } = AMORCE_JDB.lien, d = await db.doc("fidProgrammes/" + pid).get({ source: "server" });
    if (d.exists && !d.data().court) {
      const [x, y] = await Promise.all([db.doc("fidProgrammes/" + court).get({ source: "server" }), db.doc("settings/fidlien-" + court).get({ source: "server" })]);
      if (!x.exists && (!y.exists || y.data().pid === pid)) {
        if (!y.exists) await db.doc("settings/fidlien-" + court).set({ pid, maj: FV.serverTimestamp() });   // d'abord l'alias : le nouveau lien marche avant d'être affiché
        await d.ref.update({ court, maj: FV.serverTimestamp() }); change = true;
        journal("lien", `Lien de la carte : nfcwork.ma/f/${court} (l’ancien lien marche toujours)`, { id: pid, nom: d.data().nom });
      }
    }
    // nom des cartes (Wallet et page client mis à jour par les fonctions habituelles)
    for (const c of AMORCE_JDB.cartes) {
      const k = await db.doc("fidProgrammes/" + c).get({ source: "server" }); if (!k.exists) continue;
      const nom = accentKenitra(k.data().nom || "");
      if (nom !== k.data().nom) { await k.ref.update({ nom, maj: FV.serverTimestamp() }); journal("nom", `Nom : ${nom}`, { id: c, nom }); change = true; }
    }
    // pages NFC WORK (profil, employés, avis) + leur nom dans la liste de l'Espace
    for (const slug of AMORCE_JDB.pages) {
      const r = db.doc("settings/page-" + slug), g = await r.get({ source: "server" }); if (!g.exists) continue;
      const j = JSON.parse(g.data().json || "{}"), j2 = accentTextes(j);
      if (JSON.stringify(j2) !== JSON.stringify(j)) await r.update({ json: JSON.stringify(j2), v: String(Date.now()), maj: FV.serverTimestamp(), par: qui });
    }
    const lr = db.doc("settings/pages"), lg = await lr.get({ source: "server" });
    if (lg.exists) {
      const l = JSON.parse(lg.data().json || "[]"), l2 = l.map(x => x && AMORCE_JDB.pages.includes(x.slug) ? { ...x, nom: accentKenitra(x.nom || "") } : x);
      if (JSON.stringify(l2) !== JSON.stringify(l)) await lr.update({ json: JSON.stringify(l2), maj: FV.serverTimestamp(), par: qui });
    }
    await ref.set({ [AMORCE_JDB.cle]: true }, { merge: true });
    if (change) { progsAdmin = []; if ($("#sel-mode") && !selAdmin) adminAccueil(); }   // « Mes commerces » affiché : nouveaux noms tout de suite
  }
  let amorceGroupesFaite = false;
  async function amorcerGroupes() {
    if (amorceGroupesFaite) return; amorceGroupesFaite = true;
    const ref = db.doc("kiffyAdmin/amorces"), fait = await ref.get().catch(() => null);
    const deja = fait && fait.exists ? fait.data() : {};
    for (const A of AMORCE_GROUPES) {
      if (deja[A.cle]) continue;
      const d = await db.doc("fidProgrammes/" + A.rabat).get({ source: "server" }).catch(() => null); if (!d || !d.exists) continue;
      const src = { id: d.id, ...d.data() };
      if (grpId(src) && grpId(src) !== A.groupe.id) continue;   // déjà dans un autre groupe : on ne touche à rien
      const maj = {};
      if (!grpId(src)) maj.groupe = A.groupe;
      if (!magasins(src).length) maj.magasins = magsDe(A.magasins);
      if (!src.ville) maj.ville = A.ville;
      if (Object.keys(maj).length) await d.ref.update(maj);   // invisibles pour les clients (ni Wallet, ni carte)
      const k = await db.doc("fidProgrammes/" + A.nouvelle.id).get({ source: "server" });
      if (!k.exists) await creerVille({ ...src, ...maj }, { ...A.nouvelle, groupe: A.groupe });
      await ref.set({ [A.cle]: true, maj: FV.serverTimestamp() }, { merge: true });
      journal("groupe", `Groupe « ${A.groupe.nom} » : ${src.nom} + ${A.nouvelle.nom}`, src);
      progsAdmin = [];
    }
  }

  /* ---------- créer / modifier un commerce ---------- */
  async function adminCreer(pid) {
    document.body.classList.remove("sombre");
    let ex = null;
    if (pid) { pid = decodeURIComponent(pid); const d = await db.doc("fidProgrammes/" + pid).get().catch(() => null); ex = d && d.exists ? { id: d.id, ...d.data() } : null; if (!ex) return aller("#/admin"); }
    const k0 = ex ? ex.kiffy || {} : {};
    const fd0 = ex ? await db.doc("fidFonds/" + ex.id).get().catch(() => null) : null, fp0 = fd0 && fd0.exists ? fd0.data() : null;
    const s = {
      nom: ex ? ex.nom || "" : "", ville: ex ? ex.ville || "" : "", tel: ex ? ex.telCommerce || "" : "", email: ex ? ex.ownerEmail || "" : "",
      metier: ex && METIERS[ex.metier] ? ex.metier : "cafe", couleur: ex ? ex.couleur || "#16C172" : "#16C172", logoData: ex ? ex.logoData || "" : "", logoPng: ex ? ex.logoPng || "" : "", couleurLogo: "",
      fond: ex ? ex.fondMetier || "" : "", fondPerso: fp0 && fp0.png ? { png: fp0.png, jpg: fp0.jpg || "", deja: true } : null, type: ex && ex.type === "montant" ? "montant" : "visites", objectif: ex ? objectif(ex) : 10, rec: ex ? ex.recompense || "" : "", unite: ex ? ex.unite || "" : "",
      on: { wallet: k0.wallet !== false, anniv: ex ? ex.annivAuto !== false : true, relance: k0.relance !== false, avis: ex ? !!ex.lienAvis : false, employes: ex ? !!ex.employes : true, proche: ex ? !!(ex.lieux && ex.lieux.length) : true, promo: k0.promo !== false, emails: ex ? emailsActifs(ex) : false, essai: ex ? !!ex.essai : false },
      lienAvis: ex ? ex.lienAvis || "" : "", lieux: ex && Array.isArray(ex.lieux) ? ex.lieux : [], formule: k0.formule || "standard",
      emailMode: ex && ["facultatif", "obligatoire"].includes(ex.emailMode) ? ex.emailMode : "off", emailReponse: ex ? ex.emailReponse || "" : "",
      expLocal: ex ? (/^([^@]+)@nfcwork\.ma$/.exec(String(ex.emailExpediteur || "").toLowerCase()) || [])[1] || "" : "", nomExp: ex ? ex.nomExpediteur || "" : "",
      ancien: !!(ex && ex.kiffy && k0.formule !== "pack"), pack: PACKS_KIFFY[k0.pack] ? k0.pack : "pro", periode: k0.periode || "mois", offre: ex ? !!k0.offreFinAnnee : offreDispo()
    };
    if (!s.rec) s.rec = METIERS[s.metier].rec;
    if (!s.unite) s.unite = s.type === "montant" ? "points" : METIERS[s.metier].u;
    const OBJ = { visites: [5, 6, 8, 10, 12, 15], montant: [50, 100, 150, 200, 300, 500] };
    const OPTS = [["wallet", "device-mobile", "Apple Wallet et Google Wallet", "La carte dans le téléphone du client"], ["anniv", "cake", "Anniversaires automatiques", "Message + cadeau le jour J"], ["relance", "zzz", "Relance des absents", "Après 30 jours sans visite"], ["avis", "star", "Avis Google = +1 point", "Plus d’avis pour le commerce"], ["employes", "users", "Mode employé (codes PIN)", "Les employés scannent, c’est tout"], ["proche", "map-pin", "Carte à l’approche (iPhone)", "S’affiche près du commerce"], ["promo", "speakerphone", "Messages promo", "Offres envoyées à tous les clients"], ["emails", "mail", "Option e-mails promo", "Offres par e-mail depuis l’adresse du commerce (désactivée par défaut)"], ["essai", "gift", "Essai gratuit 7 jours", "Avant le premier paiement"]];
    const recs = () => [...new Set([METIERS[s.metier].rec, ...METIERS[s.metier].idees, "1 boisson offerte", "-20 % sur la visite", "Une surprise offerte", s.rec].filter(Boolean))].slice(0, 6);
    const photos = () => [["", "Photo du métier", vignetteMetier(s.metier)], ...["cafe", "gaming", "terrain", "resto"].filter(k => k !== s.metier).slice(0, 4).map(k => [k, nomMetier(k), vignetteMetier(k)]), ["unie", "Couleur unie", ""]];
    const srcFond = () => (s.fondPerso && (s.fondPerso.jpg || s.fondPerso.png)) || (s.fond === "unie" ? "" : photoMetier(s.fond || s.metier));

    app.innerHTML = `<div class="ecran" style="padding-bottom:40px">
      <div class="creer-haut"><div style="display:flex;align-items:center;gap:12px"><a class="retour" href="${ex ? "#/admin/c/" + esc(ex.id) : "#/admin"}" aria-label="Retour">${S.retour()}</a><span class="t" style="font-size:16px;font-weight:700">${ex ? "Modifier la carte" : "Nouveau commerce"}</span><span style="margin-left:auto;font-size:12px;font-weight:700;color:#0E8A51">Aperçu en direct</span></div><div class="apercu" id="ap"></div></div>
      <div class="page" style="padding:4px 16px 40px;gap:12px">
        <section class="section"><b>1 · Le commerce</b>
          <div style="display:flex;gap:12px;align-items:center"><label class="logo-btn" id="lg" style="display:flex;align-items:center;justify-content:center;cursor:pointer">${s.logoData ? `<img src="${esc(s.logoData)}" alt="">` : "+ Logo"}<input type="file" accept="image/*" id="lg-f" hidden></label><label class="champ" style="flex:1">Nom<input id="c-nom" maxlength="60" value="${esc(s.nom)}" placeholder="Café des Amis"></label></div>
          <div class="grille2"><label class="champ">Ville<input id="c-ville" maxlength="40" value="${esc(s.ville)}" placeholder="Kénitra"></label><label class="champ">Téléphone<input id="c-tel" type="tel" maxlength="20" value="${esc(s.tel)}" placeholder="06…"></label></div>
          <label class="champ">E-mail du gérant<input id="c-mail" type="email" autocapitalize="off" value="${esc(s.email)}" placeholder="gerant@commerce.ma"></label></section>
        <section class="section"><b>2 · Métier <span>(photo et récompense proposées)</span></b><div class="grille3" id="mt">${Object.entries(METIERS).map(([k, m]) => `<button class="metier" data-m="${k}">${AVEC_PHOTO(k) ? `<img src="${vignetteMetier(k)}" alt="" loading="lazy">` : `<span class="sans" style="display:flex;align-items:center;justify-content:center">${ic(m.ico, 20)}</span>`}${esc(m.nom)}</button>`).join("")}</div></section>
        <section class="section"><b>3 · Couleur de la carte</b><div class="couleurs" id="cl">${COULEURS.map(x => `<button data-c="${x}" style="background:${x}" aria-label="Couleur ${x}"></button>`).join("")}</div>
          <div style="display:flex;gap:8px"><button class="btn-clair" id="cl-logo">${ic("palette", 16)} Couleur du logo</button><button class="btn-clair" id="cl-code">${ic("hash", 16)} Code couleur</button></div></section>
        <section class="section"><b>4 · Photo derrière les tampons</b><div class="grille3" id="ph"></div>
          <label class="pointille" style="cursor:pointer">${ic("camera", 18)} Photo personnalisée (remplace la photo du métier)<input type="file" accept="image/*" id="ph-f" hidden></label>
          <small class="muted" style="font-size:12px;margin-top:-4px">Idéal : 1125 × 369 px, sujet au centre, sans texte. La photo est recadrée au centre et compressée automatiquement.</small></section>
        <section class="section"><b>5 · Le programme</b>
          <div class="seg"><button data-t="visites">Tampons (visites)</button><button data-t="montant">Points (montant)</button></div>
          <div style="font-size:13px;font-weight:700">Objectif <span class="muted" style="font-weight:500" id="obj-aide"></span></div><div class="choix" id="ob"></div>
          <div style="font-size:13px;font-weight:700">Récompense</div><div class="choix rec" id="rc"></div>
          <label class="champ" style="font-weight:600">Autre récompense<input id="rc-x" maxlength="80" value="${esc(s.rec)}"></label></section>
        <section class="section" style="gap:2px"><b style="margin-bottom:8px">6 · Fonctions à activer</b><div id="op"></div></section>
        <section class="section" style="gap:10px"><b>7 · E-mail du client à l’inscription</b>
          <div class="seg" id="em-mode"><button data-em="off">Désactivé</button><button data-em="facultatif">Facultatif</button><button data-em="obligatoire">Obligatoire</button></div>
          <small class="muted" style="font-size:12px" id="em-aide"></small>
          <label class="champ" style="font-weight:600">E-mail de réponse aux promos<input id="em-rep" type="email" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="120" value="${esc(s.emailReponse)}" placeholder="${esc(s.email || "contact@commerce.ma")}"></label>
          <small class="muted" style="font-size:12px">Quand un client répond à un e-mail promo, la réponse arrive ici. Vide = l’e-mail du gérant.</small>
          <label class="champ" style="font-weight:600">Adresse d’envoi des promos<span class="champ-dom"><input id="em-exp" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40" value="${esc(s.expLocal)}" placeholder="${esc(expAuto(ex, s.nom))}"><span>@nfcwork.ma</span></span></label>
          <small class="muted" style="font-size:12px">Les clients voient cette adresse. Vide = créée automatiquement depuis le nom, sans accents ni espaces, jamais en double. Seul NFC WORK peut la changer.</small>
          <label class="champ" style="font-weight:600">Nom affiché de l’expéditeur<input id="em-nom" maxlength="70" value="${esc(s.nomExp)}" placeholder="${esc((ex && ex.groupe && ex.groupe.id && ex.groupe.nom) || s.nom || "Nom du commerce")}"></label>
          <small class="muted" style="font-size:12px">Vide = le nom du commerce (ou du groupe, ex. « Jeff de Bruges » pour Rabat et Kénitra).</small></section>
        <section class="section" style="gap:10px"><b>8 · ${PRIX ? "Abonnement et plaque" : "Plaque"}</b>
          ${PRIX ? (s.ancien ? `<div class="kv" style="font-size:14px"><span>Formule actuelle (conservée)</span><b>${s.formule === "offre" ? "Offre fin d’année 2025" : "Standard"} · ${esc(k0.mensuel || TARIF.mensuel)} DH / mois</b></div>
            <div class="muted" style="font-size:12.5px">Ce commerce garde son tarif actuel. Les packs Essentiel / Pro sont pour les nouveaux abonnements.</div>`
          : `<div class="seg" id="ab-pack"><button data-pk="essentiel">Essentiel</button><button data-pk="pro">Pro · parrainage</button></div>
          <div class="seg" id="ab-per"><button data-per="mois">Mensuel</button><button data-per="6mois">6 mois</button><button data-per="an">Annuel</button></div>
          ${!ex && offreDispo() ? `<label class="kv" style="font-size:14px"><span>Offre fin d’année · ${OFFRE_FIN_ANNEE.prix} DH une fois<br><span class="muted" style="font-size:12px">plaque, stickers, installation, décembre offert · abonnement dès janvier 2027</span></span><input type="checkbox" id="ab-offre" style="width:22px;height:22px"${s.offre ? " checked" : ""}></label>` : ""}
          <div class="kv" style="font-size:14px"><span>Abonnement</span><b id="ab-prix"></b></div>
          <div class="kv" style="font-size:14px"><span>Premier paiement</span><b id="ab-premier"></b></div>
          <div class="muted" style="font-size:12px">Plaque supplémentaire : ${OFFRE_FIN_ANNEE.plaqueSupp} DH.</div>`) : ""}
          <div class="plaque-ligne">${ic("qrcode", 20)}<span style="flex:1" id="pl-txt"><b>Plaque Kiffy</b> · scannez la plaque à installer</span><button class="lien" id="pl-scan">Scanner</button></div></section>
        <p class="err" id="c-err"></p>
        <button class="btn-noir" id="c-ok">${ex ? "Enregistrer" : "Créer et envoyer l’accès au gérant"}</button>
      </div></div>`;

    const dessine = () => {
      const col = s.couleur, ink = clair(col) ? "#0A0A0A" : "#FFFFFF", obj = s.objectif, u = s.unite || "visites", fond = srcFond(), tamp = s.type === "visites" && obj <= 15;
      const plein = Math.min(7, obj - 1);
      $("#ap").style.background = col;
      $("#ap").innerHTML = `<div class="h"><span class="lg">${s.logoData ? `<img src="${esc(s.logoData)}" alt="">` : esc(initiale(s.nom || "C"))}</span><span class="nm" style="color:${ink}">${esc(s.nom || "Nom du commerce")}</span><span class="u" style="color:${ink}">${esc(u.toUpperCase())}<span>${tamp ? plein : Math.round(obj * .7)} / ${obj}</span></span></div>
        ${bandeauApercu(col, s.type === "montant" ? 0 : obj, plein, fond, s.logoData, Math.round(obj * .7) / obj)}
        <div class="bas" style="color:${ink}"><span><small>RÉCOMPENSE</small><b>${esc(s.rec || "—")}</b></span><span style="text-align:right"><small>IL VOUS MANQUE</small><b>${tamp ? obj - plein : obj - Math.round(obj * .7)} ${esc(u)}</b></span></div>`;
      $$("#mt [data-m]").forEach(b => b.classList.toggle("on", b.dataset.m === s.metier));
      $$("#cl [data-c]").forEach(b => b.classList.toggle("on", b.dataset.c.toLowerCase() === col.toLowerCase()));
      $("#ph").innerHTML = photos().map(([k, l, src]) => `<button class="photo-choix${!s.fondPerso && s.fond === k ? " on" : ""}" data-p="${k}">${src ? `<img src="${esc(src)}" alt="">` : ""}<span>${esc(l)}</span></button>`).join("") + (s.fondPerso ? `<button class="photo-choix on" data-p="perso"><img src="${esc(s.fondPerso.jpg || s.fondPerso.png)}" alt=""><span>Photo personnalisée</span></button>` : "");
      $$("#ph [data-p]").forEach(b => (b.onclick = () => { if (b.dataset.p === "perso") return; s.fond = b.dataset.p; s.fondPerso = null; dessine(); }));
      $$(".seg [data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === s.type));
      $$("#ab-pack [data-pk]").forEach(b => b.classList.toggle("on", b.dataset.pk === s.pack));
      $$("#ab-per [data-per]").forEach(b => b.classList.toggle("on", b.dataset.per === s.periode));
      $$("#em-mode [data-em]").forEach(b => b.classList.toggle("on", b.dataset.em === s.emailMode));
      $("#em-aide").textContent = s.emailMode === "off" ? "Le formulaire ne demande pas l’e-mail." : `Champ e-mail ${s.emailMode} + case « J’accepte de recevoir les offres… » (jamais cochée d’avance).`;
      if ($("#ab-prix")) {
        const pk = PACKS_KIFFY[s.pack], per = PERIODES_KIFFY[s.periode];
        $("#ab-prix").textContent = `${pk.nom} · ${pk[s.periode]} DH / ${per.court}`;
        $("#ab-premier").textContent = s.offre && !ex ? `${OFFRE_FIN_ANNEE.prix} DH maintenant, puis ${pk[s.periode]} DH en janvier 2027` : ex ? "déjà facturé" : `${pk[s.periode]} DH ce mois-ci`;
      }
      $("#obj-aide").textContent = s.type === "montant" ? "(points · 10 DH = 1 point)" : "(visites)";
      $("#ob").innerHTML = OBJ[s.type].map(n => `<button class="${n === s.objectif ? "on" : ""}" data-o="${n}">${n}</button>`).join("");
      $$("#ob [data-o]").forEach(b => (b.onclick = () => { s.objectif = +b.dataset.o; dessine(); }));
      $("#rc").innerHTML = recs().map(t => `<button class="${t === s.rec ? "on" : ""}" data-r="${esc(t)}">${esc(t)}</button>`).join("");
      $$("#rc [data-r]").forEach(b => (b.onclick = () => { s.rec = b.dataset.r; $("#rc-x").value = s.rec; dessine(); }));
      $("#op").innerHTML = OPTS.map(([k, i, t, d]) => `<button class="fonction" data-k="${k}"><span class="ico">${ic(i, 20)}</span><span class="txt"><b>${esc(t)}</b><small>${esc(d)}</small></span><span class="inter p${s.on[k] ? " on" : ""}"></span></button>
        ${k === "avis" && s.on.avis ? `<div class="sous-champ"><label class="champ" style="font-weight:600">Lien « laisser un avis » Google<input id="av" value="${esc(s.lienAvis)}" placeholder="https://g.page/r/…/review" autocapitalize="off"></label></div>` : ""}
        ${k === "proche" && s.on.proche ? `<div class="sous-champ" style="display:flex;align-items:center;gap:10px;font-size:12.5px;color:#5B665F"><span style="flex:1">${s.lieux.length ? `${s.lieux.length} adresse${s.lieux.length > 1 ? "s" : ""} enregistrée${s.lieux.length > 1 ? "s" : ""}` : "Aucune adresse : sur place, touchez « Je suis au commerce »"}</span><button class="lien" id="ici">Je suis au commerce</button></div>` : ""}
        ${k === "essai" && s.on.essai ? `<div class="sous-champ" style="font-size:12.5px;color:#5B665F">Fin de l’essai : ${new Date(ex && ex.expire ? ex.expire : jourPlus(7)).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</div>` : ""}`).join("");
      $$("#op [data-k]").forEach(b => (b.onclick = () => { s.on[b.dataset.k] = !s.on[b.dataset.k]; dessine(); }));
      if ($("#av")) $("#av").oninput = e => (s.lienAvis = e.target.value.trim());
      if ($("#ici")) $("#ici").onclick = () => {
        if (!navigator.geolocation) { toast("Position non disponible."); return; }
        navigator.geolocation.getCurrentPosition(pos => { s.lieux = [...s.lieux, { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) }].slice(-10); toast("Adresse ajoutée"); dessine(); }, () => toast("Autorisez la position."), { enableHighAccuracy: true, timeout: 15000 });
      };
    };
    const champ = (id, k) => ($(id).oninput = e => { s[k] = e.target.value; if (k === "nom") dessine(); });
    champ("#c-nom", "nom"); champ("#c-ville", "ville"); champ("#c-tel", "tel"); champ("#c-mail", "email");
    $("#rc-x").oninput = e => { s.rec = e.target.value; dessine(); };
    $$("#mt [data-m]").forEach(b => (b.onclick = () => { const m = METIERS[b.dataset.m]; s.metier = b.dataset.m; s.rec = m.rec; s.unite = s.type === "montant" ? "points" : m.u; s.fond = ""; $("#rc-x").value = s.rec; dessine(); }));
    $$("#cl [data-c]").forEach(b => (b.onclick = () => { s.couleur = b.dataset.c; dessine(); }));
    $("#cl-logo").onclick = () => { if (s.couleurLogo) { s.couleur = s.couleurLogo; dessine(); } else toast("Ajoutez d’abord le logo (section 1)."); };
    $("#cl-code").onclick = () => {
      const f = feuille(`<h2>Code couleur</h2><label class="champ">Couleur (#RRGGBB)<input id="hx" maxlength="7" value="${esc(s.couleur)}" autocapitalize="off"></label><input type="color" id="hx2" value="${esc(s.couleur)}" style="width:100%;height:48px;border:0;background:none"><button class="btn-noir moyen" id="hx-ok">Appliquer</button>`);
      $("#hx2", f).oninput = e => ($("#hx", f).value = e.target.value);
      $("#hx-ok", f).onclick = () => { const v = $("#hx", f).value.trim(); if (!/^#[0-9a-f]{6}$/i.test(v)) { toast("Format : #16C172"); return; } s.couleur = v.toUpperCase(); f.remove(); dessine(); };
    };
    const surLogo = async e => { const fi = e.target.files[0]; if (!fi) return; try { const r = await lireLogo(fi); s.logoData = r.data; s.logoPng = r.png; s.couleurLogo = r.couleur; $("#lg").innerHTML = `<img src="${r.data}" alt=""><input type="file" accept="image/*" id="lg-f" hidden>`; $("#lg-f").onchange = surLogo; if (r.couleur) { s.couleur = r.couleur.toUpperCase(); toast("Couleur du logo appliquée"); } dessine(); } catch (x) { toast("Logo illisible : JPG ou PNG."); } };
    $("#lg-f").onchange = surLogo;
    $("#ph-f").onchange = async e => { const fi = e.target.files[0]; if (!fi) return; try { s.fondPerso = await lireFond(fi); dessine(); } catch (x) { toast("Photo illisible ou trop lourde."); } e.target.value = ""; };
    $$(".seg [data-t]").forEach(b => (b.onclick = () => { s.type = b.dataset.t; s.objectif = s.type === "montant" ? 200 : 10; s.unite = s.type === "montant" ? "points" : METIERS[s.metier].u; dessine(); }));
    $$("#ab-pack [data-pk]").forEach(b => (b.onclick = () => { s.pack = b.dataset.pk; dessine(); }));
    $$("#ab-per [data-per]").forEach(b => (b.onclick = () => { s.periode = b.dataset.per; dessine(); }));
    $$("#em-mode [data-em]").forEach(b => (b.onclick = () => { s.emailMode = b.dataset.em; dessine(); }));
    $("#em-rep").oninput = e => (s.emailReponse = e.target.value);
    $("#em-exp").oninput = e => (s.expLocal = e.target.value);
    $("#em-nom").oninput = e => (s.nomExp = e.target.value);
    if ($("#ab-offre")) $("#ab-offre").onchange = e => { s.offre = e.target.checked; dessine(); };
    $("#pl-scan").onclick = async () => { const c = await scannerPlaque(); if (!c) return; s.plaque = c; $("#pl-txt").innerHTML = `<b>Plaque ${esc(c)}</b> · sera liée à la création`; $("#pl-scan").textContent = "Changer"; };
    dessine();

    $("#c-ok").onclick = async () => {
      const err = $("#c-err"), b = $("#c-ok"); err.textContent = "";
      const email = s.email.trim().toLowerCase();
      if (!s.nom.trim()) { err.textContent = "Écrivez le nom du commerce."; return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "E-mail du gérant invalide."; return; }
      if (s.on.avis && !/^https:\/\//.test(s.lienAvis)) { err.textContent = "Collez le lien Google « laisser un avis » (https://…), ou désactivez Avis Google."; return; }
      if (String(s.emailReponse || "").trim() && !/^[a-z0-9._%+'-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,}$/.test(String(s.emailReponse).trim().toLowerCase())) { err.textContent = "E-mail de réponse aux promos invalide."; return; }
      const expLocal = String(s.expLocal || "").trim().toLowerCase().replace(/@nfcwork\.ma$/, "");
      if (expLocal && (!EXP_OK.test(expLocal) || EXP_RESERVEES.has(expLocal))) { err.textContent = EXP_RESERVEES.has(expLocal) ? `« ${expLocal} » est réservée : choisissez une autre adresse d’envoi.` : "Adresse d’envoi : lettres minuscules sans accents, chiffres, point ou tiret (3 à 40)."; return; }
      let limOpt = null;
      if (s.on.emails && !(ex && emailsActifs(ex))) {
        try { limOpt = await limitePourOption(ex ? { ...ex, kiffy: { ...(ex.kiffy || {}), emails: true } } : { id: "__nouveau__", nom: s.nom }); }
        catch (x) { err.textContent = x.message; return; }
      }
      b.disabled = true; b.textContent = "Enregistrement…";
      const m = METIERS[s.metier];
      const data = {
        metier: s.metier, nom: s.nom.trim().slice(0, 60), ville: s.ville.trim().slice(0, 40), telCommerce: s.tel.trim().slice(0, 20), ownerEmail: email,
        couleur: s.couleur, logoData: s.logoData, logo: "", logoPng: s.logoPng, type: s.type, objectif: s.objectif, unite: (s.unite || m.u).slice(0, 30), dhParPoint: 10,
        recompense: s.rec.trim().slice(0, 80) || m.rec, employes: s.on.employes, annivAuto: s.on.anniv, lienAvis: s.on.avis ? s.lienAvis : "",
        lieux: s.on.proche ? s.lieux : [], fondMetier: s.fondPerso ? "" : s.fond,
        kiffy: { wallet: s.on.wallet, relance: s.on.relance, promo: s.on.promo, emails: !!s.on.emails,
          ...(s.ancien ? { formule: s.formule, installation: k0.installation != null ? k0.installation : (s.formule === "offre" ? TARIF.offre : TARIF.installation), mensuel: k0.mensuel != null ? k0.mensuel : TARIF.mensuel }
            : { formule: "pack", pack: s.pack, periode: s.periode, prix: PACKS_KIFFY[s.pack][s.periode], mensuel: PACKS_KIFFY[s.pack].mois,
                ...(ex && k0.formule === "pack" ? {} : { offreFinAnnee: !!s.offre, installation: s.offre ? OFFRE_FIN_ANNEE.prix : 0, debutAbo: s.offre ? OFFRE_FIN_ANNEE.debutAbo : moisCle() }) }), ...(ex && ex.kiffy && ex.kiffy.cree ? {} : { cree: FV.serverTimestamp() }) },
        maj: FV.serverTimestamp()
      };
      if ((ex && ["facultatif", "obligatoire"].includes(ex.emailMode) ? ex.emailMode : "off") !== s.emailMode) data.emailMode = s.emailMode;   // écrit seulement s'il change
      const repMail = String(s.emailReponse || "").trim().toLowerCase();
      if (repMail !== ((ex && ex.emailReponse) || "")) data.emailReponse = repMail;
      const nomExp = String(s.nomExp || "").trim().slice(0, 70);
      if (nomExp !== ((ex && ex.nomExpediteur) || "")) data.nomExpediteur = nomExp;
      if (!s.ancien) data.pack = s.pack;   // nouvel abonnement : le pack choisi donne ses fonctions (modifiable ensuite dans la fiche)
      // Apple Wallet n'accepte que le PNG : logoPng toujours fabriqué à partir du logo (comme l'Espace)
      if (data.logoData && !/^data:image\/png;base64,/.test(data.logoPng || "")) { try { const bl = await (await fetch(data.logoData)).blob(); data.logoPng = (await lireLogo(new File([bl], "logo", { type: bl.type }))).png; } catch (x) {} }
      if (!data.logoData) data.logoPng = "";
      if (s.on.essai && !(ex && ex.essai)) Object.assign(data, { essai: true, expire: jourPlus(7), preavis: jourPlus(5) });
      if (!s.on.essai && ex && ex.essai) Object.assign(data, { essai: false, expire: "", preavis: "" });
      try {
        let id = ex && ex.id;
        if (!ex) {
          const base = slugify(data.nom); id = base; let i = 2;
          for (;;) { const [x, y] = await Promise.all([db.doc("fidProgrammes/" + id).get(), db.doc("settings/fidlien-" + id).get().catch(() => ({ exists: false }))]); if (!x.exists && !y.exists) break; id = base + "-" + i++; }
          Object.assign(data, { modeClient: "commercant", delaiH: 3, modeEmploye: "visite", actif: true, cadeauAnniv: "", annivMessage: "", createdAt: FV.serverTimestamp() });
        }
        // 📮 adresse d'envoi changée : réservée d'abord (jamais deux commerces sur la même adresse ; un groupe la partage)
        const ancienExp = s0Exp(ex);
        if (expLocal && expLocal !== ancienExp) {
          const cle = ex && ex.groupe && typeof ex.groupe === "object" && ex.groupe.id ? "g:" + ex.groupe.id : "p:" + id, r = db.doc("kiffyAdmin/exp-" + expLocal);
          const pris = await db.runTransaction(async t => { const x = await t.get(r); if (x.exists && x.data().cle !== cle) return x.data().nom || "un autre commerce"; if (!x.exists) t.set(r, { cle, pid: id, nom: nomExp || data.nom, le: FV.serverTimestamp() }); return ""; });
          if (pris) throw Object.assign(new Error(`L’adresse ${expLocal}@nfcwork.ma est déjà utilisée par ${pris}.`), { champ: true });
          data.emailExpediteur = expLocal + "@nfcwork.ma";
          if (ancienExp && cle.startsWith("p:")) await db.runTransaction(async t => { const o = db.doc("kiffyAdmin/exp-" + ancienExp), x = await t.get(o); if (x.exists && x.data().cle === cle) t.delete(o); }).catch(() => {});
        } else if (!expLocal && ancienExp) data.emailExpediteur = "";   // vide : le serveur la recrée depuis le nom au prochain envoi
        if (limOpt) { if (limOpt.cle === "p:__nouveau__") limOpt.cle = "p:" + id; await enregistrerLimiteOption(limOpt); }
        await db.doc("fidProgrammes/" + id).set(data, { merge: true });
        if (!!s.on.emails !== !!(ex && emailsActifs(ex))) journal("emails", s.on.emails ? `Option e-mails activée${limOpt ? ` (limite ${limOpt.lim} par ${limOpt.periode})` : ""}` : "Option e-mails désactivée", { id, nom: data.nom });
        if (s.fondPerso && !s.fondPerso.deja) await db.doc("fidFonds/" + id).set({ png: s.fondPerso.png, jpg: s.fondPerso.jpg, maj: Date.now(), ownerEmail: email });
        else if (s.fondPerso) { if (String((fp0 || {}).ownerEmail || "").toLowerCase() !== email) await db.doc("fidFonds/" + id).update({ ownerEmail: email }); }
        else if (fp0) await db.doc("fidFonds/" + id).delete().catch(() => {});   // seulement si on a choisi une autre photo à la place
        if (ex && String(ex.ownerEmail || "").toLowerCase() !== email) {   // nouvel e-mail : cartes et employés suivent (comme l'Espace)
          for (const col of ["fidCartes", "fidEmployes", "fidClients"]) { const q = await db.collection(col).where("pid", "==", id).get(); for (const d of q.docs) await d.ref.update({ ownerEmail: email }); }
        }
        if (s.plaque) { try { await lierPlaque(s.plaque, id, data.nom); } catch (e) { erreur(e); } }
        if (!ex) {
          // nouveau pack : avec l'offre, 149 DH une fois (installation) ; sans l'offre, pas de frais d'installation (à confirmer par NFC WORK)
          if (PRIX && data.kiffy.installation > 0) await db.doc(`kiffyPaiements/${id}-installation`).set({ pid: id, mois: "installation", libelle: data.kiffy.offreFinAnnee ? "Offre fin d’année (plaque, stickers, installation, décembre offert)" : "Installation", montant: data.kiffy.installation, paye: false, cree: FV.serverTimestamp() });
          b.textContent = "Envoi de l’accès…";
          const ok = await envoyerAcces({ id, ownerEmail: email });
          if (!ok) toast("Commerce créé. L’accès n’est pas parti : utilisez « Renvoyer l’accès ».", true);
          journal("creation", "Commerce créé · " + email, { id, nom: data.nom });
        } else { toast("Carte enregistrée (les Wallet se mettent à jour tout seuls)", true); journal("design", "Carte modifiée (design, règle, options)", { id, nom: data.nom }); }
        progsAdmin = []; aller("#/admin/c/" + encodeURIComponent(id));
      } catch (e) { if (e && e.champ) err.textContent = e.message; else erreur(e); b.disabled = false; b.textContent = ex ? "Enregistrer" : "Créer et envoyer l’accès au gérant"; }
    };
  }
  // 🎟️ bandeau de l'aperçu = même dessin que la vraie carte Apple Wallet (wallet/worker.js : strip 750 × 246, grille(), tampons, voile de la photo).
  // Positions en % du bandeau : 5 tampons sur 1 rang, 6 / 8 / 10 / 12 / 15 sur 2 rangs, comme sur l'iPhone.
  const STRIP = { W: 750, H: 246 };
  const grilleTampons = obj => { const rangs = obj <= 5 ? 1 : 2, cols = Math.ceil(obj / rangs), cw = (STRIP.W - 70) / cols, ch = (STRIP.H - 26) / rangs; return { cols, cw, ch, r: Math.min(cw, ch) * 0.39 }; };
  const rgbDe = hex => { const h = String(hex || "#16C172").replace("#", ""); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); };
  const mixRgb = (a, c, t) => a.map((v, i) => Math.round(v * (1 - t) + c[i] * t));
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function bandeauApercu(col, obj, plein, photo, logo, partPoints) {
    const fond = rgbDe(col), tampons = obj > 0 && obj <= 20, pale = !photo && clair(col);
    const encre = pale ? mixRgb(fond, [0, 0, 0], 0.6) : [255, 255, 255], coche = clair(col) ? mixRgb(fond, [0, 0, 0], 0.45) : fond, teinte = mixRgb(fond, [0, 0, 0], 0.45);
    const fondCss = photo ? `background:${col}` : `background:radial-gradient(69.3% 211% at 16% -24.4%, rgba(255,255,255,.18), rgba(255,255,255,0)), linear-gradient(180deg, ${rgba(mixRgb(fond, [255, 255, 255], 0.06), 1)}, ${rgba(mixRgb(fond, [0, 0, 0], 0.32), 1)})`;
    const pc = (v, t) => (v / t * 100).toFixed(3) + "%";
    let dedans = "";
    if (tampons) {
      const { cols, cw, ch, r } = grilleTampons(obj);
      dedans = Array.from({ length: obj }, (_, i) => {
        const cx = 35 + cw * (i % cols + 0.5), cy = 13 + ch * (Math.floor(i / cols) + 0.5), full = i < plein, last = i === obj - 1;
        const pos = `left:${pc(cx - r, STRIP.W)};top:${pc(cy - r, STRIP.H)};width:${pc(2 * r, STRIP.W)}`;
        if (full) return `<span class="tw plein" data-t="${i}" style="${pos};--c:${rgba(coche, 1)}">${last ? S.cadeau(14, rgba(coche, 1)) : logo ? logoTampon(logo, col) : S.coche(14, rgba(coche, 1))}</span>`;
        return `<span class="tw" data-t="${i}" style="${pos};background:${rgba(encre, .08)};border-color:${rgba(encre, .8)}">${last ? S.cadeau(14, rgba(encre, 1)) : ""}</span>`;
      }).join("");
    } else {
      const t = Math.max(0, Math.min(1, partPoints || 0));
      dedans = `<i class="jauge-w" style="background:${rgba(encre, .22)}"><i style="width:${(t * 100).toFixed(1)}%;background:${pale ? rgba(encre, 1) : "#FFFFFF"}"></i></i>
        <span class="tw cadeau-w" style="border-color:${rgba(encre, .8)}">${S.cadeau(14, rgba(encre, 1))}</span>`;
    }
    return `<div class="bd bd-w" style="${fondCss}">${photo ? `<img src="${esc(photo)}" alt=""><div class="voile" style="background:linear-gradient(180deg, ${rgba(teinte, .5)}, ${rgba(teinte, .7)})"></div>` : ""}${dedans}</div>`;
  }
  // 📮 adresse d'envoi des promos (mêmes règles que le serveur, functions/emails.js)
  const EXP_OK = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9.-]{1,38}[a-z0-9])$/;
  const EXP_RESERVEES = new Set(["promo", "contact", "admin", "administrateur", "info", "infos", "support", "aide", "help", "hello", "bonjour", "noreply", "nepasrepondre",
    "postmaster", "abuse", "hostmaster", "webmaster", "mailerdaemon", "root", "security", "securite", "dmarc", "bounce", "bounces", "nfcwork", "kiffy", "facture", "factures",
    "facturation", "compta", "comptabilite", "commercial", "vente", "ventes", "rh", "jobs", "recrutement", "test", "tests", "demo", "wallet", "apple", "google", "brevo"]);
  const s0Exp = ex => (/^([^@]+)@nfcwork\.ma$/.exec(String((ex && ex.emailExpediteur) || "").toLowerCase()) || [])[1] || "";
  const expAuto = (ex, nom) => String((ex && ex.groupe && ex.groupe.id && ex.groupe.nom) || nom || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30) || "automatique";

  /* ---------------- espace NFC WORK : module kiffy-admin.js ---------------- */
  const K = {
    $, $$, esc, app, db, auth, FV, TS, ic, S, toast, erreur, ms, moisCle, moisPlus, nomMois, jourPlus, ilya, quand, dateCourte, initiale, prenom, masque, rid,
    feuille, confirmer, aller, appel, logoHTML, clair, nomMetier, objectif, unite, statut, impayes, etat, navAdmin, brancherNavAdmin, chargerAdmin, journal, fichier, csv, chargerJs,
    SITE, WHATSAPP, WALLET, APPLE_WS, TARIF, NOMS_PACK, packDe, parrainPermis, PACKS_KIFFY, PERIODES_KIFFY, OFFRE_FIN_ANNEE, moisEntre, NATIF, PRIX,
    emailsActifs, cleLimite, reglagesEmails, limiteDe, entitesEmails, LIMITE_COMMERCE, basculerEmails, feuilleOptionEmails, factureDue,
    get user() { return user; }, get progs() { return progsAdmin; }, get archives() { return progsArchives; }, get cartes() { return cartesTout; }, get paiements() { return paiementsAdmin; },
    faceAdmin: { dispo: () => !!FN(), actif: () => faceOk(), activer: () => proposerFaceId(true), desactiver: () => { lsSet("kiffy-face-admin", null); lsSet("kiffy-face-admin-non", "1"); } },
    nouveauCodeAdmin: async () => { await db.doc("kiffyAdmin/securite").delete(); ssSet("kiffy-admin-ok", null); route(); },
    seDeconnecter: () => seDeconnecter()
  };
  ADM = window.KiffyAdminModule ? window.KiffyAdminModule(K) : null;

  /* ---------------- PWA ---------------- */
  if ("serviceWorker" in navigator && location.protocol === "https:" && !NATIF) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});
})();
