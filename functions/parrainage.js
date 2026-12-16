/* =========================================================
   NFC WORK — Kiffy : PARRAINAGE (logique serveur, branchée dans index.js)
   - chaque carte d'un commerce où le parrainage est activé reçoit un code court (codeParrain, 6 caractères)
     → lien de parrainage : nfcwork.ma/f/<commerce>?ref=<CODE>
   - un nouveau client qui crée sa carte avec ce lien → fidParrainages/<sa carte> « en_attente » (aucun point)
   - à son PREMIER tampon (le « total » de sa carte augmente) → « valide » : tampons offerts au parrain
     (+ bonus de bienvenue pour le filleul si réglé). Les récompenses n'ajoutent que des « points »,
     jamais du « total » : elles ne comptent donc jamais comme un tampon.
   Collections réservées aux Functions (fermées par la règle « tout le reste est fermé ») :
     fidCodesParrain/<pid>_<CODE>  { cid, pid, appareils[], m: { "202612": 3 } }   (unicité du code + plafond du mois)
     fidParrainages/<cid filleul>  { pid, ownerEmail, parrainCid, parrainNom, filleulCid, filleulNom, code, statut, creeLe, valideLe, … }
   Réglages du commerce (fidProgrammes) : parrainActif, parrainTampons, parrainBonus, parrainPlafond
   ========================================================= */
const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // sans 0/O, 1/I/L
const LIMITES = { parrainTampons: [1, 20], parrainBonus: [0, 20], parrainPlafond: [1, 100] };
const DEFAUTS = { parrainTampons: 1, parrainBonus: 0, parrainPlafond: 5 };
// parrainage permis : « Autorisé » / « Bloqué » par NFC WORK (parrainAcces), sinon selon le pack : Pro seulement
// (pack choisi dans la fiche, sinon celui de l'abonnement ; ancien tarif = « standard », comme l'Essentiel)
const packDe = p => { const k = (p && p.kiffy) || {}, ok = v => ["essentiel", "pro", "standard"].includes(v); return ok(p && p.pack) ? p.pack : ok(k.pack) ? k.pack : k.formule && k.formule !== "pack" ? "standard" : ""; };
const parrainPermis = p => !!p && (p.parrainAcces === "autorise" ? true : p.parrainAcces === "bloque" ? false : packDe(p) === "pro");
// mode Points : les récompenses de parrainage sont des points (bornes plus larges)
const LIMITES_POINTS = { parrainTampons: [1, 10000], parrainBonus: [0, 10000], parrainPlafond: [1, 100] };
const limitesParrain = type => type === "montant" ? LIMITES_POINTS : LIMITES;
const borne = (k, v, type) => { const L = limitesParrain(type), n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(L[k][1], Math.max(L[k][0], n)) : DEFAUTS[k]; };
const reglesParrain = p => ({ actif: !!p && p.parrainActif === true && parrainPermis(p), tampons: borne("parrainTampons", p && p.parrainTampons, p && p.type),
  bonus: borne("parrainBonus", p && p.parrainBonus, p && p.type), plafond: borne("parrainPlafond", p && p.parrainPlafond, p && p.type) });
const codeOk = c => /^[A-Z2-9]{6}$/.test(String(c || "")) && [...c].every(x => ALPHA.includes(x));
const appareilOk = a => /^[A-Za-z0-9_-]{12,64}$/.test(String(a || ""));
const telNorm = t => String(t || "").replace(/\D/g, "").slice(-9);
const prenom = s => String(s || "").trim().split(/\s+/)[0].slice(0, 30);
const ms = v => v && v.toMillis ? v.toMillis() : typeof v === "number" ? v : v ? Date.parse(v) || 0 : 0;
const DELAI_INSCRIPTION = 30 * 60000;   // le parrainage se déclare juste après la création de la carte

