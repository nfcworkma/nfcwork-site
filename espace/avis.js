/* =========================================================
   NFC WORK — AVIS GOOGLE (admin seulement)
   Remplace le « Place ID finder » de Google : on cherche le commerce (nom + ville),
   on obtient son Place ID, le lien qui ouvre directement la fenêtre d'avis, le QR et l'écriture NFC.
   Cloud Functions (europe-west1) : avisChercher (Places API (New), clé dans le secret PLACES_API_KEY)
                                     avisFiches   (commerces enregistrés, collection avisGoogle)
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const app = $("#app");
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function toast(m, long) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), long ? 6000 : 2600); }

  if (!window.FIREBASE_CONFIG) { app.innerHTML = '<div class="empty"><h3>Configuration manquante</h3></div>'; return; }
  firebase.initializeApp(window.FIREBASE_CONFIG);
  const auth = firebase.auth(), fns = firebase.app().functions("europe-west1");
  const ADMIN = String(window.ADMIN_EMAIL || "").trim().toLowerCase();
  const appel = (nom, data) => fns.httpsCallable(nom)(data).then(r => r.data);

  const lienAvis = id => "https://search.google.com/local/writereview?placeid=" + encodeURIComponent(id);
  const lienMaps = f => f.maps || "https://www.google.com/maps/place/?q=place_id:" + encodeURIComponent(f.placeId);
  const slug = t => String(t || "commerce").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "commerce";
  const etoiles = f => f.note ? `<span class="etoiles"><b>★ ${String(f.note).replace(".", ",")}</b><br>${f.nbAvis || 0} avis</span>` : `<span class="etoiles">pas encore<br>d’avis</span>`;

  let fiches = [], resultats = null, filtre = "", zone = "kenitra", q = "", restant = null;

  /* ---------- connexion (même compte admin que l'Espace) ---------- */
  auth.onAuthStateChanged(async u => {
    if (!u) { renderLogin(); return; }
    if ((u.email || "").toLowerCase() !== ADMIN) {
      app.innerHTML = `<div class="empty"><h3>Accès réservé</h3><p>Cette page est réservée à l’administrateur NFC WORK.</p><a class="btn" href="./">Retour à l’Espace</a></div>`;
      return;
    }
    render(); chargerFiches();
  });
  function renderLogin() {
    app.innerHTML = `<div class="auth paper"><h2>Connexion</h2><p class="muted">Connectez-vous avec le compte administrateur.</p>
      <form id="lf" class="stack"><label class="f">E-mail<input id="le" type="email" autocomplete="email" required></label>
      <label class="f">Mot de passe<input id="lp" type="password" autocomplete="current-password" required></label><p class="err" id="lerr"></p>
      <button class="btn primary">Se connecter</button></form></div>`;
    $("#lf").onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true;
      try { await auth.signInWithEmailAndPassword($("#le").value.trim(), $("#lp").value); }
      catch (x) { $("#lerr").textContent = "E-mail ou mot de passe incorrect."; b.disabled = false; }
    };
  }

  /* ---------- données ---------- */
  async function chargerFiches() {
    try { fiches = (await appel("avisFiches", { action: "liste" })).fiches || []; }
    catch (e) { console.error(e); toast("Impossible de lire les commerces enregistrés.", true); }
    renderFiches(); if (resultats) renderResultats();
  }
  const enregistree = id => fiches.find(f => f.placeId === id);
  function message(e, quoi) {
    const c = String((e && e.code) || "").replace("functions/", "");
    if (c === "permission-denied") return "Réservé au compte admin NFC WORK (e-mail vérifié).";
    if (c === "failed-precondition" || c === "invalid-argument" || c === "resource-exhausted") return e.message;
    if (quoi === "recherche" && (c === "internal" || c === "not-found" || c === "unavailable"))
      return "La recherche Google n’est pas encore active : il manque la clé Places (secret PLACES_API_KEY). En attendant, collez un Place ID ou un lien.";
    return "Erreur : " + ((e && e.message) || "réessayez.");
  }

  /* ---------- affichage ---------- */
  function render() {
    app.innerHTML = `<section class="paper stack">
        <div><h2>🔎 Trouver le commerce</h2><p class="muted" style="margin:4px 0 0;font-size:14px">Tapez le nom + la ville, ex. « Jeff de Bruges Kénitra ».</p></div>
        <form id="fq" class="chercher">
          <input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Nom du commerce + ville" value="${esc(q)}" aria-label="Commerce à chercher" required>
          <select id="zone" aria-label="Zone préférée"><option value="kenitra"${zone === "kenitra" ? " selected" : ""}>📍 Kénitra d’abord</option><option value="maroc"${zone === "maroc" ? " selected" : ""}>🇲🇦 Tout le Maroc</option></select>
          <button class="btn primary">Chercher</button>
        </form>
        <small class="muted">Déjà un Place ID (ChIJ…) ou un lien « writereview » ? Collez-le ici : la fiche s’ouvre directement.</small>
      </section>
      <div id="res"></div>
      <section class="sec">
        <div class="row between" style="margin-bottom:10px"><h2 id="nbF">💾 Commerces enregistrés</h2></div>
        <input class="filtre" id="filtre" type="search" placeholder="Filtrer par nom, adresse ou note…" value="${esc(filtre)}" aria-label="Filtrer les commerces enregistrés">
        <div id="fiches" class="rlist"><p class="muted">Chargement…</p></div>
      </section>`;
    $("#fq").onsubmit = e => { e.preventDefault(); chercher(); };
    $("#zone").onchange = e => { zone = e.target.value; if (q) chercher(); };
    $("#filtre").oninput = e => { filtre = e.target.value; renderFiches(); };
    $("#q").focus();
  }
  const ligne = (f, attr, marque) => `<button class="res" ${attr}><span class="tx"><b>${esc(f.nom || "Sans nom")}</b><span class="ad">${esc(f.adresse || f.placeId)}</span>
      ${marque && enregistree(f.placeId) ? '<span class="ok">✓ enregistré</span>' : ""}${f.remarque ? `<span class="ad">📝 ${esc(f.remarque)}</span>` : ""}</span>${etoiles(f)}</button>`;
  function renderResultats() {
    const r = $("#res"); if (!r) return;
    if (resultats === "...") { r.innerHTML = `<p class="muted" style="margin-top:14px">Recherche…</p>`; return; }
    if (!resultats) { r.innerHTML = ""; return; }
    const reste = restant == null ? "" : `<p class="muted" style="margin:10px 0 0;font-size:13px">Recherches restantes aujourd’hui : <b>${restant}</b> / 100</p>`;
    r.innerHTML = reste + (resultats.length
      ? `<div class="rlist">${resultats.map((f, i) => ligne(f, `data-r="${i}"`, true)).join("")}</div>`
      : `<div class="empty paper" style="margin-top:14px"><h3>Aucun commerce trouvé</h3><p>Essayez avec la ville, une autre orthographe, ou « Tout le Maroc ».</p></div>`);
  }
  function renderFiches() {
    const el = $("#fiches"); if (!el) return;
    const t = filtre.trim().toLowerCase(), l = fiches.filter(f => !t || `${f.nom} ${f.adresse} ${f.remarque}`.toLowerCase().includes(t));
    $("#nbF").textContent = `💾 Commerces enregistrés (${fiches.length})`;
    el.innerHTML = l.length ? l.map(f => ligne(f, `data-f="${esc(f.placeId)}"`)).join("")
      : `<p class="muted">${fiches.length ? "Aucun résultat pour ce filtre." : "Rien pour l’instant : cherchez un commerce puis « Enregistrer »."}</p>`;
  }

  /* ---------- recherche ---------- */
  const idColle = t => { const m = t.match(/placeid=([A-Za-z0-9_-]{10,})/i) || t.match(/place_id[:=]([A-Za-z0-9_-]{10,})/i) || t.match(/^(ChIJ[A-Za-z0-9_-]{10,})$/); return m ? m[1] : ""; };
  async function chercher() {
    q = $("#q").value.trim(); if (!q) return;
    const id = idColle(q);
    if (id) { resultats = null; renderResultats(); ouvrir(enregistree(id) || { placeId: id, nom: "", adresse: "" }); return; }
    const b = $("#fq button"); b.disabled = true; resultats = "..."; renderResultats();
    try { const rep = await appel("avisChercher", { q, zone }); restant = rep.restant; resultats = (rep.places || []).map(p => ({ placeId: p.id, nom: p.nom, adresse: p.adresse, note: p.note, nbAvis: p.nbAvis, maps: p.maps })); }
    catch (e) { console.error(e); resultats = null; toast(message(e, "recherche"), true); }
    b.disabled = false; renderResultats();
    if (resultats && resultats.length === 1) ouvrir(resultats[0]);
  }

  /* ---------- fiche du commerce ---------- */
  function ouvrir(f0) {
    const deja = enregistree(f0.placeId), f = Object.assign({}, deja || {}, f0, { remarque: (deja && deja.remarque) || f0.remarque || "" });
    const avis = lienAvis(f.placeId), maps = lienMaps(f);
    const copie = (v, lbl) => `<button class="btn sm" data-copier="${esc(v)}" data-lbl="${esc(lbl)}">📋 Copier</button>`;
    const d = document.createElement("div");
    d.className = "modal";
    d.innerHTML = `<div class="box fiche" role="dialog" aria-modal="true" aria-label="Fiche du commerce">
      <div class="row between" style="align-items:flex-start;flex-wrap:nowrap"><div style="min-width:0"><h2 style="font-size:21px">${esc(f.nom || "Commerce")}</h2>
        <div class="muted" style="font-size:13.5px">${esc(f.adresse || "Place ID collé à la main")}</div></div>
        <button class="btn sm ghost" data-fermer>Fermer</button></div>
      ${f.note ? `<div style="margin:6px 0 4px;font-size:14px"><b style="color:#f5b301">★ ${String(f.note).replace(".", ",")}</b> <span class="muted">· ${f.nbAvis || 0} avis Google</span></div>` : ""}
      <div class="lig"><span class="eyebrow">Place ID</span><code>${esc(f.placeId)}</code><div class="row">${copie(f.placeId, "Place ID")}</div></div>
      <div class="lig"><span class="eyebrow">Lien « Écrire un avis » (à mettre sur la puce)</span><code>${esc(avis)}</code>
        <div class="row">${copie(avis, "Lien d’avis")}<a class="btn sm" href="${esc(avis)}" target="_blank" rel="noopener">⭐ Tester ↗</a></div></div>
      <div class="lig"><span class="eyebrow">Google Maps</span><code>${esc(maps)}</code><div class="row">${copie(maps, "Lien Maps")}<a class="btn sm" href="${esc(maps)}" target="_blank" rel="noopener">Ouvrir ↗</a></div></div>
      <div class="lig"><span class="eyebrow">QR code (lien d’avis)</span><div class="qrbox">${window.QRGEN.svg(avis, { ecl: "M", marge: 4 })}</div>
        <div class="row" style="justify-content:center"><button class="btn sm primary" data-png>⬇️ PNG haute qualité</button><button class="btn sm" data-svg>⬇️ SVG (impression)</button></div></div>
      <div class="lig"><div class="row"><button class="btn sm" data-nfc>📲 Écrire sur la puce NFC</button>
        <a class="btn sm" href="pages.html#new=avis&placeid=${encodeURIComponent(f.placeId)}&nom=${encodeURIComponent(f.nom || "")}">🪪 Créer la page Avis NFC WORK</a></div></div>
      <div class="lig"><label class="f">Remarque (facultatif)<input data-rem maxlength="200" value="${esc(f.remarque)}" placeholder="Ex. client Ahmed · plaque livrée le 15/12"></label>
        <div class="row"><button class="btn primary" data-save>💾 ${deja ? "Mettre à jour" : "Enregistrer"}</button>${deja ? '<button class="btn danger" data-del>Supprimer</button>' : ""}</div></div>
    </div>`;
    document.body.appendChild(d);
    const nomFichier = "avis-google-" + slug(f.nom || f.placeId.slice(0, 12));
    d.addEventListener("click", async e => {
      const t = e.target.closest("button,[data-fermer]") || e.target;
      if (e.target === d || t.hasAttribute("data-fermer")) { d.remove(); return; }
      if (t.dataset.copier) { await copier(t.dataset.copier); toast("✅ " + t.dataset.lbl + " copié"); return; }
      if (t.hasAttribute("data-png")) { pngQR(avis, nomFichier + ".png"); return; }
      if (t.hasAttribute("data-svg")) { telecharger(new Blob([window.QRGEN.svg(avis, { ecl: "M", marge: 4 })], { type: "image/svg+xml" }), nomFichier + ".svg"); return; }
      if (t.hasAttribute("data-nfc")) { window.NFCW_ECRIRE(avis, f.nom || "Avis Google"); return; }
      if (t.hasAttribute("data-save")) {
        t.disabled = true; f.remarque = $("[data-rem]", d).value.trim();
        try { await appel("avisFiches", { action: "enregistrer", fiche: f }); toast("✅ Enregistré"); d.remove(); await chargerFiches(); }
        catch (x) { console.error(x); toast(message(x), true); t.disabled = false; }
        return;
      }
      if (t.hasAttribute("data-del")) {
        if (!confirm("Retirer « " + (f.nom || f.placeId) + " » des commerces enregistrés ?")) return;
        t.disabled = true;
        try { await appel("avisFiches", { action: "supprimer", id: f.placeId }); toast("Supprimé"); d.remove(); await chargerFiches(); }
        catch (x) { console.error(x); toast(message(x), true); t.disabled = false; }
      }
    });
  }
  app.addEventListener("click", e => {
    const r = e.target.closest("[data-r]"), s = e.target.closest("[data-f]");
    if (r && Array.isArray(resultats)) ouvrir(resultats[+r.dataset.r]);
    else if (s) { const f = enregistree(s.dataset.f); if (f) ouvrir(f); }
  });

  /* ---------- copier / télécharger ---------- */
  async function copier(t) { try { await navigator.clipboard.writeText(t); } catch (e) { prompt("Copiez :", t); } }
  function telecharger(blob, nom) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // PNG net pour l'impression : ≈ 2000 px, modules entiers (aucun flou), marge blanche de 4 modules
  function pngQR(texte, nom) {
    const m = window.QRGEN.matrix(texte, "M"), n = m.length, marge = 4, k = Math.max(10, Math.floor(2000 / (n + 2 * marge))), cote = (n + 2 * marge) * k;
    const c = document.createElement("canvas"); c.width = c.height = cote;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cote, cote); x.fillStyle = "#000";
    for (let r = 0; r < n; r++) for (let j = 0; j < n; j++) if (m[r][j]) x.fillRect((j + marge) * k, (r + marge) * k, k, k);
    c.toBlob(b => { telecharger(b, nom); toast(`⬇️ QR ${cote} × ${cote} px téléchargé`); }, "image/png");
  }
})();
