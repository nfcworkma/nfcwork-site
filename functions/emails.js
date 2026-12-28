/* =========================================================
   ✉️ KIFFY — promos par e-mail (Brevo)
   Seul le serveur envoie. Le gérant n'écrit qu'à SES clients qui ont coché « J'accepte de recevoir les offres… »,
   pas désinscrits, pas bloqués (adresse invalide, plainte), une seule fois par adresse.
   Confirmation par le code du gérant, vérifié ICI (le code d'un employé est refusé, même en contournant l'app).
   🔐 Option e-mails PAR COMMERCE (fidProgrammes.kiffy.emails, admin NFC WORK seulement) : désactivée par défaut, sauf Jeff de Bruges
   Rabat et Kénitra. Vérifiée ICI pour préparer, tester, envoyer et continuer un envoi réparti (option coupée → la suite passe « en pause »).
   Limites (kiffyAdmin/emails) : limite TOTALE par jour ou par mois (periode, limite ; 300 par jour par défaut) + limite propre à chaque
   commerce ou groupe (limites["g:<groupe>" | "p:<commerce>"] ; 100 par défaut, Jeff de Bruges 300 pour Rabat + Kénitra ensemble).
   Compteurs (kiffyAdmin/emailsJour) : jour/envoyes/par + mois/envoyesMois/parMois. Réservés AVANT l'envoi, rendus si l'e-mail ne part pas.
   Un même envoi (envoiId) ne part qu'une fois : deux clics = un seul envoi.
   Clé API : secret BREVO_API_KEY (jamais dans le code, les réponses ni les journaux).
   Collections serveur seulement (fermées par les règles) : kiffyEnvois, kiffyEmailsBloques, kiffyDesinscrits, kiffyEmailMedia, kiffyServeur.
   🏬 Boutiques (commerces en groupe avec magasins) : envoi à « Toutes les boutiques » ou à une seule. Si un envoi dépasse ce qui
   reste aujourd'hui, il est réparti : le reste part les jours suivants à 10 h (kiffyEmailSuite), jamais deux fois au même client.
   ========================================================= */
"use strict";
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const crypto = require("node:crypto");
const GR = require("./groupe");

