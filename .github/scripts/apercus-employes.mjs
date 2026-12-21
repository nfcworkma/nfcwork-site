// Aperçus WhatsApp / iMessage des cartes employés : nfcwork.ma/p/<société>/<prénom-nom>
// GitHub Pages est statique : ce script relit les fiches des sociétés dans Firestore (lecture publique, sans clé) et écrit,
// pour chaque employé actif, une petite page avec les balises Open Graph (photo + « Prénom Nom · Société ») et sa vignette,
// qui renvoie aussitôt vers /p/?s=<société>&e=<prénom-nom> : la carte, elle, se lit toujours en direct dans Firestore.
// Ne touche jamais à p/<société>/index.html (le profil principal reste servi par 404.html, comme avant).
// Lancé par .github/workflows/apercus-employes.yml (Cloud Function pagesEquipeApercus → repository_dispatch) ou à la main.
// Usage : node apercus-employes.mjs <racine du site> [fichier liste] [fichier message]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DOCS = "https://firestore.googleapis.com/v1/projects/nfcwork-espace/databases/(default)/documents/settings/";
const SITE = "https://nfcwork.ma";
export const MARQUE = "<!-- apercu-employe : page générée automatiquement, ne pas modifier -->";
const ID = /^[a-z0-9-]{1,60}$/;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nomEmp = e => [e.prenom, e.nom].map(x => String(x || "").trim()).filter(Boolean).join(" ");
const court = s => String(s || "").trim().replace(/^magasin\s+/i, "").toLowerCase().replace(/(^|[\s'’-])(\S)/g, (m, a, b) => a + b.toUpperCase());
const empreinte = t => { let h = 5381; for (let i = 0; i < t.length; i += 3) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return (h.toString(36) + t.length.toString(36)).slice(0, 14); };
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function page(slug, S, e, image) {
  const societe = String(e.etablissement || S.equipeNom || S.entreprise || S.nom || "").trim(), nom = nomEmp(e) || "Carte";
  const titre = societe ? `${nom} · ${societe}` : nom, desc = [String(e.poste || "").trim(), String(e.ville || "").trim() || court(e.lieu)].filter(Boolean).join(" · ") || "Carte de visite NFC WORK";
  const cible = `/p/?s=${slug}&e=${e.id}`, url = `${SITE}/p/${slug}/${e.id}`;
  const img = image ? `${SITE}/p/${slug}/${e.id}/${image.fichier}` : "";
  return `<!doctype html>
${MARQUE}
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titre)}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="NFC WORK">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${esc(titre)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
${img ? `<meta property="og:image" content="${img}">
<meta property="og:image:secure_url" content="${img}">
<meta property="og:image:type" content="${image.type}">
${image.cote ? `<meta property="og:image:width" content="${image.cote}">
<meta property="og:image:height" content="${image.cote}">
` : ""}<meta property="og:image:alt" content="${esc(nom)}">
` : ""}<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(titre)}">
<meta name="twitter:description" content="${esc(desc)}">
${img ? `<meta name="twitter:image" content="${img}">
` : ""}<script>location.replace(${JSON.stringify(cible)} + (location.search ? "&" + location.search.slice(1) : "") + location.hash)</script>
</head>
<body><p><a href="${esc(cible)}">${esc(titre)}</a></p></body>
</html>
`;
}

// sans métadonnées : JPEG sans EXIF / XMP / IPTC / commentaires, PNG sans textes ni EXIF, WebP sans EXIF ni XMP
export function sansMeta(type, b) {
  try {
    if (type === "image/jpeg" && b[0] === 0xff && b[1] === 0xd8) {
      const parts = [b.subarray(0, 2)]; let i = 2;
      while (i + 4 <= b.length && b[i] === 0xff) {
        const m = b[i + 1]; if (m === 0xda) break;
        const n = b.readUInt16BE(i + 2);
        if (!(m === 0xe1 || (m >= 0xe3 && m <= 0xed) || m === 0xef || m === 0xfe)) parts.push(b.subarray(i, i + 2 + n));   // garde JFIF, ICC (APP2), Adobe (APP14), tables
        i += 2 + n;
      }
      return Buffer.concat([...parts, b.subarray(i)]);
    }
    if (type === "image/png" && b.readUInt32BE(0) === 0x89504e47) {
      const parts = [b.subarray(0, 8)];
      for (let i = 8; i + 12 <= b.length;) { const n = b.readUInt32BE(i), t = b.toString("latin1", i + 4, i + 8); if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(t)) parts.push(b.subarray(i, i + 12 + n)); i += 12 + n; }
      return Buffer.concat(parts);
    }
    if (type === "image/webp" && b.toString("latin1", 8, 12) === "WEBP") {
      const parts = [];
      for (let i = 12; i + 8 <= b.length;) { const t = b.toString("latin1", i, i + 4), n = b.readUInt32LE(i + 4), c = Buffer.from(b.subarray(i, i + 8 + n + (n & 1))); if (t === "VP8X") c[8] &= ~0x0c; if (t !== "EXIF" && t !== "XMP ") parts.push(c); i += 8 + n + (n & 1); }
      const out = Buffer.concat([b.subarray(0, 12), ...parts]); out.writeUInt32LE(out.length - 8, 4); return out;
    }
  } catch (e) {}
  return b;
}

// image d'une donnée « data:image/…;base64,… » → { fichier, type, octets, cote }
function vignette(data, cote) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ""));
  if (!m) return null;
  return { fichier: `og-${empreinte(m[2])}.${EXT[m[1]]}`, type: m[1], octets: sansMeta(m[1], Buffer.from(m[2], "base64")), cote };
}

