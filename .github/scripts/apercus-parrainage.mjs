// Aperçus des liens de parrainage (WhatsApp, iMessage, Instagram…) : une petite page par commerce, nfcwork.ma/f/<commerce>/
// GitHub Pages est statique : ce script relit les commerces dans Firestore (lecture publique, sans clé) et écrit, pour chaque
// commerce dont le parrainage est activé, une page avec les balises Open Graph du commerce (nom + logo), qui redirige aussitôt
// vers /f/?p=<commerce> en gardant ?ref=… : le parrainage marche exactement comme avant.
// Lancé par .github/workflows/apercus-parrainage.yml quand un commerce change (Cloud Function → repository_dispatch) ou à la main.
// Usage : node apercus-parrainage.mjs <racine du site> [fichier liste] [fichier message]
//   fichier liste   : les seuls chemins modifiés (f/<commerce>/index.html), un par ligne → ce que le workflow committe
//   fichier message : le message de commit (« ajout de x, mise à jour de y, retrait de z »)
import fs from "node:fs";
import path from "node:path";

const RACINE = process.argv[2] || ".";
const DOCS = "https://firestore.googleapis.com/v1/projects/nfcwork-espace/databases/(default)/documents";
const SITE = "https://nfcwork.ma", WORKER = "https://nfcwork-wallet.nfcworkmacontact.workers.dev";
const MARQUE = "<!-- apercu-parrainage : page générée automatiquement, ne pas modifier -->";
const DESCRIPTION = "Ajoutez votre carte à Apple Wallet ou Google Wallet. Powered by Kiffy.";

const dec = v => !v ? null : "stringValue" in v ? v.stringValue : "booleanValue" in v ? v.booleanValue : "integerValue" in v ? Number(v.integerValue)
  : "timestampValue" in v ? v.timestampValue : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : null;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// même empreinte du logo que le Worker : quand le logo change, l'adresse de l'image change (WhatsApp recharge l'aperçu)
const vLogo = p => { const t = String(p.logoPng || p.logoData || p.logo || ""); let h = 5381; for (let i = 0; i < t.length; i += 7) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
// même règle que les Functions : « Autorisé » / « Bloqué » par NFC WORK, sinon pack Pro
const packDe = p => { const k = p.kiffy || {}, ok = v => ["essentiel", "pro", "standard"].includes(v); return ok(p.pack) ? p.pack : ok(k.pack) ? k.pack : k.formule && k.formule !== "pack" ? "standard" : ""; };
const parrainPermis = p => p.parrainAcces === "autorise" ? true : p.parrainAcces === "bloque" ? false : packDe(p) === "pro";
const slugOk = s => /^[a-z0-9-]{2,60}$/.test(s);

function page(p, slug) {
  const nom = String(p.nom || "Commerce").trim(), titre = `${nom} · Carte de fidélité`;
  const image = `${WORKER}/og/${encodeURIComponent(p.id)}?v=${vLogo(p)}`, cible = "/f/?p=" + encodeURIComponent(p.id);
  return `<!doctype html>
${MARQUE}
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titre)}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${esc(DESCRIPTION)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Kiffy">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${esc(titre)}">
<meta property="og:description" content="${esc(DESCRIPTION)}">
<meta property="og:url" content="${SITE}/f/${slug}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:secure_url" content="${esc(image)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="${esc("Logo " + nom)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(titre)}">
<meta name="twitter:description" content="${esc(DESCRIPTION)}">
<meta name="twitter:image" content="${esc(image)}">
<script>location.replace(${JSON.stringify(cible)} + (location.search ? "&" + location.search.slice(1) : "") + location.hash)</script>
</head>
<body><p><a href="${esc(cible)}">${esc(titre)}</a></p></body>
</html>
`;
}

const r = await fetch(`${DOCS}:runQuery`, { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "fidProgrammes" }], where: { fieldFilter: { field: { fieldPath: "parrainActif" }, op: "EQUAL", value: { booleanValue: true } } }, limit: 1000 } }) });
if (!r.ok) throw new Error("Firestore " + r.status);
const progs = (await r.json()).filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), ...Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, dec(v)])) }))
  .filter(p => p.actif !== false && !p.arch && parrainPermis(p));

const voulues = new Map();
for (const p of progs) {
  // l'adresse que donne le lien de parrainage : /f/<court> ou /f/<identifiant>
  const slug = String(p.court || p.id).toLowerCase();
  if (!slugOk(slug)) { console.log("ignoré (adresse invalide) :", p.id); continue; }
  voulues.set(slug, page(p, slug));
}
const ajouts = [], majs = [], retraits = [];
for (const [slug, html] of voulues) {
  const f = path.join(RACINE, "f", slug, "index.html"), existe = fs.existsSync(f);
  if (existe && fs.readFileSync(f, "utf8") === html) continue;
  if (existe && !fs.readFileSync(f, "utf8").includes(MARQUE)) { console.log("ignoré (page faite à la main) :", slug); continue; }
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); (existe ? majs : ajouts).push(slug);
}
// parrainage désactivé (ou commerce en pause) : on retire seulement les pages générées par ce script
for (const d of fs.readdirSync(path.join(RACINE, "f"), { withFileTypes: true })) {
  if (!d.isDirectory() || voulues.has(d.name)) continue;
  const f = path.join(RACINE, "f", d.name, "index.html");
  if (fs.existsSync(f) && fs.readFileSync(f, "utf8").includes(MARQUE) && fs.readdirSync(path.dirname(f)).length === 1) { fs.unlinkSync(f); fs.rmdirSync(path.dirname(f)); retraits.push(d.name); }
}
const chemins = [...ajouts, ...majs, ...retraits].map(s => `f/${s}/index.html`);
const message = "Aperçus parrainage : " + [ajouts.length && "ajout de " + ajouts.join(", "), majs.length && "mise à jour de " + majs.join(", "), retraits.length && "retrait de " + retraits.join(", ")].filter(Boolean).join(" ; ");
if (process.argv[3]) fs.writeFileSync(process.argv[3], chemins.join("\n"));
if (process.argv[4]) fs.writeFileSync(process.argv[4], chemins.length ? message : "");
console.log(`${progs.length} commerce(s) avec parrainage · ${chemins.length ? message : "rien n'a changé"}`);