module.exports = ({ db, FieldValue, Timestamp, kiffyCommerce, journal, nettoyer, mailDe, REGION }) => {
  const BREVO_API_KEY = defineSecret("BREVO_API_KEY");
  const BREVO_URL = defineString("BREVO_URL", { default: "https://api.brevo.com/v3" });
  const EMAIL_SITE = defineString("EMAIL_SITE", { default: "https://nfcwork.ma" });
  const DOMAINE = "nfcwork.ma", LIMITE_DEFAUT = 300, TESTS_JOUR = 20, LIMITE_COMMERCE = 100;
  const EMU = process.env.FUNCTIONS_EMULATOR === "true";
  const fonctions = () => EMU ? `http://127.0.0.1:5001/${process.env.GCLOUD_PROJECT}/${REGION}` : `https://${REGION}-${process.env.GCLOUD_PROJECT}.cloudfunctions.net`;
  const QUOTA = db.doc("kiffyAdmin/emailsJour"), REGLAGE = db.doc("kiffyAdmin/emails");

  /* ---------- outils ---------- */
  const h = s => crypto.createHash("sha256").update(String(s)).digest("hex");
  const egal = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const normMail = e => String(e || "").trim().toLowerCase();
  const MAIL_OK = /^[a-z0-9._%+'-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,}$/;
  const jourMaroc = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/-/g, "");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const propre = (s, max) => String(s || "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
  const majuscule = s => { const t = String(s || "").trim().split(/\s+/)[0] || ""; return t ? t.charAt(0).toLocaleUpperCase("fr") + t.slice(1) : ""; };
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  const couleurDe = p => /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#16C172";
  // texte noir ou blanc sur la couleur du commerce : celui qui contraste le mieux (calcul WCAG)
  const estClair = hex => { const n = parseInt(hex.slice(1), 16), L = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); return (L + 0.05) / 0.05 > 1.05 / (L + 0.05); };
  const reponseDe = p => { const r = normMail(p.emailReponse); return MAIL_OK.test(r) ? r : normMail(p.ownerEmail); };
  /* ---------- 🔐 option e-mails du commerce (seul l'admin NFC WORK la change : fiche admin, règles Firestore) ---------- */
  const EMAILS_INITIAL = new Set(["jeef-de-bruges-rabat", "jeff-de-bruges-kenitra"]);   // activée à la mise en place ; toutes les autres : désactivée
  const emailsActifs = (pid, p) => { const v = p && p.kiffy && p.kiffy.emails; return typeof v === "boolean" ? v : EMAILS_INITIAL.has(pid); };
  const MSG_OPTION = "Les e-mails promo ne sont pas activés pour ce commerce. Contactez NFC WORK.";
  const verifierOption = (pid, p) => { if (!emailsActifs(pid, p)) throw new HttpsError("failed-precondition", MSG_OPTION); };

  /* ---------- 📊 limites : totale (par jour ou par mois) + propre à chaque commerce ou groupe ---------- */
  const LIMITES_INITIALES = { "g:jeff-de-bruges": 300 };   // Jeff de Bruges : 300 pour Rabat ET Kénitra ensemble
  const entier = v => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? Math.min(n, 1000000) : null; };
  const reglagesDe = s => {
    const d = s && s.exists ? s.data() : {}, lim = entier(d.limite != null ? d.limite : d.limiteJour);
    return { periode: d.periode === "mois" ? "mois" : "jour", limite: lim == null ? LIMITE_DEFAUT : lim, limites: d.limites && typeof d.limites === "object" ? d.limites : {} };
  };
  const limiteCommerce = (R, cle) => { const n = entier(R.limites[cle]); return n != null ? n : (LIMITES_INITIALES[cle] != null ? LIMITES_INITIALES[cle] : LIMITE_COMMERCE); };
  const moisMaroc = () => jourMaroc().slice(0, 6);
  // compteurs du jour et du mois (un ancien document sans mois repart de 0 pour le mois)
  const compteursDe = qs => {
    const q = qs && qs.exists ? qs.data() : {}, j = jourMaroc(), m = j.slice(0, 6), mj = q.jour === j, mm = q.mois === m;
    return { j, m, jour: mj ? q.envoyes || 0 : 0, par: mj && q.par ? { ...q.par } : {}, mois: mm ? q.envoyesMois || 0 : 0, parMois: mm && q.parMois ? { ...q.parMois } : {} };
  };
  const etatDe = (C, R, cle) => {
    const mois = R.periode === "mois", utilises = mois ? C.mois : C.jour, utilC = (mois ? C.parMois : C.par)[cle] || 0, limC = limiteCommerce(R, cle);
    const restantTotal = Math.max(0, R.limite - utilises), restantCommerce = Math.max(0, limC - utilC);
    return { periode: R.periode, limite: R.limite, utilises, restantTotal, limiteCommerce: limC, utilisesCommerce: utilC, restant: Math.min(restantTotal, restantCommerce) };
  };
  // réserve n e-mails (dans une transaction) : compteurs du jour ET du mois, total ET commerce
  const reserver = (t, C, cle, n) => t.set(QUOTA, { jour: C.j, envoyes: C.jour + n, par: { ...C.par, [cle]: (C.par[cle] || 0) + n },
    mois: C.m, envoyesMois: C.mois + n, parMois: { ...C.parMois, [cle]: (C.parMois[cle] || 0) + n }, maj: Timestamp.now() });
  // rend n e-mails réservés mais pas partis (échecs, ignorés) : seulement si on est toujours le même jour / le même mois
  const rendreQuota = (C, cle, n) => n > 0 ? db.runTransaction(async t => {
    const qs = await t.get(QUOTA); if (!qs.exists) return;
    const q = qs.data(), maj = {}, moins = (v, k) => Math.max(0, (v || 0) - k);
    if (q.jour === C.j) { maj.envoyes = moins(q.envoyes, n); maj.par = { ...(q.par || {}), [cle]: moins((q.par || {})[cle], n) }; }
    if (q.mois === C.m) { maj.envoyesMois = moins(q.envoyesMois, n); maj.parMois = { ...(q.parMois || {}), [cle]: moins((q.parMois || {})[cle], n) }; }
    if (Object.keys(maj).length) t.update(QUOTA, maj);
  }).catch(() => {}) : null;
  const etatQuota = async cle => { const [q, l] = await db.getAll(QUOTA, REGLAGE); return etatDe(compteursDe(q), reglagesDe(l), cle); };
  const quandSuite = e => e.periode === "mois" ? "le 1er du mois prochain à 10 h" : "demain à 10 h";

  // logo du commerce servi par le serveur (Gmail bloque les images « data: » enregistrées dans la fiche)
  const logoBrut = p => { for (const v of [p.logoPng, p.logoData]) { const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(String(v || "")); if (m) return { type: m[1], data: Buffer.from(m[2], "base64") }; } return null; };
  const logoUrl = (pid, p) => { const b = logoBrut(p); if (b) return `${fonctions()}/kiffyEmailImage?l=${encodeURIComponent(pid)}&v=${h(b.data).slice(0, 12)}`; return /^https:\/\//.test(p.logo || "") ? p.logo : ""; };

  /* ---------- 📮 expéditeur propre à chaque commerce : <adresse>@nfcwork.ma (domaine authentifié chez Brevo) ----------
     fidProgrammes.emailExpediteur (admin seulement, comme toute la fiche) ; vide → créée ici depuis le nom, sans accents ni espaces.
     Jamais en double : kiffyAdmin/exp-<adresse> { cle } réserve l'adresse (même réservation dans l'admin NFC WORK).
     Un groupe (Jeff de Bruges Rabat + Kénitra) partage la même adresse et le nom du groupe. */
  const RESERVEES = new Set(["promo", "contact", "admin", "administrateur", "info", "infos", "support", "aide", "help", "hello", "bonjour", "noreply", "nepasrepondre",
    "postmaster", "abuse", "hostmaster", "webmaster", "mailerdaemon", "root", "security", "securite", "dmarc", "bounce", "bounces", "nfcwork", "kiffy", "facture", "factures",
    "facturation", "compta", "comptabilite", "commercial", "vente", "ventes", "rh", "jobs", "recrutement", "test", "tests", "demo", "wallet", "apple", "google", "brevo"]);
  const LOCAL_OK = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9.-]{1,38}[a-z0-9])$/;
  const versLocal = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30);
  const cleExp = (pid, p) => p.groupe && typeof p.groupe === "object" && p.groupe.id ? "g:" + String(p.groupe.id) : "p:" + pid;
  const nomExp = p => (propre(p.nomExpediteur, 70) || (p.groupe && p.groupe.id && propre(p.groupe.nom, 70)) || propre(p.nom, 70) || "Kiffy").replace(/\n/g, " ");
  const localActuel = p => { const m = /^([^@]+)@nfcwork\.ma$/.exec(normMail(p.emailExpediteur)); return m && LOCAL_OK.test(m[1]) && !RESERVEES.has(m[1]) ? m[1] : ""; };
  async function expediteurDe(pid, p, ref) {
    const cle = cleExp(pid, p), nom = nomExp(p);
    // prendre (ou confirmer) une adresse : libre → réservée pour ce commerce / ce groupe ; déjà à lui → gardée ; à un autre → refusée
    const prendre = (local, ecrire) => db.runTransaction(async t => {
      const r = db.doc("kiffyAdmin/exp-" + local), x = await t.get(r);
      if (x.exists && x.data().cle !== cle) return false;
      if (!x.exists) t.create(r, { cle, pid, nom, le: Timestamp.now() });
      if (ecrire) t.update(ref, { emailExpediteur: `${local}@${DOMAINE}` });
      return true;
    });
    const deja = localActuel(p);
    if (deja) {
      if (!(await prendre(deja, false))) throw new HttpsError("failed-precondition", `L’adresse d’envoi ${deja}@${DOMAINE} est déjà celle d’un autre commerce. NFC WORK doit la changer dans l’admin.`);
      return { email: `${deja}@${DOMAINE}`, nom };
    }
    // 👥 groupe : l'adresse déjà choisie pour une autre ville
    let base = "";
    if (cle.startsWith("g:")) (await db.collection("fidProgrammes").where("groupe.id", "==", cle.slice(2)).get()).docs
      .forEach(d => { if (!base && d.id !== pid) base = localActuel(d.data()); });
    const essais = base ? [base] : [];
    if (!base) {
      let b = versLocal(nom);
      if (b.length < 3 || RESERVEES.has(b)) b = versLocal(pid.replace(/-[a-z0-9]{4}$/, ""));   // nom en arabe, trop court ou réservé
      if (b.length < 3 || RESERVEES.has(b)) b = "commerce";
      for (let i = 1; i <= 30; i++) essais.push(i === 1 && !RESERVEES.has(b) ? b : b.slice(0, 28) + i);
    }
    for (const local of essais) if (LOCAL_OK.test(local) && await prendre(local, true)) return { email: `${local}@${DOMAINE}`, nom };
    throw new HttpsError("failed-precondition", "Impossible de créer l’adresse d’envoi de ce commerce. Contactez NFC WORK.");
  }
  // Brevo refuse l'expéditeur (adresse pas ajoutée ou pas vérifiée) : message clair, et l'envoi s'arrête tout de suite
  const expRefuse = r => !r.ok && [400, 403].includes(r.status) && /sender|exp[ée]diteur/i.test(String((r.data && (r.data.message || r.data.code)) || ""));
  const msgExpRefuse = exp => `Brevo refuse l’adresse d’envoi ${exp.email}. NFC WORK doit l’ajouter dans Brevo (Expéditeurs). Rien n’a été envoyé.`;

  /* ---------- appel à Brevo (clé jamais journalisée) ---------- */
  async function brevo(chemin, opts = {}) {
    const url = BREVO_URL.value().replace(/\/$/, "") + chemin;
    // 🧪 émulateur : seulement le faux Brevo local, jamais le vrai service
    if (EMU && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("Émulateur : envoi réel interdit");
    for (let essai = 0; essai < 2; essai++) {
      const r = await fetch(url, { method: opts.method || "GET", signal: AbortSignal.timeout(15000),
        headers: { "api-key": BREVO_API_KEY.value(), accept: "application/json", ...(opts.body ? { "content-type": "application/json" } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined }).catch(e => ({ ok: false, status: 0, text: async () => String(e && e.name) }));
      if (r.ok || (r.status && r.status !== 429 && r.status < 500) || essai) { const t = await r.text(); let data = null; try { data = JSON.parse(t); } catch (e) {} return { ok: r.ok, status: r.status, data }; }
      await new Promise(ok => setTimeout(ok, 1200));
    }
  }

  // adresses refusées par Brevo (rebonds définitifs, plaintes, blocages) → on ne leur écrit plus
  async function syncBloques() {
    const ref = db.doc("kiffyServeur/brevo"), s = await ref.get();
    if (s.exists && Date.now() - (s.data().sync || 0) < 5 * 60 * 1000) return;
    let offset = 0, total = 0;
    for (let page = 0; page < 50; page++) {
      const r = await brevo(`/smtp/blockedContacts?limit=100&offset=${offset}&sort=desc`);
      if (!r.ok) { console.log("brevo adresses bloquées : statut", r.status); return; }   // pas bloquant : Brevo refuse de toute façon ces adresses
      const L = (r.data && r.data.contacts) || [], b = db.batch();
      for (const c of L) { const m = normMail(c.email); if (m) b.set(db.doc("kiffyEmailsBloques/" + h(m)), { raison: String((c.reason && c.reason.code) || "bloque").slice(0, 40), source: "brevo", le: Timestamp.now() }, { merge: true }); }
      if (L.length) await b.commit();
      total += L.length; offset += L.length;
      if (L.length < 100) break;
    }
    await ref.set({ sync: Date.now(), bloques: total }, { merge: true });
  }

  /* ---------- 🏬 boutique de chaque client (commerces en groupe avec magasins : Jeff de Bruges) ----------
     = magasin de sa DERNIÈRE visite ou de son dernier cadeau enregistré avec un magasin (fidCartes/{cid}.hist[].mag : kiffyVisite y met
     le magasin de l'employé qui scanne, ou celui choisi sur le téléphone du gérant) ; sinon celui de la plaque scannée à l'inscription
     (fidCartes/{cid}.magInscription, posé par kiffyCarteBoutique). Ni l'un ni l'autre → boutique inconnue :
     ce client ne reçoit que les envois « Toutes les boutiques ». Les autres commerces ne changent pas (pas de lecture en plus). */
  const avecBoutiques = p => GR.enGroupe(p) && GR.magasinsDe(p).length > 0;
  const boutiqueDe = (p, carte) => {
    const ids = new Set(GR.magasinsDe(p).map(m => m.id));
    for (const e of (carte && Array.isArray(carte.hist) ? carte.hist : [])) if (e && e.mag && ids.has(e.mag)) return e.mag;   // hist : le plus récent d'abord
    // pas encore de visite en magasin : la boutique de la plaque scannée à l'inscription (kiffyCarteBoutique), si elle est connue
    return carte && carte.magInscription && ids.has(carte.magInscription) ? carte.magInscription : "";
  };
  // boutique demandée par l'app : "" = toutes ; sinon un magasin ACTIF de ce commerce
  const boutiqueDemandee = (p, mag) => {
    const m = String(mag || "");
    if (!m) return "";
    if (!avecBoutiques(p) || !GR.magasinActif(p, m)) throw new HttpsError("invalid-argument", "Boutique inconnue.");
    return m;
  };

  // destinataires : clients de CE commerce, case cochée, adresse valide, ni désinscrits ni bloqués, une fois par adresse
  // (+ leur boutique quand le commerce a des magasins)
  async function destinataires(pid, p) {
    const q = await db.collection("fidClients").where("pid", "==", pid).where("offresEmail", "==", true).get();
    const vus = new Map();
    for (const d of q.docs) { const f = d.data(), m = normMail(f.email); if (MAIL_OK.test(m) && !vus.has(m)) vus.set(m, { cid: d.id, email: m, prenom: majuscule(f.prenom) }); }
    const L = [...vus.values()], gardes = [], bq = !!(p && avecBoutiques(p));
    for (let i = 0; i < L.length; i += 150) {
      const part = L.slice(i, i + 150), n = bq ? 3 : 2;
      const snaps = await db.getAll(...part.flatMap(x => [db.doc("kiffyEmailsBloques/" + h(x.email)), db.doc(`kiffyDesinscrits/${pid}__${h(x.email)}`), ...(bq ? [db.doc("fidCartes/" + x.cid)] : [])]));
      part.forEach((x, k) => {
        if (snaps[n * k].exists || snaps[n * k + 1].exists) return;
        if (bq) { const c = snaps[n * k + 2]; x.mag = c.exists && c.data().pid === pid ? boutiqueDe(p, c.data()) : ""; }
        gardes.push(x);
      });
    }
    return gardes;
  }
  // nombre de clients par boutique (magasins actifs) + clients sans boutique connue (dont ceux d'une boutique désactivée : ils restent dans « Toutes »)
  const parBoutique = (p, L) => {
    const actifs = GR.magasinsDe(p).filter(m => m.actif !== false), n = {};
    L.forEach(x => { n[x.mag || ""] = (n[x.mag || ""] || 0) + 1; });
    const boutiques = actifs.map(m => ({ id: m.id, nom: String(m.nom || ""), n: n[m.id] || 0 }));
    return { boutiques, sansBoutique: L.length - boutiques.reduce((s, b) => s + b.n, 0) };
  };
  // répartition : ce qui part aujourd'hui (ce qui reste de la limite du jour), puis la limite entière chaque jour suivant à 10 h
  // (par mois : ce qui dépasse le mois part le mois suivant)
  const plan = (n, e) => {
    const auj = Math.min(n, e.restant), reste = n - auj;
    if (!reste) return { aujourdhui: auj, reste, joursEnPlus: 0 };
    if (e.periode === "mois") return { aujourdhui: auj, reste, joursEnPlus: null, moisProchain: true };
    const parJour = Math.min(e.limite, e.limiteCommerce);
    return { aujourdhui: auj, reste, joursEnPlus: parJour > 0 ? Math.ceil(reste / parJour) : null };
  };

  /* ---------- lien de désinscription signé, propre au commerce ---------- */
  let cleCache = "";
  async function cle() {
    if (cleCache) return cleCache;
    const ref = db.doc("kiffyServeur/cles");
    cleCache = await db.runTransaction(async t => {
      const s = await t.get(ref);
      if (s.exists && s.data().desinscription) return s.data().desinscription;
      const k = crypto.randomBytes(32).toString("hex"); t.set(ref, { desinscription: k }, { merge: true }); return k;
    });
    return cleCache;
  }
  const b64 = s => Buffer.from(s).toString("base64url");
  const jeton = async (pid, cid) => { const c = `${pid}|${cid}`; return `${b64(c)}.${crypto.createHmac("sha256", await cle()).update(c).digest("base64url").slice(0, 24)}`; };
  async function lireJeton(t) {
    const m = /^([A-Za-z0-9_-]{4,400})\.([A-Za-z0-9_-]{24})$/.exec(String(t || "")); if (!m) return null;
    const c = Buffer.from(m[1], "base64url").toString(), sig = crypto.createHmac("sha256", await cle()).update(c).digest("base64url").slice(0, 24);
    if (!egal(sig, m[2])) return null;
    const [pid, cid] = c.split("|"); return pid && cid ? { pid: nettoyer(pid), cid: nettoyer(cid) } : null;
  }
  const lienDesinscription = async (pid, cid) => { const t = await jeton(pid, cid); return { page: `${EMAIL_SITE.value()}/desinscription/?t=${t}`, unClic: `${fonctions()}/kiffyDesinscription?t=${t}` }; };

  /* ---------- l'e-mail (style iOS, une colonne, lisible sur téléphone) ---------- */
  function modeleEmail({ nom, couleur, logo, objet, message, image, prenom, carte, desinscription }) {
    const surCouleur = estClair(couleur) ? "#111111" : "#FFFFFF", police = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    const corps = esc(message).replace(/\n/g, "<br>"), apercu = esc(message.replace(/\s+/g, " ").slice(0, 110));
    const tete = logo ? `<img src="${esc(logo)}" width="64" height="64" alt="${esc(nom)}" style="display:block;width:64px;height:64px;border-radius:16px;border:0;background:#FFFFFF;object-fit:contain">`
      : `<div style="width:64px;height:64px;border-radius:16px;background:${couleur};color:${surCouleur};font:800 28px/64px ${police};text-align:center">${esc((nom.trim()[0] || "K").toUpperCase())}</div>`;
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(objet)}</title></head>
<body style="margin:0;padding:0;background:#F2F2F7;-webkit-text-size-adjust:100%;text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F2F2F7">${apercu}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F2F7"><tr><td align="center" style="padding:28px 14px 34px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 16px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">${tete}</td></tr>
<tr><td align="center" style="padding-top:10px;font:700 15px/1.3 ${police};color:#1C1C1E">${esc(nom)}</td></tr></table></td></tr>
<tr><td style="background:#FFFFFF;border-radius:24px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.06)">
<div style="height:6px;line-height:6px;font-size:0;background:${couleur}">&nbsp;</div>
${image ? `<img src="${esc(image)}" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0">` : ""}
<div style="padding:26px 24px 30px">
<p style="margin:0 0 8px;font:600 12px/1.4 ${police};letter-spacing:.08em;text-transform:uppercase;color:#8E8E93">Offre de ${esc(nom)}</p>
<h1 style="margin:0 0 16px;font:800 26px/1.22 ${police};color:#1C1C1E;letter-spacing:-.01em">${esc(objet)}</h1>
<p style="margin:0 0 12px;font:400 17px/1.55 ${police};color:#3A3A3C">Bonjour${prenom ? " " + esc(prenom) : ""},</p>
<p style="margin:0 0 26px;font:400 17px/1.55 ${police};color:#3A3A3C">${corps}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:14px;background:${couleur}">
<a href="${esc(carte)}" style="display:inline-block;padding:15px 24px;font:700 16px/1.2 ${police};color:${surCouleur};text-decoration:none;border-radius:14px">Voir ma carte de fidélité</a></td></tr></table>
</div></td></tr>
<tr><td align="center" style="padding:22px 18px 0;font:400 12.5px/1.6 ${police};color:#8E8E93">Vous recevez cet e-mail car vous avez accepté les offres de ${esc(nom)}.<br>
<a href="${esc(desinscription)}" style="color:#6E6E73;text-decoration:underline">Se désinscrire</a><br><span style="color:#AEAEB2">Carte de fidélité Kiffy · NFC WORK</span></td></tr>
</table></td></tr></table></body></html>`;
    const texte = `${objet}\n\nBonjour${prenom ? " " + prenom : ""},\n\n${message}\n\nVoir ma carte de fidélité : ${carte}\n\n—\nVous recevez cet e-mail car vous avez accepté les offres de ${nom}.\nSe désinscrire : ${desinscription}\n`;
    return { html, texte };
  }

  /* ---------- contenu saisi par le gérant ---------- */
  function contenu(d) {
    const objet = propre(d.objet, 90).replace(/\n/g, " "), message = propre(d.message, 2000);
    if (!objet) throw new HttpsError("invalid-argument", "Écrivez l’objet de l’e-mail.");
    if (!message) throw new HttpsError("invalid-argument", "Écrivez le message.");
    return { objet, message };
  }
  // image facultative (déjà réduite en JPEG par le téléphone) → stockée une fois, servie par le serveur
  async function enregistrerImage(dataUrl) {
    if (!dataUrl) return "";
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    const buf = m ? Buffer.from(m[1], "base64") : null;
    if (!buf || buf.length < 100 || buf.length > 700 * 1024 || buf[0] !== 0xFF || buf[1] !== 0xD8) throw new HttpsError("invalid-argument", "Image illisible ou trop lourde.");
    const id = h(buf).slice(0, 40), ref = db.doc("kiffyEmailMedia/" + id);
    if (!(await ref.get()).exists) await ref.set({ type: "image/jpeg", data: buf, le: Timestamp.now() });
    return `${fonctions()}/kiffyEmailImage?i=${id}`;
  }

  function verifierCommerce(p, pid) {
    if (pid) verifierOption(pid, p);
    if (p.arch || p.actif === false) throw new HttpsError("failed-precondition", "Ce commerce est en pause.");
    if (p.kiffy && p.kiffy.promo === false) throw new HttpsError("failed-precondition", "Les messages promo ne sont pas activés pour ce commerce. Contactez NFC WORK.");
  }

  // code du gérant vérifié par le serveur (même calcul que l'app) ; 5 erreurs → 15 minutes de blocage
  const hachePin = (pid, eid, pin) => h(`nfcw:${pid}:${eid}:${pin}`);
  async function verifierCode(pid, p, code) {
    code = String(code || "");
    if (!/^\d{4,8}$/.test(code)) throw new HttpsError("invalid-argument", "Tapez le code du gérant.");
    const eref = db.doc("kiffyServeur/essais-" + pid), es = await eref.get(), e = es.exists ? es.data() : {};
    if ((e.bloqueJusqua || 0) > Date.now()) throw new HttpsError("resource-exhausted", "Trop d’essais. Réessayez dans 15 minutes.");
    const ids = [pid];   // 👥 groupe : le code de la Propriétaire choisi dans une autre ville marche aussi (comme dans l'app)
    if (p.groupe && p.groupe.id && p.ownerEmail) (await db.collection("fidProgrammes").where("ownerEmail", "==", normMail(p.ownerEmail)).get()).docs
      .forEach(d => { if (d.id !== pid && d.data().groupe && d.data().groupe.id === p.groupe.id) ids.push(d.id); });
    let defini = false;
    for (const id of ids) {
      const s = await db.doc("fidSecrets/" + id).get(), g = s.exists && s.data().pins && s.data().pins.gerant;
      if (typeof g !== "string" || !g) continue;
      defini = true;
      if (egal(g, hachePin(id, "gerant", code))) { if (e.n) await eref.delete().catch(() => {}); return; }
    }
    if (!defini) throw new HttpsError("failed-precondition", "Choisissez d’abord le code du gérant dans l’app.");
    const n = (e.n || 0) + 1;
    await eref.set(n >= 5 ? { n: 0, bloqueJusqua: Date.now() + 15 * 60 * 1000 } : { n }, { merge: true });
    throw new HttpsError("permission-denied", n >= 5 ? "Trop d’essais. Réessayez dans 15 minutes." : "Code du gérant incorrect.");
  }

  const corpsBrevo = ({ p, exp, a, objet, html, texte, unClic, tags }) => ({
    sender: { name: exp.nom.slice(0, 70), email: exp.email }, to: [{ email: a }],
    replyTo: { email: reponseDe(p), name: exp.nom.slice(0, 70) }, subject: objet, htmlContent: html, textContent: texte,
    headers: { "List-Unsubscribe": `<${unClic}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }, tags: ["kiffy-promo", ...tags].map(t => String(t).slice(0, 50))
  });

  // un e-mail à un client (lien de désinscription signé, prénom, lien vers SA carte)
  async function envoiUn(c, x) {
    const lien = await lienDesinscription(c.pid, x.cid);
    const { html, texte } = modeleEmail({ nom: c.exp.nom, couleur: c.couleur, logo: c.logo, objet: c.objet, message: c.message, image: c.image, prenom: x.prenom, carte: `${EMAIL_SITE.value()}/f/?c=${x.cid}`, desinscription: lien.page });
    return brevo("/smtp/email", { method: "POST", body: corpsBrevo({ p: c.p, exp: c.exp, a: x.email, objet: c.objet, html, texte, unClic: lien.unClic, tags: [c.pid] }) });
  }
  // une liste de clients : le premier seul (si Brevo refuse l'adresse d'envoi, on s'arrête avant d'écrire aux autres), puis 8 à la fois
  async function envoiListe(c, L) {
    let ok = 0, ko = 0, i = 0, refus = false;
    const un = async x => {
      try {
        const r = await envoiUn(c, x);
        if (r.ok) ok++; else { ko++; if (expRefuse(r)) refus = true; console.log("brevo envoi : statut", r.status, r.data && r.data.code, c.exp.email); }
      } catch (e) { ko++; console.log("brevo envoi", e.message); }
    };
    if (L.length) await un(L[i++]);
    const travail = async () => { while (i < L.length && !refus) await un(L[i++]); };
    if (!refus && L.length > 1) await Promise.all(Array.from({ length: Math.min(8, L.length - 1) }, travail));
    return { ok, ko, refus, tentes: i };
  }

  const secrets = [BREVO_API_KEY], opts = { region: REGION, invoker: "public" };

  /* ===== 1) avant l'envoi : nombre exact de destinataires, limite du jour, aperçu ===== */
  const kiffyEmailPreparer = onCall({ ...opts, secrets, maxInstances: 5, timeoutSeconds: 60 }, async req => {
    const d = req.data || {}, { ref, p } = await kiffyCommerce(req.auth, d.pid), pid = ref.id;
    verifierOption(pid, p);   // 🔐 option coupée : le serveur refuse (l'app ne montre plus les e-mails)
    await syncBloques().catch(e => console.log("brevo sync", e.message));
    const mag = boutiqueDemandee(p, d.mag), tous = await destinataires(pid, p), q = await etatQuota(cleExp(pid, p)), couleur = couleurDe(p);
    const L = mag ? tous.filter(x => x.mag === mag) : tous;
    const { html } = modeleEmail({ nom: nomExp(p), couleur, logo: logoUrl(pid, p), objet: propre(d.objet, 90).replace(/\n/g, " ") || "Objet de l’e-mail",
      message: propre(d.message, 2000) || "Votre message apparaîtra ici.", image: d.avecImage ? "__IMAGE__" : "", prenom: "Prénom", carte: "#", desinscription: "#" });
    let bloque = "", exp = null; try { verifierCommerce(p, pid); exp = await expediteurDe(pid, p, ref); } catch (e) { bloque = e.message; }
    // 🏬 boutiques + envois répartis encore en cours (l'app les affiche, avec « Arrêter »)
    const bq = avecBoutiques(p) ? { mag, total: tous.length, ...parBoutique(p, tous) } : {};
    const suites = (await db.collection("kiffyEnvois").where("pid", "==", pid).where("statut", "in", ["suite", "pause"]).get()).docs
      .map(x => ({ id: x.id, objet: x.data().objet, magNom: x.data().magNom || "", statut: x.data().statut, envoyes: x.data().envoyes || 0, reste: (x.data().reste || []).length, cree: x.data().cree ? x.data().cree.toMillis() : 0 }))
      .sort((a, b) => a.cree - b.cree);
    return { destinataires: L.length, ...q, plan: plan(L.length, q), quand: quandSuite(q), ...bq, suites, expediteur: exp, reponse: reponseDe(p), test: mailDe(req.auth), html, bloque };
  });

  /* ===== 2) « M'envoyer un test » : à l'adresse du compte connecté seulement ===== */
  const kiffyEmailTest = onCall({ ...opts, secrets, maxInstances: 5, timeoutSeconds: 60 }, async req => {
    const d = req.data || {}, { ref, p } = await kiffyCommerce(req.auth, d.pid), pid = ref.id;
    verifierCommerce(p, pid);
    const { objet, message } = contenu(d), a = mailDe(req.auth), exp = await expediteurDe(pid, p, ref), cle = cleExp(pid, p);
    if (!MAIL_OK.test(a)) throw new HttpsError("failed-precondition", "Adresse du compte invalide.");
    const tref = db.doc(`kiffyServeur/tests-${pid}`), j = jourMaroc();
    const C = await db.runTransaction(async t => {
      const [ts, qs, ls] = await t.getAll(tref, QUOTA, REGLAGE), nt = ts.exists && ts.data().jour === j ? ts.data().n || 0 : 0;
      if (nt >= TESTS_JOUR) throw new HttpsError("resource-exhausted", `Maximum ${TESTS_JOUR} tests par jour.`);
      const C0 = compteursDe(qs), e = etatDe(C0, reglagesDe(ls), cle);
      if (e.restant < 1) throw new HttpsError("resource-exhausted", e.restantTotal < 1 ? `Limite d’e-mails ${e.periode === "mois" ? "du mois" : "du jour"} atteinte pour tous les commerces.` : `Limite d’e-mails de ce commerce atteinte ${e.periode === "mois" ? "ce mois-ci" : "aujourd’hui"}.`);
      t.set(tref, { jour: j, n: nt + 1 }); reserver(t, C0, cle, 1);
      return C0;
    });
    const image = await enregistrerImage(d.image), lien = await lienDesinscription(pid, "test");
    const { html, texte } = modeleEmail({ nom: exp.nom, couleur: couleurDe(p), logo: logoUrl(pid, p), objet, message, image, prenom: "Prénom", carte: `${EMAIL_SITE.value()}/f/?p=${encodeURIComponent(pid)}`, desinscription: lien.page });
    const r = await brevo("/smtp/email", { method: "POST", body: corpsBrevo({ p, exp, a, objet: "[Test] " + objet, html, texte, unClic: lien.unClic, tags: [pid, "test"] }) });
    if (!r.ok) {
      await rendreQuota(C, cle, 1);
      console.log("brevo test : statut", r.status, r.data && r.data.code, exp.email);
      if (expRefuse(r)) throw new HttpsError("failed-precondition", msgExpRefuse(exp).replace("Rien n’a été envoyé.", "Le test n’est pas parti."));
      throw new HttpsError("unavailable", r.status === 401 ? "Le service d’e-mail n’est pas encore branché (clé API)." : "Le test n’est pas parti. Réessayez.");
    }
    return { ok: true, a, de: exp };
  });

  /* ===== 3) l'envoi : code du gérant, une seule fois, limite réservée avant ===== */
  const kiffyEmailEnvoyer = onCall({ ...opts, secrets, maxInstances: 3, timeoutSeconds: 300, memory: "512MiB" }, async req => {
    const d = req.data || {}, { ref, p, estAdmin } = await kiffyCommerce(req.auth, d.pid), pid = ref.id;
    verifierCommerce(p, pid);
    const envoiId = String(d.envoiId || ""), cle = cleExp(pid, p);
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(envoiId)) throw new HttpsError("invalid-argument", "Envoi invalide.");
    const eref = db.doc("kiffyEnvois/" + envoiId), deja = await eref.get();
    if (deja.exists) { const x = deja.data(); if (x.pid !== pid) throw new HttpsError("permission-denied", "Envoi invalide."); return { deja: true, statut: x.statut, prevus: x.prevus || 0, envoyes: x.envoyes || 0, echecs: x.echecs || 0 }; }
    if (!estAdmin) await verifierCode(pid, p, d.code);
    const { objet, message } = contenu(d), magE = boutiqueDemandee(p, d.mag), empreinte = h(objet + "\n" + message + (magE ? "\n@" + magE : "")), exp = await expediteurDe(pid, p, ref);
    // même message déjà envoyé il y a moins de 10 minutes (page rechargée, deuxième téléphone…) → refusé
    const recents = await db.collection("kiffyEnvois").where("pid", "==", pid).where("empreinte", "==", empreinte).get();
    if (recents.docs.some(x => x.data().statut !== "refusé" && Date.now() - ((x.data().cree && x.data().cree.toMillis()) || 0) < 10 * 60 * 1000)) throw new HttpsError("already-exists", "Ce message vient déjà d’être envoyé.");
    await syncBloques().catch(e => console.log("brevo sync", e.message));
    const mag = magE, etaler = d.etaler === true, tous = await destinataires(pid, p);
    const L = mag ? tous.filter(x => x.mag === mag) : tous, magNom = mag ? GR.nomMagasin(p, mag) : "";
    if (!L.length) throw new HttpsError("failed-precondition", mag ? `Aucun client ${/^[aeiouyàâéèêîïôû]/i.test(magNom) ? "d’" : "de "}${magNom} n’a accepté de recevoir vos offres par e-mail pour le moment.` : "Aucun client n’a accepté de recevoir vos offres par e-mail pour le moment.");
    const image = await enregistrerImage(d.image), j = jourMaroc(), qui = mailDe(req.auth);
    let Lj = L, reste = [], C = null, E = null;
    // réservation de la limite + création de l'envoi, ensemble (deux clics → un seul passe)
    const res = await db.runTransaction(async t => {
      const [es, qs, ls] = await t.getAll(eref, QUOTA, REGLAGE);
      if (es.exists) return { deja: es.data() };
      C = compteursDe(qs); E = etatDe(C, reglagesDe(ls), cle);
      const dispo = E.restant, quand = E.periode === "mois" ? "ce mois-ci" : "aujourd’hui";
      // trop pour aujourd'hui : l'ancienne app refuse (comme avant) ; la nouvelle répartit (le reste part les jours suivants à 10 h)
      if (L.length > dispo && !etaler) throw new HttpsError("resource-exhausted", `Limite atteinte : il reste ${pluriel(dispo, "e-mail")} ${quand} pour ce commerce, et cet envoi en demande ${L.length}. Rien n’a été envoyé.`);
      if (L.length > dispo && (E.limite <= 0 || E.limiteCommerce <= 0)) throw new HttpsError("resource-exhausted", "Les e-mails promo sont arrêtés pour le moment (limite à 0). Contactez NFC WORK.");
      Lj = L.slice(0, dispo); reste = L.slice(dispo).map(x => x.cid);   // jamais deux fois le même client : chacun est soit aujourd'hui, soit dans « reste »
      reserver(t, C, cle, Lj.length);
      t.create(eref, { pid, commerce: String(p.nom || "").slice(0, 60), de: exp.email, qui, objet, empreinte, image: image ? 1 : 0, prevus: L.length, envoyes: 0, echecs: 0, statut: "en cours", cree: Timestamp.now(),
        ...(mag ? { mag, magNom } : {}), ...(reste.length ? { reste, message, imageUrl: image || "", aujourdhui: Lj.length, jourSuite: j } : {}) });   // jourSuite : la suite commence demain
      return {};
    });
    if (res.deja) return { deja: true, statut: res.deja.statut, prevus: res.deja.prevus || 0, envoyes: res.deja.envoyes || 0, echecs: res.deja.echecs || 0 };
    const ctx = { pid, p, exp, objet, message, image, couleur: couleurDe(p), logo: logoUrl(pid, p) };
    const { ok, ko, refus } = await envoiListe(ctx, Lj);
    const ou = magNom ? ` (${magNom})` : "", qr = { role: estAdmin ? "admin" : "gerant", qui, action: "email", pid, commerce: String(p.nom || "") };
    if (refus) {
      await rendreQuota(C, cle, Lj.length - ok);   // échecs + jamais tentés : rendus à la limite
      await eref.update({ envoyes: ok, echecs: Lj.length - ok, statut: ok ? "fini" : "refusé", fini: Timestamp.now(), ...(reste.length ? { reste: [], annules: reste.length } : {}) });
      await journal({ ...qr, detail: `E-mail « ${objet} »${ou} : adresse d’envoi ${exp.email} refusée par Brevo, ${ok} envoyé${ok > 1 ? "s" : ""}` });
      if (!ok) throw new HttpsError("failed-precondition", msgExpRefuse(exp));
      return { prevus: L.length, envoyes: ok, echecs: Lj.length - ok, de: exp.email };
    }
    await rendreQuota(C, cle, ko);   // les échecs ne comptent pas
    const suite = reste.length > 0;
    await eref.update({ envoyes: ok, echecs: ko, statut: suite ? "suite" : "fini", ...(suite ? {} : { fini: Timestamp.now() }) });
    await journal({ ...qr, detail: `E-mail « ${objet} »${ou} : ${ok} envoyé${ok > 1 ? "s" : ""}, ${ko} échec${ko > 1 ? "s" : ""}${suite ? `, ${reste.length} pour les jours suivants` : ""}` });
    const q2 = await etatQuota(cle), pn = plan(reste.length, { ...q2, restant: 0 });
    return { prevus: L.length, envoyes: ok, echecs: ko, de: exp.email, ...(suite ? { reste: reste.length, joursEnPlus: pn.joursEnPlus, quand: quandSuite(q2) } : {}) };
  });

  /* ===== 3 bis) la suite des envois répartis : chaque jour à 10 h, dans ce qui reste de la limite du jour ===== */
  async function continuer(id) {
    const eref = db.doc("kiffyEnvois/" + id), j = jourMaroc();
    // 🔐 option e-mails coupée par NFC WORK : la suite est mise EN PAUSE (rien n'est annulé) ; réactivée : elle reprend
    const s0 = await eref.get();
    if (!s0.exists || !["suite", "pause"].includes(s0.data().statut)) return null;
    const x0 = s0.data(), ps0 = await db.doc("fidProgrammes/" + x0.pid).get(), p0 = ps0.exists ? ps0.data() : null;
    if (p0 && !emailsActifs(x0.pid, p0)) {
      if (x0.statut !== "pause") {
        await eref.update({ statut: "pause", raison: "option e-mails désactivée", pauseLe: Timestamp.now() });
        await journal({ role: "systeme", action: "email", pid: x0.pid, commerce: String(p0.nom || ""), detail: `E-mail « ${x0.objet} » : suite en pause (option e-mails désactivée), ${pluriel((x0.reste || []).length, "e-mail")} en attente` });
      }
      return { pause: true };
    }
    if (x0.statut === "pause") await eref.update({ statut: "suite", raison: FieldValue.delete(), repriseLe: Timestamp.now() });
    const cle = p0 ? cleExp(x0.pid, p0) : "p:" + x0.pid;
    let C = null;
    // on prend les clients du jour ET on les retire de « reste » dans la même transaction : même si la fonction s'arrête, personne ne reçoit deux fois
    const pris = await db.runTransaction(async t => {
      const [es, qs, ls] = await t.getAll(eref, QUOTA, REGLAGE);
      if (!es.exists || es.data().statut !== "suite") return null;
      C = compteursDe(qs);
      const x = es.data(), dispo = etatDe(C, reglagesDe(ls), cle).restant;
      if (x.jourSuite === j || !dispo) return null;   // une fois par jour ; rien de libre aujourd'hui → demain
      const L = (x.reste || []).slice(0, dispo);
      reserver(t, C, cle, L.length);
      t.update(eref, { reste: (x.reste || []).slice(L.length), statut: "en cours", jourSuite: j });
      return { x, L };
    });
    if (!pris || !pris.L.length) return null;
    const { x, L } = pris, ps = await db.doc("fidProgrammes/" + x.pid).get(), p = ps.exists ? ps.data() : null;
    const arret = async raison => { await rendreQuota(C, cle, L.length); await eref.update({ statut: "arrêté", raison, annules: L.length + ((await eref.get()).data().reste || []).length, reste: [], fini: Timestamp.now() }); return { arret: raison }; };
    if (!p) return arret("commerce introuvable");
    try { verifierCommerce(p); } catch (e) { return arret(e.message); }
    let exp; try { exp = await expediteurDe(x.pid, p, ps.ref); } catch (e) { return arret(e.message); }
    // chaque client est revérifié le jour même : toujours d'accord, pas désinscrit, pas bloqué, toujours de ce commerce
    const fiches = [];
    for (let i = 0; i < L.length; i += 100) fiches.push(...await db.getAll(...L.slice(i, i + 100).map(cid => db.doc("fidClients/" + cid))));
    const cand = fiches.map(f => f.exists && f.data().pid === x.pid && f.data().offresEmail === true && MAIL_OK.test(normMail(f.data().email)) ? { cid: f.id, email: normMail(f.data().email), prenom: majuscule(f.data().prenom) } : null).filter(Boolean);
    const vus = new Set(), dest = [];
    for (let i = 0; i < cand.length; i += 150) {
      const part = cand.slice(i, i + 150), sn = await db.getAll(...part.flatMap(c => [db.doc("kiffyEmailsBloques/" + h(c.email)), db.doc(`kiffyDesinscrits/${x.pid}__${h(c.email)}`)]));
      part.forEach((c, k) => { if (!sn[2 * k].exists && !sn[2 * k + 1].exists && !vus.has(c.email)) { vus.add(c.email); dest.push(c); } });
    }
    const ctx = { pid: x.pid, p, exp, objet: x.objet, message: x.message || "", image: x.imageUrl || "", couleur: couleurDe(p), logo: logoUrl(x.pid, p) };
    const { ok, ko, refus } = await envoiListe(ctx, dest);
    await rendreQuota(C, cle, L.length - ok);   // ignorés (plus d'accord, désinscrits…) et échecs : rendus à la limite
    const apres = (await eref.get()).data(), resteN = (apres.reste || []).length;
    const fin = refus || !resteN;
    await eref.update({ envoyes: (apres.envoyes || 0) + ok, echecs: (apres.echecs || 0) + ko, ignores: (apres.ignores || 0) + (L.length - dest.length),
      statut: refus ? "arrêté" : resteN ? "suite" : "fini", ...(refus ? { raison: "adresse d’envoi refusée par Brevo", annules: resteN + dest.length - ok, reste: [] } : {}), ...(fin ? { fini: Timestamp.now() } : {}) });
    await journal({ role: "systeme", action: "email", pid: x.pid, commerce: String(p.nom || ""), detail: `E-mail « ${x.objet} »${x.magNom ? ` (${x.magNom})` : ""}, suite : ${ok} envoyé${ok > 1 ? "s" : ""}${ko ? `, ${ko} échec${ko > 1 ? "s" : ""}` : ""}${refus ? ", arrêté (adresse d’envoi refusée)" : resteN ? `, ${resteN} pour les jours suivants` : ", terminé"}` });
    return { ok, ko, ignores: L.length - dest.length, reste: refus ? 0 : resteN };
  }
  const kiffyEmailSuite = onSchedule({ schedule: "0 10 * * *", timeZone: "Africa/Casablanca", region: REGION, secrets, timeoutSeconds: 540, memory: "512MiB", maxInstances: 1 }, async () => {
    const s = await db.collection("kiffyEnvois").where("statut", "in", ["suite", "pause"]).get();
    // le plus ancien d'abord : chaque envoi avance tant qu'il reste de la place aujourd'hui
    for (const d of s.docs.sort((a, b) => ((a.data().cree && a.data().cree.toMillis()) || 0) - ((b.data().cree && b.data().cree.toMillis()) || 0)))
      await continuer(d.id).then(r => r && console.log("suite", d.id, JSON.stringify(r))).catch(e => console.log("suite", d.id, e.message));
  });

  /* ===== 3 ter) « Arrêter » un envoi réparti : ce qui n'est pas encore parti est annulé ===== */
  const kiffyEmailArreter = onCall({ ...opts, maxInstances: 3 }, async req => {
    const d = req.data || {}, { ref, p, estAdmin } = await kiffyCommerce(req.auth, d.pid), pid = ref.id, id = String(d.envoiId || "");
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(id)) throw new HttpsError("invalid-argument", "Envoi invalide.");
    const eref = db.doc("kiffyEnvois/" + id);
    const n = await db.runTransaction(async t => {
      const s = await t.get(eref);
      if (!s.exists || s.data().pid !== pid) throw new HttpsError("not-found", "Envoi introuvable.");
      if (!["suite", "pause"].includes(s.data().statut)) throw new HttpsError("failed-precondition", s.data().statut === "en cours" ? "Cet envoi part en ce moment : réessayez dans quelques minutes." : "Cet envoi est déjà terminé.");
      const k = (s.data().reste || []).length; t.update(eref, { statut: "arrêté", raison: "arrêté par le commerce", annules: k, reste: [], fini: Timestamp.now() }); return k;
    });
    const x = (await eref.get()).data();
    await journal({ role: estAdmin ? "admin" : "gerant", qui: mailDe(req.auth), action: "email", pid, commerce: String(p.nom || ""), detail: `E-mail « ${x.objet} »${x.magNom ? ` (${x.magNom})` : ""} : suite arrêtée, ${n} e-mail${n > 1 ? "s" : ""} annulé${n > 1 ? "s" : ""}` });
    return { ok: true, annules: n };
  });

  /* ===== 3 quater) 🏬 boutique notée à l'inscription : la carte vient d'être créée depuis une plaque posée dans une boutique =====
     Appelée par /f/ juste après « Créer ma carte » (lien de la plaque : /f/<commerce>?pl=KF-XXXX). Rien n'est cru sur parole :
     la boutique vient de fidPlaques (côté serveur), la plaque doit être celle du commerce de la carte, la carte doit avoir moins de 15 minutes
     et ne pas avoir déjà de boutique d'inscription. Sinon rien ne change (même fonctionnement qu'avant). */
  const kiffyCarteBoutique = onCall({ ...opts, maxInstances: 5, timeoutSeconds: 20 }, async req => {
    const d = req.data || {}, cid = String(d.cid || ""), code = String(d.plaque || "").toUpperCase();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(cid) || !/^KF-[A-Z0-9]{4,8}$/.test(code)) return { ok: false };
    const [pl, cs] = await db.getAll(db.doc("fidPlaques/" + code), db.doc("fidCartes/" + cid));
    if (!pl.exists || !cs.exists) return { ok: false };
    const mag = String(pl.data().magasin || ""), pid = pl.data().pid, c = cs.data();
    if (!mag || !pid || c.pid !== pid || c.magInscription) return { ok: false };
    const cree = c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0;
    if (!cree || Date.now() - cree > 15 * 60 * 1000) return { ok: false };
    const ps = await db.doc("fidProgrammes/" + pid).get();
    if (!ps.exists || !avecBoutiques(ps.data()) || !GR.magasinActif(ps.data(), mag)) return { ok: false };
    await cs.ref.update({ magInscription: mag });
    return { ok: true };
  });

  /* ===== 4) désinscription (page du site + désabonnement en un clic des messageries) ===== */
  const kiffyDesinscription = onRequest({ ...opts, maxInstances: 5, cors: true }, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const v = await lireJeton(req.query.t || (req.body && req.body.t)).catch(() => null);
    if (!v) return res.status(400).json({ ok: false, erreur: "Ce lien n’est pas valide." });
    const s = await db.doc("fidProgrammes/" + v.pid).get();
    if (!s.exists) return res.status(404).json({ ok: false, erreur: "Commerce introuvable." });
    const p = s.data(), test = v.cid === "test";
    const fiche = test ? null : await db.doc("fidClients/" + v.cid).get(), f = fiche && fiche.exists && fiche.data().pid === v.pid ? fiche.data() : null, m = f ? normMail(f.email) : "";
    const dref = m ? db.doc(`kiffyDesinscrits/${v.pid}__${h(m)}`) : null;
    if (req.method === "GET") return res.json({ ok: true, nom: nomExp(p), couleur: couleurDe(p), logo: logoUrl(v.pid, p), test, deja: !!(dref && (await dref.get()).exists) });
    if (req.method !== "POST") return res.status(405).json({ ok: false });
    if (dref) {
      await dref.set({ pid: v.pid, cid: v.cid, le: Timestamp.now() });
      // toutes les fiches de cette adresse chez CE commerce (un client peut avoir 2 cartes) ; les cartes ne sont pas touchées
      const memes = await db.collection("fidClients").where("pid", "==", v.pid).where("email", "==", m).get(), b = db.batch();
      memes.docs.forEach(x => b.update(x.ref, { offresEmail: false, desinscritLe: FieldValue.serverTimestamp() }));
      if (!memes.docs.some(x => x.id === fiche.id)) b.update(fiche.ref, { offresEmail: false, desinscritLe: FieldValue.serverTimestamp() });
      await b.commit();
      await journal({ role: "systeme", action: "desinscription", pid: v.pid, commerce: String(p.nom || ""), detail: "Un client s’est désinscrit des e-mails" });
    }
    return res.json({ ok: true, nom: nomExp(p), test });
  });

  /* ===== 5) images des e-mails (logo du commerce, image de la promo) ===== */
  const kiffyEmailImage = onRequest({ ...opts, maxInstances: 10 }, async (req, res) => {
    const i = String(req.query.i || ""), l = nettoyer(req.query.l || "");
    if (/^[a-f0-9]{40}$/.test(i)) {
      const s = await db.doc("kiffyEmailMedia/" + i).get();
      if (!s.exists) return res.status(404).end();
      res.set({ "Content-Type": s.data().type || "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" });
      return res.send(Buffer.from(s.data().data));
    }
    if (l) {
      const s = await db.doc("fidProgrammes/" + l).get(), b = s.exists ? logoBrut(s.data()) : null;
      if (!b) return res.status(404).end();
      res.set({ "Content-Type": b.type, "Cache-Control": "public, max-age=86400" });
      return res.send(b.data);
    }
    res.status(400).end();
  });

  return { kiffyEmailPreparer, kiffyEmailTest, kiffyEmailEnvoyer, kiffyEmailSuite, kiffyEmailArreter, kiffyCarteBoutique, kiffyDesinscription, kiffyEmailImage };
};