// societes : [{ slug, S (fiche), images: { id: data } }] → écrit / retire les fichiers ; renvoie les chemins changés
export function generer(racine, societes) {
  const voulus = new Map();   // chemin relatif → Buffer|string
  for (const { slug, S, images } of societes) {
    if (!ID.test(slug) || S.type !== "profil" || S.actif === false) continue;
    for (const e of Array.isArray(S.employes) ? S.employes : []) {
      if (!e || !ID.test(String(e.id || "")) || e.actif === false || e.id === "index") continue;
      const image = e.og && images[e.og] ? vignette(images[e.og], 400) : S.photo && images[S.photo] ? vignette(images[S.photo], 0) : null;
      voulus.set(`p/${slug}/${e.id}/index.html`, page(slug, S, e, image));
      if (image) voulus.set(`p/${slug}/${e.id}/${image.fichier}`, image.octets);
    }
  }
  const changes = [], ajouts = new Set(), majs = new Set(), retraits = new Set();
  for (const [rel, contenu] of voulus) {
    const f = path.join(racine, rel), existe = fs.existsSync(f);
    if (existe && Buffer.compare(fs.readFileSync(f), Buffer.from(contenu)) === 0) continue;
    if (existe && rel.endsWith("/index.html") && !fs.readFileSync(f, "utf8").includes(MARQUE)) { console.log("ignoré (page faite à la main) :", rel); continue; }
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, contenu); changes.push(rel);
    if (rel.endsWith("/index.html")) (existe ? majs : ajouts).add(rel.split("/").slice(1, 3).join("/"));
  }
  // retirer seulement ce que ce script a créé : dossiers p/<société>/<employé>/ avec la marque
  const P = path.join(racine, "p");
  for (const s of fs.existsSync(P) ? fs.readdirSync(P, { withFileTypes: true }) : []) {
    if (!s.isDirectory() || !ID.test(s.name)) continue;
    for (const d of fs.readdirSync(path.join(P, s.name), { withFileTypes: true })) {
      if (!d.isDirectory() || !ID.test(d.name)) continue;
      const dir = path.join(P, s.name, d.name), ix = path.join(dir, "index.html");
      if (!fs.existsSync(ix) || !fs.readFileSync(ix, "utf8").includes(MARQUE)) continue;
      for (const f of fs.readdirSync(dir)) {
        const rel = `p/${s.name}/${d.name}/${f}`;
        if (voulus.has(rel) || !/^(index\.html|og-[a-z0-9]{3,16}\.(jpg|png|webp))$/.test(f)) continue;
        fs.unlinkSync(path.join(dir, f)); changes.push(rel);
        if (f === "index.html") retraits.add(`${s.name}/${d.name}`);
      }
      if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
    }
    if (!fs.readdirSync(path.join(P, s.name)).length) fs.rmdirSync(path.join(P, s.name));
  }
  const message = "Aperçus employés : " + [ajouts.size && "ajout de " + [...ajouts].join(", "), majs.size && "mise à jour de " + [...majs].join(", "), retraits.size && "retrait de " + [...retraits].join(", ")].filter(Boolean).join(" ; ") || "vignettes";
  return { changes, message };
}

const dec = v => !v ? null : "stringValue" in v ? v.stringValue : null;
async function lire(id) {
  const r = await fetch(DOCS + id);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Firestore " + r.status + " " + id);
  return (await r.json()).fields || {};
}

async function principal() {
  const racine = process.argv[2] || ".";
  const liste = JSON.parse(dec((await lire("pages")).json) || "[]");
  const societes = [];
  for (const x of liste) {
    if (!x || x.type !== "profil" || x.corb || !ID.test(String(x.slug || ""))) continue;
    const f = await lire("page-" + x.slug); if (!f) continue;
    let S; try { S = JSON.parse(dec(f.json) || "{}"); } catch (e) { continue; }
    if (!(Array.isArray(S.employes) && S.employes.length)) continue;
    const ids = new Set([S.photo, ...S.employes.map(e => e && e.og)].filter(Boolean)), images = {};
    for (const id of ids) { const m = await lire("mimg-" + id); const d = m && dec(m.data); if (d) images[id] = d; }
    societes.push({ slug: x.slug, S, images });
  }
  const { changes, message } = generer(racine, societes);
  if (process.argv[3]) fs.writeFileSync(process.argv[3], changes.join("\n"));
  if (process.argv[4]) fs.writeFileSync(process.argv[4], changes.length ? message : "");
  console.log(`${societes.length} société(s) avec des employés · ${changes.length ? message + " (" + changes.length + " fichier(s))" : "rien n'a changé"}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
