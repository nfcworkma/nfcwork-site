/* =========================================================
   NFC WORK — DEMANDES KIFFY (admin seulement)
   Les demandes « Demander une démo / Recevoir ma carte » de nfcwork.ma/carte-fidelite (collection kiffyDemandes,
   une par numéro WhatsApp). Statut : nouveau → contacté → client.
   En aperçu local (hors nfcwork.ma) : émulateurs Firebase (projet demo-kiffy), jamais la vraie base.
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const app = $("#app");
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600); }

  if (!window.FIREBASE_CONFIG) { app.innerHTML = '<div class="empty"><h3>Configuration manquante</h3></div>'; return; }
  const PROD = /(^|\.)nfcwork\.ma$/.test(location.hostname);
  firebase.initializeApp(PROD ? window.FIREBASE_CONFIG : Object.assign({}, window.FIREBASE_CONFIG, { projectId: "demo-kiffy" }));
  const auth = firebase.auth(), db = firebase.firestore();
  if (!PROD) { auth.useEmulator(`http://${location.hostname}:9099`, { disableWarnings: true }); db.useEmulator(location.hostname, 8080); }
  const ADMIN = String(window.ADMIN_EMAIL || "").trim().toLowerCase();
  const STATUTS = { nouveau: "Nouveau", contacte: "Contacté", client: "Client" };
  let demandes = [], filtre = "nouveau", stop = null;

  auth.onAuthStateChanged(u => {
    if (stop) { stop(); stop = null; }
    if (!u) return connexion();
    if ((u.email || "").toLowerCase() !== ADMIN) { app.innerHTML = `<div class="empty"><h3>Accès réservé</h3><p>Cette page est réservée à l’administrateur NFC WORK.</p><a class="btn" href="./">Retour à l’Espace</a></div>`; return; }
    stop = db.collection("kiffyDemandes").orderBy("cree", "desc").limit(500).onSnapshot(s => { demandes = s.docs.map(d => ({ id: d.id, ...d.data() })); afficher(); },
      e => { console.error(e); app.innerHTML = `<div class="empty"><h3>Lecture impossible</h3><p>${esc(e.code === "permission-denied" ? "Connectez-vous avec le compte admin." : e.message)}</p></div>`; });
  });
  function connexion() {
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

  const date = t => t && t.toDate ? t.toDate().toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const waNum = t => { const d = String(t || "").replace(/\D/g, "").replace(/^(00)?212/, "").replace(/^0/, ""); return "212" + d.slice(-9); };
  const PERIODES = { mois: "mensuel", "6mois": "6 mois", an: "annuel" };
  function afficher() {
    const nb = k => demandes.filter(d => (d.statut || "nouveau") === k).length;
    const L = demandes.filter(d => filtre === "tous" || (d.statut || "nouveau") === filtre);
    app.innerHTML = `${PROD ? "" : '<p class="essai">Aperçu : base de test (émulateur), pas les vraies demandes.</p>'}
      <div class="filtres">${[["nouveau", "Nouveau"], ["contacte", "Contacté"], ["client", "Client"], ["tous", "Toutes"]].map(([k, n]) => `<button class="chip" data-f="${k}" aria-pressed="${filtre === k}">${n} (${k === "tous" ? demandes.length : nb(k)})</button>`).join("")}</div>
      ${L.length ? `<div class="dlist">${L.map(d => {
        const st = d.statut || "nouveau", msgWa = `Bonjour ${String(d.nom || "").split(/\s+/)[0]}, c’est l’équipe Kiffy (NFC WORK). Merci pour votre demande pour ${d.commerce || "votre commerce"} : quand êtes-vous disponible pour la démo ?`;
        return `<article class="dem"><div class="h"><div><b>${esc(d.commerce)}</b><div class="m">${esc(d.metier)} · ${esc(d.ville)} · ${esc(date(d.cree))}</div></div><span class="pill ${st}">${STATUTS[st] || esc(st)}</span></div>
          <div class="m">${esc(d.nom)} · ${esc(d.tel)} · Pack <b>${d.pack === "essentiel" ? "Essentiel" : "Pro"}</b>${d.periode ? " · " + esc(PERIODES[d.periode] || d.periode) : ""}</div>
          ${d.message ? `<div class="msg">${esc(d.message)}</div>` : ""}
          <div class="row"><a class="btn sm" href="https://wa.me/${waNum(d.tel)}?text=${encodeURIComponent(msgWa)}" target="_blank" rel="noopener">💬 WhatsApp</a>
            <label class="row" style="gap:6px;font-size:13.5px">Statut <select data-id="${esc(d.id)}">${Object.entries(STATUTS).map(([k, n]) => `<option value="${k}"${k === st ? " selected" : ""}>${n}</option>`).join("")}</select></label></div></article>`;
      }).join("")}</div>` : `<div class="empty paper"><h3>${filtre === "nouveau" ? "Aucune nouvelle demande." : "Rien ici pour l’instant."}</h3></div>`}`;
  }
  app.addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filtre = b.dataset.f; afficher(); } });
  app.addEventListener("change", async e => {
    const s = e.target.closest("select[data-id]"); if (!s) return;
    try { await db.doc("kiffyDemandes/" + s.dataset.id).update({ statut: s.value, majStatut: firebase.firestore.FieldValue.serverTimestamp(), par: auth.currentUser.email }); toast("Statut : " + STATUTS[s.value]); }
    catch (x) { console.error(x); toast("Modification refusée."); afficher(); }
  });
})();
