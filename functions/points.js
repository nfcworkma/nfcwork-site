/* =========================================================
   NFC WORK — Kiffy : MODE POINTS (règles communes, sans base de données)
   Un commerce est soit en mode Visites (type « visites » / « articles » : 1 tampon par passage),
   soit en mode Points (type « montant ») : le commerçant saisit le montant, les points sont calculés.
   Réglages (fidProgrammes) en mode Points :
     dhParPoint       1 point pour X DH (arrondi vers le bas)
     minMontant       montant minimum d'une commande (DH)
     plafondCommande  montant maximum d'une commande (DH), contre les erreurs de saisie
     plafondJour      montant maximum par carte et par jour (DH)
     paliers          [{ points, cadeau }] : plusieurs cadeaux possibles (objectif/recompense = le 1er, pour l'existant)
     annivPoints      points offerts le jour de l'anniversaire
   ========================================================= */
const POINTS_DEFAUTS = { dhParPoint: 10, minMontant: 0, plafondCommande: 5000, plafondJour: 5000, annivPoints: 0 };
const POINTS_LIMITES = { dhParPoint: [1, 1000], minMontant: [0, 100000], plafondCommande: [1, 1000000], plafondJour: [1, 1000000], annivPoints: [0, 10000] };
const ANNULATION_MIN = 10;   // « Annuler » la dernière opération pendant 10 minutes
const modePoints = p => !!p && p.type === "montant";
const entier = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const reglage = (p, k) => { const [a, b] = POINTS_LIMITES[k]; return Math.min(b, Math.max(a, entier(p && p[k], POINTS_DEFAUTS[k]))); };
// paliers triés ; sans paliers enregistrés : l'objectif et la récompense habituels
function paliersDe(p) {
  const l = (Array.isArray(p && p.paliers) ? p.paliers : []).map(x => ({ points: entier(x && x.points, 0), cadeau: String((x && x.cadeau) || "").trim().slice(0, 80) }))
    .filter(x => x.points >= 1 && x.cadeau).sort((a, b) => a.points - b.points);
  return l.length ? l : [{ points: Math.max(1, entier(p && p.objectif, 10)), cadeau: String((p && p.recompense) || "Une récompense").slice(0, 80) }];
}
// le prochain cadeau à atteindre (ou null si tous sont atteints) et ce qui manque
function prochainPalier(p, pts) {
  const l = paliersDe(p), s = l.find(x => x.points > pts);
  return s ? { palier: s, manque: s.points - pts } : null;
}
const pointsPour = (p, montant) => Math.floor(Math.max(0, Number(montant) || 0) / reglage(p, "dhParPoint"));
// validation des réglages envoyés par le tableau de bord (erreur en français, ou null)
function verifierReglagesPoints(c) {
  for (const k of Object.keys(POINTS_LIMITES)) if (k in c) {
    const n = Number(c[k]), [a, b] = POINTS_LIMITES[k];
    if (!Number.isInteger(n) || n < a || n > b) return `Valeur invalide pour « ${k} » (entre ${a} et ${b}).`;
  }
  if ("paliers" in c) {
    if (!Array.isArray(c.paliers) || c.paliers.length < 1 || c.paliers.length > 6) return "Ajoutez de 1 à 6 paliers de récompense.";
    for (const x of c.paliers) {
      const n = Number(x && x.points);
      if (!Number.isInteger(n) || n < 1 || n > 1000000 || !String((x && x.cadeau) || "").trim()) return "Chaque palier a un nombre de points et un cadeau.";
    }
    if (new Set(c.paliers.map(x => Number(x.points))).size !== c.paliers.length) return "Deux paliers ont le même nombre de points.";
  }
  if ("plafondCommande" in c && "minMontant" in c && Number(c.minMontant) > Number(c.plafondCommande)) return "Le minimum dépasse le plafond par commande.";
  return null;
}
module.exports = { POINTS_DEFAUTS, POINTS_LIMITES, ANNULATION_MIN, modePoints, reglage, paliersDe, prochainPalier, pointsPour, verifierReglagesPoints };
