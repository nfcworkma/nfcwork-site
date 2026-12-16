/* =========================================================
   KIFFY · page de présentation (nfcwork.ma/carte-fidelite)
   3D en CSS (aucune librairie) : iPhone + carte Wallet, souris / inclinaison, histoire au défilement.
   Formulaire → Firestore (kiffyDemandes) par l'API REST ; en aperçu local → émulateur (projet demo-kiffy).
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const WA = "212697944259";   // WhatsApp Kiffy (jamais le numéro NFC WORK)
  const waLien = t => `https://wa.me/${WA}?text=${encodeURIComponent(t)}`;
  const PROD = /(^|\.)nfcwork\.ma$/.test(location.hostname);
  // version statique : mouvement réduit demandé, ou appareil modeste / économie de données
  const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const modeste = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) || (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.connection && navigator.connection.saveData);
  const STATIQUE = reduit || !!modeste;
  if (STATIQUE) document.documentElement.classList.add("statique");

  /* ---------- icônes (Tabler, licence MIT, simplifiées) ---------- */
  const svg = (d, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w || 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICO = {
    telephone: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
    tampon: svg('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>'),
    cadeau: svg('<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M12 8v13M5.5 12v7a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>'),
    gateau: svg('<path d="M3.5 20h17M5 20v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7M5 15.5c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 5 0M12 11V7.5M12 4.5l.01 0"/>'),
    cloche: svg('<path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3l2 3H4l2-3v-3a7 7 0 0 1 4-6M9 17v1a3 3 0 0 0 6 0v-1"/>'),
    palette: svg('<path d="M12 21a9 9 0 0 1 0-18c4.97 0 9 3.6 9 8 0 2.5-2 4-4.5 4H15a2 2 0 0 0-1.4 3.4A1.7 1.7 0 0 1 12 21"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/>'),
    graphique: svg('<path d="M4 19h16M7 16V11M12 16V7M17 16v-3"/>'),
    nfc: svg('<path d="M9.5 8.5a5 5 0 0 1 0 7M12.5 6a8.5 8.5 0 0 1 0 12M15.5 3.5a12 12 0 0 1 0 17M6.5 11a1.5 1.5 0 0 1 0 2"/>'),
    boutique: svg('<path d="M3.5 21h17M4.5 21V10M19.5 21V10M3 7l2-4h14l2 4a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0M9.5 21v-5h5v5"/>'),
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2m4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3"/></svg>',
    coche: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.8),
    cadeauPlein: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 8h-2.2A3 3 0 0 0 12 4.2 3 3 0 0 0 6.2 8H4a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h.5v7a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7h.5a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1M9 5.5A1.5 1.5 0 0 1 10.5 7v1H9a1.5 1.5 0 0 1 0-3m4.5 1.5A1.5 1.5 0 1 1 15 8.5h-1.5zM6.5 13h4.5v7h-4.5zm6.5 7v-7h4.5v7z"/></svg>'
  };
  $$("[data-ico]").forEach(e => { if (ICO[e.dataset.ico]) e.innerHTML = ICO[e.dataset.ico]; });

  /* ---------- métiers (mêmes clés et récompenses que l'app Kiffy) ---------- */
  const M = (nom, rec, idees) => ({ nom, rec, idees });
  const METIERS = {
    cafe: M("Café", "Le 10e café offert", ["1 boisson au choix offerte", "1 viennoiserie offerte"]),
    the: M("Salon de thé", "Le 10e thé offert", ["1 pâtisserie offerte", "1 théière offerte"]),
    snack: M("Snack", "1 sandwich offert", ["1 menu offert", "1 boisson offerte"]),
    fastfood: M("Fast-food", "Le 8e menu offert", ["1 portion de frites offerte", "1 boisson offerte"]),
    pizzeria: M("Pizzeria", "La 9e pizza offerte", ["1 boisson 1 L offerte", "1 pizza familiale offerte"]),
    resto: M("Restaurant", "-50 DH sur l’addition", ["1 dessert offert", "1 boisson offerte"]),
    patisserie: M("Boulangerie / Pâtisserie", "1 gâteau offert", ["1 viennoiserie offerte", "-20 % sur une commande de fête"]),
    glacier: M("Glacier", "1 glace offerte", ["La 7e crêpe offerte", "1 coupe 3 boules offerte"]),
    jus: M("Jus / Smoothies", "Le 10e jus offert", ["1 smoothie offert", "1 salade de fruits offerte"]),
    epicerie: M("Épicerie / Supérette", "Bon d’achat de 25 DH", ["1 article surprise offert", "-10 % sur le prochain panier"]),
    boucherie: M("Boucherie", "1 kg de viande hachée offert", ["500 g de merguez offerts", "-10 % sur la prochaine commande"]),
    lavage: M("Lavage auto", "Le 6e lavage offert", ["1 lavage intérieur complet offert", "1 polissage offert"]),
    garage: M("Garage / Vidange", "La 5e vidange à -50 %", ["1 contrôle offert", "1 lavage offert"]),
    barber: M("Barbier", "La 9e coupe offerte", ["1 barbe offerte", "1 soin du visage offert"]),
    coiffure: M("Salon de coiffure", "Le 8e brushing offert", ["1 soin capillaire offert", "-30 % sur une coloration"]),
    beaute: M("Institut de beauté", "1 soin du visage offert", ["1 brushing offert", "1 épilation offerte"]),
    ongles: M("Onglerie", "La 6e manucure offerte", ["1 pose de vernis offerte", "1 nail art offert"]),
    hammam: M("Hammam / Spa", "La 7e séance offerte", ["1 gommage offert", "1 massage offert"]),
    sport: M("Salle de sport", "Le 4e mois à -50 %", ["1 mois offert", "1 tenue de sport offerte"]),
    pressing: M("Pressing", "5 pièces nettoyées offertes", ["1 couette nettoyée offerte", "1 costume nettoyé offert"]),
    gaming: M("Salle de jeux / PlayStation", "2 heures offertes", ["1 boisson offerte", "1 tournoi gratuit"]),
    billard: M("Billard", "1 partie offerte", ["1 heure offerte", "1 boisson offerte"]),
    terrain: M("Terrain de foot / Padel", "Le 11e match offert", ["1 heure offerte", "Boissons offertes pour l’équipe"]),
    cyber: M("Cyber / Impression", "50 impressions offertes", ["1 heure d’internet offerte", "1 reliure offerte"]),
    pharmacie: M("Pharmacie / Parapharmacie", "Bon d’achat de 30 DH", ["1 produit de soin offert", "-15 % sur la parapharmacie"]),
    opticien: M("Opticien", "-30 % sur la prochaine paire", ["1 contrôle de la vue offert", "1 étui et un nettoyage offerts"]),
    vetement: M("Vêtements", "-20 % sur le prochain achat", ["1 accessoire offert", "Bon d’achat de 50 DH"]),
    chaussures: M("Chaussures", "-20 % sur la prochaine paire", ["1 entretien offert", "Bon d’achat de 50 DH"]),
    parfumerie: M("Parfumerie", "1 parfum 30 ml offert", ["-20 % sur le prochain achat", "1 coffret découverte offert"]),
    telephone: M("Téléphonie / Accessoires", "1 protection d’écran offerte", ["-30 % sur la 4e réparation", "1 câble ou chargeur offert"]),
    librairie: M("Librairie", "Bon d’achat de 50 DH", ["1 livre offert", "-15 % sur la rentrée scolaire"]),
    fleuriste: M("Fleuriste", "1 bouquet offert", ["-20 % sur le prochain bouquet", "Livraison offerte"]),
    veterinaire: M("Clinique vétérinaire", "1 consultation offerte", ["1 toilettage offert", "-50 % sur un vaccin"]),
    location: M("Location", "La 6e location à -50 %", ["1 jour offert", "1 nuit offerte"]),
    autre: M("Autre", "Une surprise offerte", ["-10 % sur la prochaine visite", "Cadeau surprise"])
  };
  const PHOTOS = ["cafe", "resto", "beaute", "parfumerie", "patisserie", "barber", "coiffure", "pizzeria", "glacier", "hammam", "sport", "lavage"];
  const photo = k => PHOTOS.includes(k) ? `img/metier-${k}.jpg` : "";
  const COULEURS = ["#16C172", "#0A0A0A", "#1C5FD4", "#7C3AED", "#DB2777", "#C8453D", "#EA580C", "#B08D57", "#0F766E", "#7A2048"];
  const clair = hex => { const h = String(hex).replace("#", ""), r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return 0.299 * r + 0.587 * g + 0.114 * b > 170; };

  /* ---------- carte Wallet (même rendu dans l'iPhone et dans le simulateur) ---------- */
  const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 31 31" shape-rendering="crispEdges"><rect width="31" height="31" fill="#fff"/><path d="M1 1h1v1h-1zM2 1h1v1h-1zM3 1h1v1h-1zM4 1h1v1h-1zM5 1h1v1h-1zM6 1h1v1h-1zM7 1h1v1h-1zM9 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM15 1h1v1h-1zM16 1h1v1h-1zM18 1h1v1h-1zM23 1h1v1h-1zM24 1h1v1h-1zM25 1h1v1h-1zM26 1h1v1h-1zM27 1h1v1h-1zM28 1h1v1h-1zM29 1h1v1h-1zM1 2h1v1h-1zM7 2h1v1h-1zM9 2h1v1h-1zM12 2h1v1h-1zM14 2h1v1h-1zM15 2h1v1h-1zM16 2h1v1h-1zM20 2h1v1h-1zM21 2h1v1h-1zM23 2h1v1h-1zM29 2h1v1h-1zM1 3h1v1h-1zM3 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM7 3h1v1h-1zM9 3h1v1h-1zM10 3h1v1h-1zM14 3h1v1h-1zM15 3h1v1h-1zM19 3h1v1h-1zM23 3h1v1h-1zM25 3h1v1h-1zM26 3h1v1h-1zM27 3h1v1h-1zM29 3h1v1h-1zM1 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM5 4h1v1h-1zM7 4h1v1h-1zM10 4h1v1h-1zM11 4h1v1h-1zM13 4h1v1h-1zM15 4h1v1h-1zM16 4h1v1h-1zM18 4h1v1h-1zM23 4h1v1h-1zM25 4h1v1h-1zM26 4h1v1h-1zM27 4h1v1h-1zM29 4h1v1h-1zM1 5h1v1h-1zM3 5h1v1h-1zM4 5h1v1h-1zM5 5h1v1h-1zM7 5h1v1h-1zM9 5h1v1h-1zM10 5h1v1h-1zM13 5h1v1h-1zM14 5h1v1h-1zM16 5h1v1h-1zM18 5h1v1h-1zM19 5h1v1h-1zM20 5h1v1h-1zM23 5h1v1h-1zM25 5h1v1h-1zM26 5h1v1h-1zM27 5h1v1h-1zM29 5h1v1h-1zM1 6h1v1h-1zM7 6h1v1h-1zM10 6h1v1h-1zM13 6h1v1h-1zM14 6h1v1h-1zM15 6h1v1h-1zM18 6h1v1h-1zM21 6h1v1h-1zM23 6h1v1h-1zM29 6h1v1h-1zM1 7h1v1h-1zM2 7h1v1h-1zM3 7h1v1h-1zM4 7h1v1h-1zM5 7h1v1h-1zM6 7h1v1h-1zM7 7h1v1h-1zM9 7h1v1h-1zM11 7h1v1h-1zM13 7h1v1h-1zM15 7h1v1h-1zM17 7h1v1h-1zM19 7h1v1h-1zM21 7h1v1h-1zM23 7h1v1h-1zM24 7h1v1h-1zM25 7h1v1h-1zM26 7h1v1h-1zM27 7h1v1h-1zM28 7h1v1h-1zM29 7h1v1h-1zM10 8h1v1h-1zM13 8h1v1h-1zM15 8h1v1h-1zM20 8h1v1h-1zM21 8h1v1h-1zM1 9h1v1h-1zM4 9h1v1h-1zM5 9h1v1h-1zM6 9h1v1h-1zM7 9h1v1h-1zM8 9h1v1h-1zM9 9h1v1h-1zM11 9h1v1h-1zM12 9h1v1h-1zM13 9h1v1h-1zM14 9h1v1h-1zM15 9h1v1h-1zM16 9h1v1h-1zM17 9h1v1h-1zM18 9h1v1h-1zM19 9h1v1h-1zM20 9h1v1h-1zM22 9h1v1h-1zM25 9h1v1h-1zM27 9h1v1h-1zM28 9h1v1h-1zM29 9h1v1h-1zM3 10h1v1h-1zM5 10h1v1h-1zM9 10h1v1h-1zM12 10h1v1h-1zM13 10h1v1h-1zM15 10h1v1h-1zM18 10h1v1h-1zM19 10h1v1h-1zM20 10h1v1h-1zM24 10h1v1h-1zM25 10h1v1h-1zM27 10h1v1h-1zM28 10h1v1h-1zM1 11h1v1h-1zM5 11h1v1h-1zM6 11h1v1h-1zM7 11h1v1h-1zM11 11h1v1h-1zM15 11h1v1h-1zM18 11h1v1h-1zM23 11h1v1h-1zM27 11h1v1h-1zM2 12h1v1h-1zM3 12h1v1h-1zM8 12h1v1h-1zM9 12h1v1h-1zM11 12h1v1h-1zM12 12h1v1h-1zM15 12h1v1h-1zM16 12h1v1h-1zM18 12h1v1h-1zM20 12h1v1h-1zM22 12h1v1h-1zM25 12h1v1h-1zM26 12h1v1h-1zM29 12h1v1h-1zM4 13h1v1h-1zM7 13h1v1h-1zM8 13h1v1h-1zM9 13h1v1h-1zM10 13h1v1h-1zM14 13h1v1h-1zM15 13h1v1h-1zM17 13h1v1h-1zM20 13h1v1h-1zM21 13h1v1h-1zM23 13h1v1h-1zM29 13h1v1h-1zM4 14h1v1h-1zM5 14h1v1h-1zM8 14h1v1h-1zM9 14h1v1h-1zM10 14h1v1h-1zM13 14h1v1h-1zM19 14h1v1h-1zM22 14h1v1h-1zM23 14h1v1h-1zM24 14h1v1h-1zM25 14h1v1h-1zM26 14h1v1h-1zM27 14h1v1h-1zM28 14h1v1h-1zM29 14h1v1h-1zM1 15h1v1h-1zM7 15h1v1h-1zM8 15h1v1h-1zM13 15h1v1h-1zM15 15h1v1h-1zM16 15h1v1h-1zM18 15h1v1h-1zM20 15h1v1h-1zM21 15h1v1h-1zM22 15h1v1h-1zM23 15h1v1h-1zM24 15h1v1h-1zM27 15h1v1h-1zM29 15h1v1h-1zM1 16h1v1h-1zM5 16h1v1h-1zM14 16h1v1h-1zM15 16h1v1h-1zM19 16h1v1h-1zM20 16h1v1h-1zM25 16h1v1h-1zM27 16h1v1h-1zM29 16h1v1h-1zM1 17h1v1h-1zM3 17h1v1h-1zM4 17h1v1h-1zM5 17h1v1h-1zM6 17h1v1h-1zM7 17h1v1h-1zM11 17h1v1h-1zM16 17h1v1h-1zM20 17h1v1h-1zM21 17h1v1h-1zM24 17h1v1h-1zM26 17h1v1h-1zM1 18h1v1h-1zM3 18h1v1h-1zM8 18h1v1h-1zM9 18h1v1h-1zM10 18h1v1h-1zM11 18h1v1h-1zM12 18h1v1h-1zM16 18h1v1h-1zM19 18h1v1h-1zM20 18h1v1h-1zM25 18h1v1h-1zM27 18h1v1h-1zM28 18h1v1h-1zM1 19h1v1h-1zM2 19h1v1h-1zM4 19h1v1h-1zM6 19h1v1h-1zM7 19h1v1h-1zM8 19h1v1h-1zM9 19h1v1h-1zM10 19h1v1h-1zM11 19h1v1h-1zM12 19h1v1h-1zM14 19h1v1h-1zM15 19h1v1h-1zM16 19h1v1h-1zM17 19h1v1h-1zM18 19h1v1h-1zM19 19h1v1h-1zM20 19h1v1h-1zM22 19h1v1h-1zM24 19h1v1h-1zM26 19h1v1h-1zM29 19h1v1h-1zM1 20h1v1h-1zM2 20h1v1h-1zM3 20h1v1h-1zM5 20h1v1h-1zM6 20h1v1h-1zM8 20h1v1h-1zM9 20h1v1h-1zM10 20h1v1h-1zM11 20h1v1h-1zM12 20h1v1h-1zM13 20h1v1h-1zM14 20h1v1h-1zM17 20h1v1h-1zM20 20h1v1h-1zM21 20h1v1h-1zM22 20h1v1h-1zM23 20h1v1h-1zM24 20h1v1h-1zM25 20h1v1h-1zM26 20h1v1h-1zM27 20h1v1h-1zM1 21h1v1h-1zM2 21h1v1h-1zM3 21h1v1h-1zM4 21h1v1h-1zM5 21h1v1h-1zM7 21h1v1h-1zM8 21h1v1h-1zM9 21h1v1h-1zM10 21h1v1h-1zM13 21h1v1h-1zM14 21h1v1h-1zM16 21h1v1h-1zM18 21h1v1h-1zM20 21h1v1h-1zM21 21h1v1h-1zM22 21h1v1h-1zM23 21h1v1h-1zM24 21h1v1h-1zM25 21h1v1h-1zM26 21h1v1h-1zM27 21h1v1h-1zM28 21h1v1h-1zM9 22h1v1h-1zM12 22h1v1h-1zM13 22h1v1h-1zM14 22h1v1h-1zM16 22h1v1h-1zM19 22h1v1h-1zM21 22h1v1h-1zM25 22h1v1h-1zM26 22h1v1h-1zM1 23h1v1h-1zM2 23h1v1h-1zM3 23h1v1h-1zM4 23h1v1h-1zM5 23h1v1h-1zM6 23h1v1h-1zM7 23h1v1h-1zM9 23h1v1h-1zM10 23h1v1h-1zM11 23h1v1h-1zM12 23h1v1h-1zM14 23h1v1h-1zM16 23h1v1h-1zM17 23h1v1h-1zM18 23h1v1h-1zM20 23h1v1h-1zM21 23h1v1h-1zM23 23h1v1h-1zM25 23h1v1h-1zM26 23h1v1h-1zM1 24h1v1h-1zM7 24h1v1h-1zM9 24h1v1h-1zM11 24h1v1h-1zM14 24h1v1h-1zM17 24h1v1h-1zM18 24h1v1h-1zM19 24h1v1h-1zM20 24h1v1h-1zM21 24h1v1h-1zM25 24h1v1h-1zM28 24h1v1h-1zM29 24h1v1h-1zM1 25h1v1h-1zM3 25h1v1h-1zM4 25h1v1h-1zM5 25h1v1h-1zM7 25h1v1h-1zM9 25h1v1h-1zM10 25h1v1h-1zM11 25h1v1h-1zM13 25h1v1h-1zM14 25h1v1h-1zM17 25h1v1h-1zM20 25h1v1h-1zM21 25h1v1h-1zM22 25h1v1h-1zM23 25h1v1h-1zM24 25h1v1h-1zM25 25h1v1h-1zM26 25h1v1h-1zM28 25h1v1h-1zM29 25h1v1h-1zM1 26h1v1h-1zM3 26h1v1h-1zM4 26h1v1h-1zM5 26h1v1h-1zM7 26h1v1h-1zM9 26h1v1h-1zM10 26h1v1h-1zM15 26h1v1h-1zM16 26h1v1h-1zM17 26h1v1h-1zM19 26h1v1h-1zM21 26h1v1h-1zM29 26h1v1h-1zM1 27h1v1h-1zM3 27h1v1h-1zM4 27h1v1h-1zM5 27h1v1h-1zM7 27h1v1h-1zM10 27h1v1h-1zM12 27h1v1h-1zM13 27h1v1h-1zM16 27h1v1h-1zM17 27h1v1h-1zM21 27h1v1h-1zM22 27h1v1h-1zM24 27h1v1h-1zM25 27h1v1h-1zM27 27h1v1h-1zM28 27h1v1h-1zM29 27h1v1h-1zM1 28h1v1h-1zM7 28h1v1h-1zM10 28h1v1h-1zM12 28h1v1h-1zM13 28h1v1h-1zM14 28h1v1h-1zM22 28h1v1h-1zM26 28h1v1h-1zM27 28h1v1h-1zM29 28h1v1h-1zM1 29h1v1h-1zM2 29h1v1h-1zM3 29h1v1h-1zM4 29h1v1h-1zM5 29h1v1h-1zM6 29h1v1h-1zM7 29h1v1h-1zM9 29h1v1h-1zM10 29h1v1h-1zM11 29h1v1h-1zM12 29h1v1h-1zM13 29h1v1h-1zM14 29h1v1h-1zM20 29h1v1h-1zM21 29h1v1h-1zM22 29h1v1h-1zM23 29h1v1h-1z" fill="#000"/></svg>';   // vrai QR : nfcwork.ma/carte-fidelite
  function carteHTML(o) {
    const n = o.nb || 10, c = o.couleur || "#16C172", ct = clair(c) ? "#0A0A0A" : "#FFFFFF";
    const logo = o.logo ? `<img src="${esc(o.logo)}" alt="">` : esc((o.nom || "K").trim().charAt(0).toUpperCase());
    const marque = o.logo ? `<img src="${esc(o.logo)}" alt="" style="width:62%;height:62%;object-fit:contain">` : ICO.coche;
    const t = Array.from({ length: n }, (_, i) => `<span class="tp${i < (o.pts || 0) ? " on" : ""}${i === n - 1 ? " cadeau" : ""}" style="color:${esc(c)}">${i === n - 1 ? ICO.cadeauPlein : marque}</span>`).join("");
    return `<div class="wcarte" style="--c:${esc(c)};--ct:${ct}">
      <div class="wc-haut"><span class="wc-logo">${logo}</span><span class="wc-nom">${esc(o.nom || "Votre commerce")}</span><span class="wc-compte"><small>TAMPONS</small><b class="wc-pts">${o.pts || 0} / ${n}</b></span></div>
      <div class="wc-bande"${o.photo ? ` style="background-image:url('${esc(o.photo)}')"` : ""}><div class="wc-tampons">${t}</div></div>
      <div class="wc-champs"><span><small>RÉCOMPENSE</small>${esc(o.recompense || "Une surprise offerte")}</span><span style="text-align:right"><small>CLIENT</small>${esc(o.client || "Sara")}</span></div>
      ${o.qr ? `<div class="wc-qr">${QR}</div>` : ""}${o.reflet ? '<span class="reflet"></span>' : ""}</div>`;
  }
  const DEMO = { nom: "Café Atlas", couleur: "#16C172", nb: 10, pts: 3, recompense: "Le 10e café offert", client: "Sara", photo: "img/metier-cafe.jpg", qr: true };

  /* ---------- l'iPhone 3D ---------- */
  function iphone(scene) {
    const histoire = scene.dataset.mode === "histoire";
    scene.innerHTML = `${histoire ? `<div class="plaque"><span class="pq-mot">kiffy</span><span class="pq-qr">${QR}</span>${svg('<path d="M9.5 8.5a5 5 0 0 1 0 7M12.5 6a8.5 8.5 0 0 1 0 12M15.5 3.5a12 12 0 0 1 0 17"/>').replace("<svg", '<svg class="ondes"')}<small>Scannez ou approchez votre téléphone</small></div>` : ""}
      <div class="camera"><div class="tel">
        <div class="face arriere"></div><div class="tranche t-g"></div><div class="tranche t-d"></div><div class="tranche t-h"></div><div class="tranche t-b"></div>
        <div class="face avant"><div class="ecran">
          <div class="ilot"></div><div class="barre-etat"><span>10:42</span><i></i></div>
          <div class="notif"><span class="n-ico" style="color:#16C172">${ICO.cadeauPlein}</span><div><b>Café Atlas</b><small>Cadeau débloqué : votre 10e café est offert.</small></div></div>
          <div class="paillettes">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${Math.round(Math.cos(i / 14 * 6.283) * (70 + (i % 3) * 30))}px;--y:${Math.round(Math.sin(i / 14 * 6.283) * (70 + (i % 4) * 25))}px;background:${["#16C172", "#FFD166", "#fff", "#7EE8B4"][i % 4]}"></i>`).join("")}</div>
          <div class="vue v-wallet${histoire ? "" : " on"}"><div class="wallet-titre">Wallet<span>+</span></div><div class="pile"><div class="carte-cb cb1"></div><div class="carte-cb cb2"></div>${carteHTML(DEMO)}</div><p class="legende-wallet">Montrez ce code en caisse</p></div>
          ${histoire ? `<div class="vue v-scan"><div class="viseur"></div><span class="pastille-lien">nfcwork.ma · Café Atlas</span></div>
          <div class="vue v-ajout"><div class="feuille-ajout"><div class="fa-haut"><span>Annuler</span><b>Ajouter</b></div>${carteHTML(Object.assign({}, DEMO, { pts: 0, qr: false }))}<div class="bouton-wallet"><i></i>Ajouter à Apple Wallet</div></div></div>
          <div class="vue v-verrou"><div class="heure-v">10:42</div><div class="date-v">mardi 15 décembre</div></div>` : ""}
        </div></div>
      </div></div><div class="ombre-sol"></div>`;
    return { scene, camera: $(".camera", scene), tel: $(".tel", scene), ecran: $(".ecran", scene) };
  }

  // tampons qui se remplissent un par un, puis « Cadeau débloqué »
  function boucleTampons(ecran, depuis) {
    let arret = false, t = null;
    const vue = $(".v-wallet", ecran), notif = $(".notif", ecran), pail = $(".paillettes", ecran);
    const tps = () => $$(".tp", vue), compte = () => $(".wc-pts", vue);
    const poser = n => { tps().forEach((e, i) => e.classList.toggle("on", i < n)); compte().textContent = `${n} / ${tps().length}`; };
    const tour = n => {
      if (arret) return;
      if (n <= tps().length) { poser(n); t = setTimeout(() => tour(n + 1), n === depuis ? 900 : 620); return; }
      notif.classList.add("on"); pail.classList.remove("on"); void pail.offsetWidth; pail.classList.add("on");
      t = setTimeout(() => { notif.classList.remove("on"); poser(depuis); t = setTimeout(() => tour(depuis + 1), 900); }, 3200);
    };
    if (STATIQUE) { poser(tps().length); notif.classList.add("on"); return { arreter() {} }; }
    poser(depuis); t = setTimeout(() => tour(depuis + 1), 700);
    return { arreter() { arret = true; clearTimeout(t); notif.classList.remove("on"); } };
  }

  // rotation douce + souris + inclinaison (gyroscope)
  function animer(p, force) {
    if (STATIQUE) { p.tel.style.transform = "rotateY(-14deg) rotateX(6deg)"; return; }
    let cible = { x: 0, y: 0 }, actuel = { x: 0, y: 0 }, gyro = null, visible = true, debut = performance.now();
    const io = new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: 0 }); io.observe(p.scene);
    window.addEventListener("pointermove", e => { if (e.pointerType === "touch") return; cible.y = (e.clientX / innerWidth - .5) * 2 * force; cible.x = -(e.clientY / innerHeight - .5) * force; }, { passive: true });
    window.addEventListener("deviceorientation", e => { if (e.gamma == null) return; gyro = { y: Math.max(-1, Math.min(1, e.gamma / 30)) * force, x: Math.max(-1, Math.min(1, (e.beta - 45) / 30)) * -force * .6 }; }, { passive: true });
    (function image(now) {
      if (visible && !document.hidden) {
        const s = (now - debut) / 1000, base = { y: Math.sin(s * .45) * 12 - 8, x: Math.cos(s * .35) * 4 + 3 };
        const c = gyro || cible;
        actuel.x += (base.x + c.x - actuel.x) * .06; actuel.y += (base.y + c.y - actuel.y) * .06;
        p.tel.style.transform = `rotateX(${actuel.x.toFixed(2)}deg) rotateY(${actuel.y.toFixed(2)}deg)`;
      }
      requestAnimationFrame(image);
    })(debut);
    // iPhone : l'inclinaison demande une autorisation (bouton discret)
    const DO = window.DeviceOrientationEvent;
    if (DO && typeof DO.requestPermission === "function" && matchMedia("(pointer: coarse)").matches) {
      const b = $("#incliner"); if (b) { b.hidden = false; b.onclick = () => DO.requestPermission().then(r => { b.hidden = true; if (r !== "granted") gyro = null; }).catch(() => { b.hidden = true; }); }
    }
  }

  /* ---------- 3D chargée en différé (après le premier affichage) ---------- */
  const plusTard = f => ("requestIdleCallback" in window ? requestIdleCallback(f, { timeout: 900 }) : setTimeout(f, 120));
  plusTard(() => {
    const hero = iphone($("#sceneHero")); animer(hero, 16); boucleTampons(hero.ecran, 3);
    // histoire : chaque étape oriente la caméra et change l'écran
    const h = iphone($("#sceneHistoire")), vues = { scan: ".v-scan", ajout: ".v-ajout", tampons: ".v-wallet", cadeau: ".v-verrou" };
    let boucle = null;
    const etat = e => {
      if (h.scene.dataset.etat === e && h.scene.dataset.pret) return;
      h.scene.dataset.etat = e; h.scene.dataset.pret = "1";
      $$(".vue", h.ecran).forEach(v => v.classList.toggle("on", v.matches(vues[e])));
      if (boucle) { boucle.arreter(); boucle = null; }
      const notif = $(".notif", h.ecran);
      notif.classList.toggle("on", e === "cadeau");
      if (e === "tampons") boucle = boucleTampons(h.ecran, 1);
      if (e === "cadeau") { const p = $(".paillettes", h.ecran); p.classList.remove("on"); void p.offsetWidth; p.classList.add("on"); }
      $(".progression i").style.width = ({ scan: 25, ajout: 50, tampons: 75, cadeau: 100 })[e] + "%";
      $$(".etape").forEach(x => x.classList.toggle("on", x.dataset.etat === e));
    };
    etat("scan");
    if (!STATIQUE) { const tel = h.tel; tel.style.transform = "rotateY(-6deg)"; }
    // l'étape la plus proche de la ligne de lecture (milieu de l'écran ; sous l'iPhone collé en haut sur mobile)
    const etapes = $$(".etape"), section = $("#comment");
    let attente = false;
    const choisir = () => {
      attente = false;
      const r = section.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
      const ligne = innerHeight * (innerWidth >= 900 ? .5 : .74);
      let mieux = etapes[0], d0 = Infinity;
      etapes.forEach(x => { const b = x.getBoundingClientRect(), d = Math.abs((b.top + b.bottom) / 2 - ligne); if (d < d0) { d0 = d; mieux = x; } });
      etat(mieux.dataset.etat);
    };
    addEventListener("scroll", () => { if (!attente) { attente = true; requestAnimationFrame(choisir); } }, { passive: true });
    addEventListener("resize", choisir); choisir();
  });

  /* ---------- en-tête, apparitions, WhatsApp ---------- */
  const entete = $("#entete"), flot = $(".wa-flottant");
  const auDefil = () => { entete.classList.toggle("colle", scrollY > 30); };
  addEventListener("scroll", auDefil, { passive: true }); auDefil();
  const ioRv = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add("on"); ioRv.unobserve(x.target); } }), { rootMargin: "0px 0px -8% 0px" });
  $$(".fonction, .versus, .metier, .pack, .calc-resultat, .simu-form, .bulle-wa, .gain, .faq details").forEach(e => { e.classList.add("rv"); ioRv.observe(e); });
  new IntersectionObserver(es => flot.classList.toggle("cache", es[0].isIntersecting), { threshold: .15 }).observe($("#demande"));
  $$("[data-wa]").forEach(a => { a.href = waLien("Bonjour Kiffy, je voudrais des informations sur la carte de fidélité pour mon commerce."); a.target = "_blank"; a.rel = "noopener"; });

  /* ---------- métiers ---------- */
  $("#metiersListe").innerHTML = PHOTOS.map(k => `<article class="metier"><img src="img/metier-${k}.jpg" alt="Photo de carte Kiffy pour le métier ${esc(METIERS[k].nom)}" loading="lazy" width="600" height="197"><div><b>${esc(METIERS[k].nom)}</b><small>${esc(METIERS[k].rec)}</small></div></article>`).join("");

  /* ---------- simulateur « Créer ma carte » ---------- */
  const S = { nom: "Café Atlas", metier: "cafe", logo: "", couleur: "#16C172", auto: false, rec: METIERS.cafe.rec, nb: 10 };
  const optionsMetiers = Object.entries(METIERS).map(([k, m]) => `<option value="${k}">${esc(m.nom)}</option>`).join("");
  $("#sMetier").innerHTML = optionsMetiers; $("#fMetier").innerHTML = `<option value="">Choisir…</option>` + optionsMetiers;
  const recs = () => { const m = METIERS[S.metier]; return [m.rec, ...m.idees]; };
  function dessinerRecs() {
    $("#sRecompense").innerHTML = recs().map(r => `<option>${esc(r)}</option>`).join("") + `<option value="__autre">Autre récompense…</option>`;
    S.rec = recs()[0]; $("#sRecLibre").hidden = true;
  }
  function dessinerCouleurs() {
    $("#sCouleurs").innerHTML = COULEURS.map(c => `<button type="button" role="radio" aria-checked="${c === S.couleur}" aria-label="Couleur ${c}" data-c="${c}" style="background:${c}"></button>`).join("")
      + `<label class="perso" title="Autre couleur"><input type="color" id="sCouleurLibre" value="${S.couleur}" aria-label="Choisir une autre couleur"></label>`;
    $("#sCouleurNote").textContent = S.auto ? "(détectée sur votre logo, modifiable)" : "(choisie automatiquement depuis votre logo)";
  }
  const carteSimu = $("#simuCarte");
  function dessinerCarte() {
    carteSimu.innerHTML = carteHTML({ nom: S.nom, couleur: S.couleur, logo: S.logo, nb: S.nb, pts: Math.min(S.nb - 1, Math.round(S.nb * .6)), recompense: S.rec, client: "Votre client", photo: photo(S.metier), reflet: true });
  }
  $("#sNom").oninput = e => { S.nom = e.target.value; dessinerCarte(); };
  $("#sMetier").onchange = e => { S.metier = e.target.value; dessinerRecs(); dessinerCarte(); };
  $("#sRecompense").onchange = e => { const v = e.target.value; $("#sRecLibre").hidden = v !== "__autre"; S.rec = v === "__autre" ? ($("#sRecTexte").value || "Votre récompense") : v; dessinerCarte(); if (v === "__autre") $("#sRecTexte").focus(); };
  $("#sRecTexte").oninput = e => { S.rec = e.target.value || "Votre récompense"; dessinerCarte(); };
  $("#sNb").oninput = e => { S.nb = +e.target.value; $("#sNbTxt").textContent = S.nb; dessinerCarte(); };
  $("#sCouleurs").addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (!b) return; S.couleur = b.dataset.c; dessinerCouleurs(); dessinerCarte(); });
  $("#sCouleurs").addEventListener("input", e => { if (e.target.id !== "sCouleurLibre") return; S.couleur = e.target.value; $$("#sCouleurs [data-c]").forEach(b => b.setAttribute("aria-checked", "false")); dessinerCarte(); });
  // logo : lu sur l'appareil seulement (rien n'est envoyé) ; couleur principale = moyenne des pixels colorés (comme l'app Kiffy)
  $("#sLogo").onchange = e => {
    const f = e.target.files && e.target.files[0]; if (!f || !/^image\//.test(f.type)) return;
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const n = 220, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d");
      const k = Math.min(n / img.naturalWidth, n / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
      const px = g.getImageData(0, 0, n, n).data; let r = 0, gg = 0, b = 0, t = 0;
      for (let q = 0; q < px.length; q += 16) { if (px[q + 3] < 128) continue; const R = px[q], G = px[q + 1], B = px[q + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B); if (mx < 40 || mn > 215 || mx - mn < 40) continue; const wgt = mx - mn; r += R * wgt; gg += G * wgt; b += B * wgt; t += wgt; }
      S.logo = c.toDataURL("image/png"); URL.revokeObjectURL(url);
      if (t) { S.couleur = "#" + [r, gg, b].map(v => Math.round(v / t).toString(16).padStart(2, "0")).join(""); S.auto = true; }
      $(".depot-txt b", $("#sDepot")).textContent = "Logo ajouté · changer";
      let ap = $("img", $("#sDepot")); if (!ap) { ap = document.createElement("img"); ap.alt = ""; $("#sDepot").prepend(ap); } ap.src = S.logo;
      dessinerCouleurs(); dessinerCarte();
    };
    img.onerror = () => URL.revokeObjectURL(url); img.src = url;
  };
  // inclinaison de la carte au survol
  const sc = $("#simuScene");
  if (!STATIQUE) {
    sc.addEventListener("pointermove", e => { const r = sc.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      carteSimu.style.transform = `rotateY(${(x * 18).toFixed(1)}deg) rotateX(${(-y * 14).toFixed(1)}deg)`; carteSimu.style.setProperty("--rx", `${Math.round(100 - (x + .5) * 100)}%`); });
    sc.addEventListener("pointerleave", () => { carteSimu.style.transform = "rotateY(-8deg) rotateX(6deg)"; });
    carteSimu.style.transform = "rotateY(-8deg) rotateX(6deg)";
  }
  $("#sRecevoir").onclick = () => {
    $("#fCommerce").value = S.nom.trim(); $("#fMetier").value = S.metier;
    $("#fMessage").value = `Ma carte : couleur ${S.couleur}, récompense « ${S.rec} » au bout de ${S.nb} tampons.${S.logo ? " J’ai un logo à vous envoyer." : ""}`;
    location.hash = "demande"; setTimeout(() => $("#fVille").focus({ preventScroll: true }), 500);
  };
  dessinerRecs(); dessinerCouleurs(); dessinerCarte();

  /* ---------- calculateur (estimation, pas une promesse) ---------- */
  const JOURS = 26, fmt = n => Math.round(n).toLocaleString("fr-FR");
  function calculer() {
    const cl = Math.max(0, +$("#cClients").value || 0), pa = Math.max(0, +$("#cPanier").value || 0), ta = +$("#cTaux").value, ha = +$("#cHausse").value;
    $("#cTauxTxt").textContent = ta + " %"; $("#cHausseTxt").textContent = ha + " %";
    const visites = cl * JOURS * (ta / 100) * (ha / 100);
    $("#cVisites").textContent = "≈ " + fmt(visites); $("#cCA").textContent = "≈ " + fmt(visites * pa);
  }
  ["#cClients", "#cPanier", "#cTaux", "#cHausse"].forEach(s => $(s).addEventListener("input", calculer)); calculer();

  /* ---------- tarifs ---------- */
  // les packs Entreprise (petites et grandes entreprises) viendront ici : visible:false tant qu'ils ne sont pas prêts
  const PACKS = [
    { id: "essentiel", nom: "Essentiel", desc: "Toute la carte de fidélité pour votre commerce.", prix: { mois: 199, "6mois": 995, an: 1990 }, visible: true,
      inclus: ["Carte Apple Wallet et Google Wallet à votre logo et à vos couleurs", "Tampons et cadeaux", "Anniversaire automatique", "Notifications Wallet", "Tableau de bord commerçant (app Kiffy)", "1 plaque NFC + QR", "Stickers"] },
    { id: "pro", nom: "Pro", desc: "Tout l’Essentiel, plus le parrainage pour attirer de nouveaux clients.", prix: { mois: 299, "6mois": 1495, an: 2990 }, visible: true, reco: true,
      inclus: ["Tout l’Essentiel", "Parrainage", "Mode Points : 1 point par montant dépensé, plusieurs cadeaux", "Messages Wallet promotionnels", "Support prioritaire"] },
    { id: "entreprise-petite", nom: "Entreprise", visible: false },
    { id: "entreprise-grande", nom: "Grande entreprise", visible: false }
  ];
  const PERIODES = { mois: { n: 1, suffixe: "/ mois" }, "6mois": { n: 6, suffixe: "/ 6 mois" }, an: { n: 12, suffixe: "/ an" } };
  const COMPARATIF = [
    ["Carte Apple Wallet et Google Wallet à votre logo et à vos couleurs", 1, 1], ["Tampons", 1, 1], ["Cadeaux", 1, 1], ["Anniversaire automatique", 1, 1],
    ["Notifications Wallet", 1, 1], ["Tableau de bord commerçant", 1, 1], ["Plaque NFC + QR", "1", "1"], ["Stickers", 1, 1],
    ["Parrainage", 0, 1], ["Mode Points (selon le montant)", 0, 1], ["Messages Wallet promotionnels", 0, 1], ["Support prioritaire", 0, 1]
  ];
  let periode = "mois";
  function dessinerPacks() {
    const P = PERIODES[periode];
    $("#packs").innerHTML = PACKS.filter(p => p.visible).map(p => {
      const px = p.prix[periode], plein = p.prix.mois * P.n, eco = plein - px, mois = Math.round(eco / p.prix.mois);
      return `<article class="pack${p.reco ? " reco" : ""}">${p.reco ? '<span class="reco-badge">Recommandé</span>' : ""}
        <h3>${esc(p.nom)}</h3><p class="desc">${esc(p.desc)}</p>
        <p class="prix">${fmt(px)} <small>DH ${P.suffixe}</small></p>
        <p class="equiv">${P.n > 1 ? `soit ${fmt(px / P.n)} DH par mois` : "Payé chaque mois"}</p>
        ${eco > 0 ? `<span class="eco">Économisez ${fmt(eco)} DH · ${mois} mois offert${mois > 1 ? "s" : ""}</span>` : ""}
        <ul>${p.inclus.map(x => typeof x === "string" ? `<li>${esc(x)}</li>` : `<li class="bientot">${esc(x.t)}<span class="tag">Bientôt</span></li>`).join("")}</ul>
        <button type="button" class="bouton ${p.reco ? "vert" : "noir"} grand plein" data-pack="${p.id}">Choisir ${esc(p.nom)}</button></article>`;
    }).join("");
  }
  $$(".periodes button").forEach(b => b.onclick = () => { periode = b.dataset.periode; $$(".periodes button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); dessinerPacks(); });
  $("#packs").addEventListener("click", e => { const b = e.target.closest("[data-pack]"); if (!b) return; const r = $(`input[name="pack"][value="${b.dataset.pack}"]`); if (r) r.checked = true; location.hash = "demande"; });
  dessinerPacks();
  $("#tableauPacks tbody").innerHTML = COMPARATIF.map(([n, a, b]) => {
    const cel = v => v === 1 ? '<td class="oui">✓<span class="sr">inclus</span></td>' : v === 0 ? '<td class="non">—<span class="sr">non inclus</span></td>' : v === "bientot" ? '<td><span class="bientot">Bientôt</span></td>' : `<td>${esc(v)}</td>`;
    return `<tr><th scope="row">${esc(n)}</th>${cel(a)}${cel(b)}</tr>`;
  }).join("");
  // offre fin d'année : jusqu'au 31/12/2026 23:59 (heure du Maroc), puis elle disparaît toute seule
  const FIN_OFFRE = new Date("2026-12-31T23:59:59+01:00").getTime();
  function rebours() {
    const r = FIN_OFFRE - Date.now(), o = $("#offre");
    if (r <= 0) { o.hidden = true; return false; }
    o.hidden = false;
    const j = Math.floor(r / 864e5), h = Math.floor(r / 36e5) % 24, m = Math.floor(r / 6e4) % 60, s = Math.floor(r / 1e3) % 60;
    $("#rebours").innerHTML = [[j, "jours"], [h, "h"], [m, "min"], [s, "s"]].map(([v, l]) => `<div><b>${String(v).padStart(2, "0")}</b><small>${l}</small></div>`).join("");
    return true;
  }
  if (rebours()) { const t = setInterval(() => { if (!rebours()) clearInterval(t); }, 1000); }

  /* ---------- formulaire → Firestore (kiffyDemandes) ---------- */
  // en ligne : base réelle ; en aperçu (Mac ou iPhone sur le Wi-Fi) : émulateur Firestore du Mac, projet demo-kiffy
  const BASE = PROD ? "https://firestore.googleapis.com/v1/projects/nfcwork-espace/databases/(default)/documents"
    : `http://${location.hostname}:8080/v1/projects/demo-kiffy/databases/(default)/documents`;
  const NOM_DOC = PROD ? "projects/nfcwork-espace/databases/(default)/documents" : "projects/demo-kiffy/databases/(default)/documents";
  if (!PROD) $("#modeTest").hidden = false;
  const form = $("#formDemande"), err = $("#fErreur"), ouvert = Date.now();
  const tel9 = t => String(t || "").replace(/\D/g, "").replace(/^(00)?212/, "").replace(/^0/, "").slice(-9);
  form.addEventListener("submit", async e => {
    e.preventDefault(); err.textContent = "";
    const d = Object.fromEntries(new FormData(form).entries()), b = $("#fEnvoyer");
    if (d.site) return merci(d);                                 // robot (champ piège rempli)
    if (Date.now() - ouvert < 2500) return merci(d);             // trop rapide pour un humain
    const manque = [["commerce", "le nom du commerce"], ["metier", "le métier"], ["ville", "la ville"], ["nom", "votre nom"]].find(([k]) => !String(d[k] || "").trim());
    if (manque) { err.textContent = `Merci d’indiquer ${manque[1]}.`; return; }
    const id = tel9(d.tel);
    if (!/^[5-7]\d{8}$/.test(id)) { err.textContent = "Numéro WhatsApp invalide (ex. 06 12 34 56 78)."; $("#fTel").focus(); return; }
    try { const der = +localStorage.getItem("kiffy-demande") || 0; if (Date.now() - der < 10 * 60e3) { err.textContent = "Votre demande est déjà partie : on vous contacte très vite."; return; } } catch (x) {}
    b.disabled = true; b.textContent = "Envoi…";
    const champ = v => ({ stringValue: String(v || "").trim().slice(0, 600) });
    const fields = { commerce: champ(d.commerce), metier: champ((METIERS[d.metier] || { nom: d.metier }).nom), ville: champ(d.ville), nom: champ(d.nom), tel: champ(d.tel), pack: champ(d.pack === "essentiel" ? "essentiel" : "pro"),
      periode: champ(periode), message: champ(d.message), source: champ("carte-fidelite"), statut: champ("nouveau") };
    try {
      const r = await fetch(`${BASE}:commit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ writes: [{
        update: { name: `${NOM_DOC}/kiffyDemandes/${id}`, fields }, updateTransforms: [{ fieldPath: "cree", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: false } }] }) });
      if (r.status === 409 || r.status === 403) { err.textContent = "Une demande existe déjà avec ce numéro : l’équipe Kiffy vous recontacte. Vous pouvez aussi nous écrire sur WhatsApp."; b.disabled = false; b.textContent = "Envoyer ma demande"; return; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      try { localStorage.setItem("kiffy-demande", String(Date.now())); } catch (x) {}
      merci(d);
    } catch (x) {
      console.error(x); err.textContent = "L’envoi n’a pas marché. Vérifiez la connexion, ou écrivez-nous sur WhatsApp.";
      b.disabled = false; b.textContent = "Envoyer ma demande";
    }
  });
  function merci(d) {
    const pack = d.pack === "essentiel" ? "Essentiel" : "Pro";
    $("#merciWa").href = waLien(`Bonjour Kiffy, je viens de demander une démo pour ${String(d.commerce || "mon commerce").trim()}${d.ville ? " à " + String(d.ville).trim() : ""}. Pack souhaité : ${pack}.${d.nom ? " " + String(d.nom).trim() : ""}`);
    form.hidden = true; const m = $("#merci"); m.hidden = false; m.focus();
  }
})();