module.exports = ({ db, FieldValue, Timestamp, mois, aleatoire }) => {
  const nouveauCode = () => { const b = aleatoire(6); let s = ""; for (const x of b) s += ALPHA[x % ALPHA.length]; return s; };
  const refCode = (pid, code) => db.doc(`fidCodesParrain/${pid}_${code}`);

  // code court et unique (dans le commerce) pour une carte ; ne change jamais une fois donné
  async function attribuerCode(cid) {
    const cref = db.doc("fidCartes/" + cid);
    for (let essai = 0; essai < 6; essai++) {
      const code = nouveauCode();
      const r = await db.runTransaction(async t => {
        const c = await t.get(cref);
        if (!c.exists) return { code: "" };
        if (c.data().codeParrain) return { code: c.data().codeParrain };
        const k = refCode(c.data().pid, code);
        if ((await t.get(k)).exists) return null;   // déjà pris dans ce commerce → un autre
        t.create(k, { cid, pid: c.data().pid, appareils: [], m: {}, cree: Timestamp.now() });
        t.update(cref, { codeParrain: code });
        return { code, nouveau: true };
      });
      if (r) return r;
    }
    throw new Error("code de parrainage : trop de collisions");
  }
  // toutes les cartes d'un commerce (à l'activation du parrainage)
  async function codesCommerce(pid) {
    const s = await db.collection("fidCartes").where("pid", "==", pid).get();
    let n = 0;
    for (const d of s.docs) if (!d.data().codeParrain) { await attribuerCode(d.id); n++; }
    return { cartes: s.size, nouveaux: n };
  }

  // la page /f/ du parrain retient le téléphone qui affiche sa carte (anti « je me parraine moi-même »)
  async function noterAppareil(cid, appareil) {
    if (!appareilOk(appareil)) return { ok: false };
    const c = await db.doc("fidCartes/" + cid).get();
    if (!c.exists || !c.data().codeParrain) return { ok: false };
    const k = refCode(c.data().pid, c.data().codeParrain), d = await k.get();
    if (!d.exists || (d.data().appareils || []).includes(appareil) || (d.data().appareils || []).length >= 10) return { ok: true };
    await k.update({ appareils: FieldValue.arrayUnion(appareil) });
    return { ok: true };
  }

  // juste après la création d'une carte avec ?ref=CODE : parrainage « en_attente », aucun point
  async function declarer({ cid, ref, appareil, maintenant = Date.now() }) {
    const non = raison => ({ ok: false, raison });
    const code = String(ref || "").toUpperCase();
    if (!cid || !codeOk(code)) return non("code");
    const cref = db.doc("fidCartes/" + cid), c0 = await cref.get();
    if (!c0.exists) return non("carte");
    const c = c0.data();
    // seulement une carte toute neuve : un client qui avait déjà une carte ici ne peut pas devenir filleul
    if ((c.total || 0) !== 0 || (c.points || 0) !== 0 || !ms(c.createdAt) || maintenant - ms(c.createdAt) > DELAI_INSCRIPTION) return non("ancienne");
    if (c.parrainage) return non("deja");
    const p0 = await db.doc("fidProgrammes/" + c.pid).get(), p = p0.exists ? p0.data() : null;
    if (!p || p.actif === false || !reglesParrain(p).actif) return non("inactif");
    const k = await refCode(c.pid, code).get();
    if (!k.exists || k.data().pid !== c.pid) return non("code");   // même commerce uniquement
    const parrainCid = k.data().cid;
    if (parrainCid === cid) return non("soi");
    const pa = await db.doc("fidCartes/" + parrainCid).get();
    if (!pa.exists || pa.data().pid !== c.pid) return non("code");
    if (telNorm(c.tel) && telNorm(c.tel) === telNorm(pa.data().tel)) return non("soi");
    if (appareilOk(appareil)) {
      if ((k.data().appareils || []).includes(appareil)) return non("soi");          // le téléphone du parrain
      const s = await db.collection("fidParrainages").where("appareil", "==", appareil).get();
      if (s.docs.some(d => d.data().pid === c.pid)) return non("appareil");           // un téléphone = un seul filleul par commerce
    }
    const pref = db.doc("fidParrainages/" + cid);
    try {
      await db.runTransaction(async t => {
        if ((await t.get(pref)).exists) throw Object.assign(new Error("deja"), { deja: true });
        t.create(pref, { pid: c.pid, ownerEmail: c.ownerEmail || "", parrainCid, parrainNom: String(pa.data().nom || "").slice(0, 60), filleulCid: cid,
          filleulNom: String(c.nom || "").slice(0, 60), code, statut: "en_attente", creeLe: Timestamp.now(), appareil: appareilOk(appareil) ? appareil : "" });
        t.update(cref, { parrainage: "en_attente" });
      });
    } catch (e) { if (e.deja) return non("deja"); throw e; }
    return { ok: true, bonus: reglesParrain(p).bonus, parrain: prenom(pa.data().nom) };
  }

  // la carte vient de changer : si c'est le 1er tampon d'un filleul en attente → parrainage validé
  // (seule une hausse du « total » compte : visite, scan à la caisse, ajout du commerçant)
  const premierTampon = (avant, apres) => !!avant && !!apres && apres.parrainage === "en_attente" && (apres.total || 0) > (avant.total || 0);
  async function valider(cid) {
    const pref = db.doc("fidParrainages/" + cid), fref = db.doc("fidCartes/" + cid), mk = mois();
    return db.runTransaction(async t => {
      const pr = await t.get(pref), f = await t.get(fref);
      if (!pr.exists || pr.data().statut !== "en_attente" || !f.exists) return null;
      const x = pr.data(), p0 = await t.get(db.doc("fidProgrammes/" + x.pid)), p = p0.exists ? p0.data() : null, R = reglesParrain(p);
      const aref = db.doc("fidCartes/" + x.parrainCid), a = await t.get(aref), kref = refCode(x.pid, x.code), k = await t.get(kref);
      const maintenant = Date.now(), fin = { valideLe: Timestamp.now(), mois: mk };
      if (!R.actif || !p || p.actif === false) {   // parrainage coupé entre-temps : pas de récompense
        t.update(pref, { ...fin, statut: "annule", motif: "parrainage désactivé" }); t.update(fref, { parrainage: "annule" });
        return { statut: "annule" };
      }
      const dejaCeMois = (k.exists && (k.data().m || {})[mk]) || 0, plafond = dejaCeMois >= R.plafond;
      const parrainOk = a.exists && a.data().pid === x.pid && !plafond;
      if (parrainOk) {
        t.update(aref, { points: FieldValue.increment(R.tampons),
          hist: [{ a: "parrain", n: R.tampons, t: maintenant, e: prenom(f.data().nom), eid: "" }, ...(Array.isArray(a.data().hist) ? a.data().hist : [])].slice(0, 15) });
        t.update(kref, { ["m." + mk]: FieldValue.increment(1) });
      }
      const filleul = { parrainage: "valide" };
      if (R.bonus > 0) Object.assign(filleul, { points: FieldValue.increment(R.bonus),
        hist: [{ a: "bienvenue", n: R.bonus, t: maintenant, e: prenom(x.parrainNom), eid: "" }, ...(Array.isArray(f.data().hist) ? f.data().hist : [])].slice(0, 15) });
      t.update(fref, filleul);
      t.update(pref, { ...fin, statut: "valide", tamponsParrain: parrainOk ? R.tampons : 0, bonusFilleul: R.bonus,
        ...(plafond ? { motif: `plafond de ${R.plafond} parrainages ce mois-ci` } : !a.exists ? { motif: "carte du parrain supprimée" } : {}) });
      return { statut: "valide", parrainCid: parrainOk ? x.parrainCid : "", filleulCid: cid, tampons: parrainOk ? R.tampons : 0, bonus: R.bonus, plafond,
        pid: x.pid, commerce: p.nom || "", parrainNom: x.parrainNom, filleulNom: x.filleulNom };
    });
  }

  // tableau de bord du commerçant : les derniers parrainages
  async function liste(pid) {
    const s = await db.collection("fidParrainages").where("pid", "==", pid).get();
    return s.docs.map(d => { const x = d.data(); return { id: d.id, statut: x.statut, parrain: x.parrainNom || "", filleul: x.filleulNom || "", parrainCid: x.parrainCid, filleulCid: x.filleulCid,
      creeLe: ms(x.creeLe), valideLe: ms(x.valideLe), tampons: x.tamponsParrain || 0, bonus: x.bonusFilleul || 0, motif: x.motif || "" }; })
      .sort((a, b) => (b.valideLe || b.creeLe) - (a.valideLe || a.creeLe)).slice(0, 200);
  }

  return { reglesParrain, codeOk, attribuerCode, codesCommerce, noterAppareil, declarer, premierTampon, valider, liste, LIMITES, DEFAUTS };
};
module.exports.reglesParrain = reglesParrain;
module.exports.parrainPermis = parrainPermis;
module.exports.packDe = packDe;
module.exports.limitesParrain = limitesParrain;
module.exports.LIMITES = LIMITES;
