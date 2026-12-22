/* =========================================================
   NFC WORK — Kiffy : GROUPES MULTI-VILLES (règles communes, sans base de données)
   Un groupe = plusieurs commerces (une carte chacun, visites séparées) avec le même compte Propriétaire (même ownerEmail).
   fidProgrammes : groupe { id, nom } (posé par NFC WORK) · magasins [{ id, nom, actif }] (NFC WORK ou la Propriétaire)
   fidEmployes   : magasin (id d'un magasin de SON commerce)
   kiffyStats/{pid} : compteurs du mois par magasin et par employé (seulement pour les commerces en groupe ou avec magasins)
   kiffyMessages : messages des employés → la Propriétaire (écrits et lus par les Functions)
   ========================================================= */
const MAG_ID = /^[a-z0-9-]{2,30}$/;
const enGroupe = p => !!(p && p.groupe && typeof p.groupe === "object" && p.groupe.id);
const magasinsDe = p => (Array.isArray(p && p.magasins) ? p.magasins : []).filter(m => m && MAG_ID.test(String(m.id || "")));
// statistiques par magasin / employé : seulement là où il y a un groupe ou des magasins (les autres commerces ne changent pas)
const avecStats = p => enGroupe(p);   // Jeff de Bruges (groupe) seulement : les autres commerces suivent l'ancien chemin
const magasinActif = (p, id) => !!id && magasinsDe(p).some(m => m.id === id && m.actif !== false);
const nomMagasin = (p, id) => { const m = magasinsDe(p).find(x => x.id === id); return m ? String(m.nom || "") : ""; };

// liste de magasins envoyée par l'app : 1 à 20, ids stables, noms courts, pas de doublon ; jamais d'id existant supprimé (désactiver à la place)
function verifierMagasins(liste, avant) {
  if (!Array.isArray(liste) || liste.length > 20) return { err: "Entre 1 et 20 magasins." };
  const out = [], ids = new Set(), noms = new Set();
  for (const m of liste) {
    const id = String((m && m.id) || "").trim(), nom = String((m && m.nom) || "").trim().slice(0, 40);
    if (!MAG_ID.test(id)) return { err: "Magasin invalide." };
    if (!nom) return { err: "Chaque magasin a un nom." };
    const k = nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (ids.has(id) || noms.has(k)) return { err: "Deux magasins ont le même nom." };
    ids.add(id); noms.add(k); out.push({ id, nom, actif: m.actif !== false });
  }
  const perdus = magasinsDe({ magasins: avant }).filter(m => !ids.has(m.id));
  if (perdus.length) return { err: "Un magasin ne se supprime pas : désactivez-le (ses statistiques restent)." };
  return { magasins: out };
}

// design de la carte modifiable par la Propriétaire d'un groupe : logo, couleur, photo
const IMG = (v, type, max) => typeof v === "string" && v.length <= max && new RegExp("^data:image/(" + type + ");base64,[A-Za-z0-9+/=]+$").test(v);
function verifierDesign(c, METIERS) {
  const maj = {};
  if ("couleur" in c) { if (!/^#[0-9a-fA-F]{6}$/.test(String(c.couleur))) return { err: "Couleur invalide." }; maj.couleur = String(c.couleur).toLowerCase(); }
  if ("logoData" in c) {
    if (c.logoData === "") { maj.logoData = ""; maj.logoPng = ""; }
    else { if (!IMG(c.logoData, "webp|jpeg|png", 300000) || !IMG(c.logoPng, "png", 200000)) return { err: "Logo invalide ou trop lourd." }; maj.logoData = c.logoData; maj.logoPng = c.logoPng; maj.logo = ""; }
  }
  if ("fondMetier" in c) { if (!METIERS.test(String(c.fondMetier || ""))) return { err: "Photo inconnue." }; maj.fondMetier = String(c.fondMetier || ""); }
  let fond;
  if ("fondPerso" in c) {
    if (c.fondPerso === null) fond = null;
    else { const f = c.fondPerso || {}; if (!IMG(f.png, "png", 700000) || !IMG(f.jpg, "jpeg", 300000) || f.png.length + f.jpg.length > 1000000) return { err: "Photo invalide ou trop lourde." }; fond = { png: f.png, jpg: f.jpg }; maj.fondMetier = ""; }
  }
  if (!Object.keys(maj).length && fond === undefined) return { err: "Rien à enregistrer." };
  return { maj, fond };
}

// incréments des statistiques (kiffyStats/{pid}) pour une opération : visites (v/ve) ou cadeaux (c/ce), par mois, magasin et employé
function statsDelta(FieldValue, genre, mois, mag, eid, n) {
  const k = genre === "cadeau" ? "c" : "v", inc = FieldValue.increment(n);
  return { [k]: { [mois]: { [mag || "_"]: inc } }, [k + "e"]: { [mois]: { [eid || "_"]: inc } } };
}

// message d'un employé : texte nettoyé (1 à 500 caractères)
const texteMessage = t => String(t || "").replace(/\s+\n/g, "\n").trim().slice(0, 500);

module.exports = { MAG_ID, enGroupe, magasinsDe, avecStats, magasinActif, nomMagasin, verifierMagasins, verifierDesign, statsDelta, texteMessage };
