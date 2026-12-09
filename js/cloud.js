/* FoodLoop v12 — BACKEND U OBLAKU (Firebase Authentication + Cloud Firestore + Cloud Messaging)
   Bez podešenog firebase-config.js aplikacija radi lokalno (localStorage), kao ranije.

   Firestore kolekcije (pravila pristupa: firestore.rules):
     users/{uid}            stanje korisnika (ostava, događaji, poeni...), uređaj zadnje izmjene, push tokeni
     households/{kod}       zajednička ostava: članovi (uid), namirnice, ko je zadnji mijenjao
     offers/{id}            javne ponude viška hrane (status: dostupno / preuzeto)

   Sinhronizacija: svaka izmjena (save) se nakon 0,7 s upisuje u Firestore; drugi uređaji dobijaju
   izmjenu uživo (onSnapshot). Konflikti: pobjeđuje posljednji upis (last-write-wins). */
const CLOUD = {on: false, user: null, db: null, auth: null, err: "", unsub: [], hhUnsub: null, timer: null,
  offers: [], hhMembers: 0, hhMergePending: false, status: "", lastSync: null,
  device: (() => { try { let d = localStorage.getItem("foodloop_device"); if (!d) { d = "d" + Math.random().toString(36).slice(2, 10); localStorage.setItem("foodloop_device", d) } return d } catch (e) { return "d" + Math.random().toString(36).slice(2, 10) } })()};

function cloudCfg() { return self.FOODLOOP_FIREBASE || {} }
function cloudConfigured() { const c = cloudCfg(); return !!(c.apiKey && c.projectId && c.appId && window.firebase) }
const FV = () => firebase.firestore.FieldValue;

async function cloudInit() {
  if (!cloudConfigured()) { renderAccount(); return }
  try {
    if (!firebase.apps.length) firebase.initializeApp(cloudCfg());
    CLOUD.auth = firebase.auth(); CLOUD.db = firebase.firestore(); CLOUD.on = true;
    CLOUD.auth.onAuthStateChanged(u => cloudOnUser(u).catch(e => { CLOUD.err = e.message; renderAccount() }));
  } catch (e) { CLOUD.err = e.message }
  renderAccount();
}

function cloudStop() { CLOUD.unsub.forEach(f => { try { f() } catch (e) {} }); CLOUD.unsub = []; hhStop() }

// Lokalni podaci koji se NE šalju u oblak: keš proizvoda (javni podaci) i oznake već prikazanih notifikacija
function cloudState() {
  const st = JSON.parse(JSON.stringify(S));
  delete st.catalog; delete st.notified;
  st.offers = (st.offers || []).filter(o => !o.demo);
  return st;
}
function unionById(a, b) { const m = new Map(); [...(a || []), ...(b || [])].forEach(x => { if (x && x.id != null && !m.has(String(x.id))) m.set(String(x.id), x) }); return [...m.values()] }

async function cloudOnUser(u) {
  cloudStop(); CLOUD.user = u || null; CLOUD.offers = [];
  if (!u) { CLOUD.status = ""; renderAccount(); render(); return }
  const ref = CLOUD.db.collection("users").doc(u.uid);
  CLOUD.status = L("Učitavam podatke sa naloga…", "Loading account data…"); renderAccount();
  // Drugi nalog na istom uređaju: podaci prethodnog naloga se NE miješaju sa novim
  if (S.owner && S.owner !== u.uid) cloudFreshLocal();
  const snap = await ref.get();
  const remote = snap.exists ? snap.data() : null;
  if (remote && remote.state) {
    if (S.owner === u.uid) cloudApply(remote.state);           // isti nalog na ovom uređaju: oblak je izvor istine
    else {                                                     // prvi put na ovom uređaju: spoji lokalno i oblak
      const r = remote.state, local = S;
      cloudApply({...r, inv: unionById(r.inv, local.inv), events: unionById(r.events, local.events),
        receipts: unionById(r.receipts, local.receipts), shop: unionById(r.shop, local.shop),
        points: Math.max(r.points || 0, local.points || 0)});
    }
  }
  S.owner = u.uid;
  if (!S.user || S.user === "Ja") S.user = (u.email || "Korisnik").split("@")[0];
  LS.set(KEY, S); render();
  // Izmjene sa drugih uređaja istog korisnika (uživo)
  CLOUD.unsub.push(ref.onSnapshot(s => {
    if (s.metadata.hasPendingWrites || !s.exists) return;
    const d = s.data(); CLOUD.lastSync = new Date();
    // preskoči: sopstveni upis, već viđen upis, ili lokalna izmjena koja tek čeka slanje (ona će ionako pobijediti)
    if (d.device === CLOUD.device || !d.state || d.saveId === CLOUD.seenUser || CLOUD.timer) { CLOUD.seenUser = d.saveId; renderAccount(); return }
    CLOUD.seenUser = d.saveId;
    cloudApply(d.state); renderAccount();
  }, e => { CLOUD.err = e.message; renderAccount() }));
  // Javne ponude viška (drugih korisnika) + moje ponude (da vidim kad ih neko preuzme)
  CLOUD.unsub.push(CLOUD.db.collection("offers").where("status", "==", "dostupno").limit(50).onSnapshot(s => {
    CLOUD.offers = s.docs.map(d => ({...d.data(), cloud: true})); if ($("share").classList.contains("active")) renderShare();
  }, e => { CLOUD.err = e.message }));
  CLOUD.unsub.push(CLOUD.db.collection("offers").where("uid", "==", u.uid).onSnapshot(s => {
    s.docs.forEach(d => { const o = d.data(), mine = S.offers.find(x => String(x.id) === String(o.id));
      if (o.status === "preuzeto" && mine && mine.status !== "preuzeto") { offerDone(mine.id); toast(L(`${o.name}: preuzeo/la ${o.takenByName || "korisnik"} ✓`, `${o.name}: picked up by ${o.takenByName || "a user"} ✓`)) } });
  }, e => {}));
  if (S.hh && S.hh.cloud) hhStart();
  CLOUD.status = ""; await cloudSaveNow(); renderAccount();
}

function cloudApply(st) {
  const keep = {catalog: S.catalog, notified: S.notified, demoMonth: S.demoMonth};
  const demoOffers = (S.offers || []).filter(o => o.demo);
  S = Object.assign({}, S, st, keep);
  S.offers = [...(st.offers || []), ...demoOffers.filter(o => !(st.offers || []).some(x => x.id === o.id))];
  S.stats = S.stats || {}; S.scored = S.scored || {}; S.shop = S.shop || []; S.receipts = S.receipts || [];
  LS.set(KEY, S); render(); rerenderActive();
}
function rerenderActive() { const a = document.querySelector(".view.active"); if (!a) return; ({recipes: renderRecipes, impact: renderImpact, game: renderGame, share: renderShare})[a.id]?.() }

function cloudSaveSoon() { if (!CLOUD.user) return; clearTimeout(CLOUD.timer); CLOUD.timer = setTimeout(() => cloudSaveNow().catch(e => { CLOUD.err = e.message; renderAccount() }), 700) }
async function cloudSaveNow() {
  if (!CLOUD.user) return; const u = CLOUD.user, ts = FV().serverTimestamp(), saveId = CLOUD.device + "-" + Date.now();
  clearTimeout(CLOUD.timer); CLOUD.timer = null;
  const batch = CLOUD.db.batch();
  // mergeFields: polje "state" se zamjenjuje CIJELO (merge:true bi ga spajao, pa bi obrisani ključevi ostajali u oblaku); push tokeni ostaju
  batch.set(CLOUD.db.collection("users").doc(u.uid), {state: cloudState(), device: CLOUD.device, saveId, email: u.email || "", name: S.user, lang: LANG, updatedAt: ts}, {mergeFields: ["state", "device", "saveId", "email", "name", "lang", "updatedAt"]});
  if (S.hh && S.hh.cloud && !CLOUD.hhMergePending) batch.set(CLOUD.db.collection("households").doc(S.hh.code), {inv: JSON.parse(JSON.stringify(S.inv)), updatedBy: CLOUD.device, saveId, updatedAt: ts}, {merge: true});
  await batch.commit(); CLOUD.lastSync = new Date(); CLOUD.err = ""; renderAccount();
}

/* ---------- Prijava / registracija ---------- */
async function cloudSignIn(create) {
  const email = $("acEmail").value.trim(), pass = $("acPass").value;
  if (!email || pass.length < 6) return cloudMsg(L("Unesi e-mail i lozinku (najmanje 6 znakova).", "Enter an e-mail and a password (at least 6 characters)."));
  try {
    cloudMsg(L("Sačekaj…", "Please wait…"));
    if (create) await CLOUD.auth.createUserWithEmailAndPassword(email, pass); else await CLOUD.auth.signInWithEmailAndPassword(email, pass);
    cloudMsg("");
  } catch (e) { cloudMsg(cloudErr(e)) }
}
async function cloudReset() { const email = $("acEmail").value.trim(); if (!email) return cloudMsg(L("Upiši e-mail.", "Enter your e-mail."));
  try { await CLOUD.auth.sendPasswordResetEmail(email); cloudMsg(L("Poslali smo link za novu lozinku na " + email, "A password reset link was sent to " + email)) } catch (e) { cloudMsg(cloudErr(e)) } }
async function cloudSignOut() {
  await cloudSaveNow().catch(() => {}); await CLOUD.auth.signOut();
  cloudFreshLocal(); // podaci naloga ostaju u oblaku, a ne na ovom uređaju (npr. zajednički računar)
}
function cloudFreshLocal() { const cat = S.catalog; hhStop(); S = seedState(); S.catalog = cat; S.events = []; S.offers = []; S.points = 0; S.demoMonth = todayStr().slice(0, 7); LS.set(KEY, S); render(); rerenderActive() }
function cloudErr(e) {
  const c = e.code || "";
  return ({"auth/invalid-email": L("E-mail nije ispravan.", "The e-mail is not valid."),
    "auth/email-already-in-use": L("Nalog sa ovim e-mailom već postoji — prijavi se.", "An account with this e-mail already exists — sign in."),
    "auth/weak-password": L("Lozinka je preslaba (najmanje 6 znakova).", "The password is too weak (at least 6 characters)."),
    "auth/invalid-credential": L("Pogrešan e-mail ili lozinka.", "Wrong e-mail or password."),
    "auth/wrong-password": L("Pogrešan e-mail ili lozinka.", "Wrong e-mail or password."),
    "auth/user-not-found": L("Pogrešan e-mail ili lozinka.", "Wrong e-mail or password."),
    "auth/too-many-requests": L("Previše pokušaja. Sačekaj malo.", "Too many attempts. Wait a little."),
    "auth/network-request-failed": L("Nema veze sa internetom.", "No internet connection."),
    "auth/unauthorized-domain": L("Ova adresa nije dozvoljena u Firebase-u (Authentication → Settings → Authorized domains).", "This address is not allowed in Firebase (Authentication → Settings → Authorized domains)."),
    "auth/operation-not-allowed": L("U Firebase-u nije uključena prijava e-mailom (Authentication → Sign-in method).", "E-mail sign-in is not enabled in Firebase (Authentication → Sign-in method).")
  })[c] || (e.message || String(e));
}
function cloudMsg(m) { const el = $("acMsg"); if (el) el.textContent = m }

function toggleAccount(force) { const p = $("acctPanel"); p.hidden = force === undefined ? !p.hidden : !force; if (!p.hidden) renderAccount() }
function renderAccount() {
  const btn = $("acctBtn"), p = $("acctPanel"); if (!btn || !p) return;
  btn.textContent = CLOUD.user ? "👤 " + (S.user || CLOUD.user.email) : L("Prijava", "Sign in");
  btn.classList.toggle("on", !!CLOUD.user);
  if (p.hidden) return;
  let h = `<div class="section-head" style="margin-top:0"><h3 style="margin:0">${L("Nalog i sinhronizacija", "Account and sync")}</h3><button class="btn small outline" onclick="toggleAccount(false)">✕</button></div>`;
  if (!cloudConfigured()) h += `<p class="muted">${L("Backend u oblaku (Firebase) nije podešen, pa FoodLoop radi <b>lokalno</b>: podaci ostaju u ovom pregledaču. Za prijavu, sinhronizaciju između uređaja, zajedničku ostavu, razmjenu između uređaja i push notifikacije popuni <code>firebase-config.js</code> (vidi UPUTSTVO_FIREBASE.md).", "The cloud backend (Firebase) is not configured, so FoodLoop runs <b>locally</b>: your data stays in this browser. To enable sign-in, sync between devices, a shared pantry, sharing between devices and push notifications, fill in <code>firebase-config.js</code> (see UPUTSTVO_FIREBASE.md).")}</p>`;
  else if (!CLOUD.user) h += `<p class="muted">${L("Prijavi se da bi se ostava, uticaj i poeni čuvali na nalogu i bili isti na svim tvojim uređajima.", "Sign in to keep your pantry, impact and points in your account and see them on all your devices.")}</p>
    <div class="field"><label>E-mail</label><input id="acEmail" type="email" autocomplete="email"></div>
    <div class="field"><label>${L("Lozinka", "Password")}</label><input id="acPass" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')cloudSignIn(false)"></div>
    <div class="row"><button class="btn" onclick="cloudSignIn(false)">${L("Prijavi se", "Sign in")}</button><button class="btn secondary" onclick="cloudSignIn(true)">${L("Registruj se", "Create account")}</button></div>
    <button class="btn small outline" style="margin-top:8px" onclick="cloudReset()">${L("Zaboravljena lozinka", "Forgot password")}</button>`;
  else h += `<p><b>${esc(CLOUD.user.email || "")}</b></p>
    <div class="field"><label>${L("Ime (vidljivo cimerima)", "Name (visible to roommates)")}</label><input value="${esc(S.user)}" onchange="setUser(this.value)"></div>
    <div class="muted">${CLOUD.status || (CLOUD.lastSync ? L("✓ Sinhronizovano ", "✓ Synced ") + CLOUD.lastSync.toLocaleTimeString() : "")}</div>
    <button class="btn outline" style="margin-top:10px" onclick="cloudSignOut()">${L("Odjavi se", "Sign out")}</button>`;
  h += `<div id="acMsg" class="muted" style="margin-top:8px">${esc(CLOUD.err || "")}</div>`;
  p.innerHTML = h;
}

/* ---------- Zajednička ostava (households/{kod}) ---------- */
function hhNewCode() { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "FL-"; const r = crypto.getRandomValues(new Uint8Array(10)); r.forEach(x => s += a[x % a.length]); return s }
async function hhCreate() {
  if (!CLOUD.user) return toggleAccount(true);
  if (!S.hh.code || S.hh.code.length < 13) S.hh.code = hhNewCode();
  await CLOUD.db.collection("households").doc(S.hh.code).set({name: S.hh.name || "Moje domaćinstvo", members: [CLOUD.user.uid], inv: JSON.parse(JSON.stringify(S.inv)), updatedBy: CLOUD.device, updatedAt: FV().serverTimestamp()});
  S.hh.cloud = true; save(); hhStart(); toast(L("Zajednička ostava je u oblaku ✓ Pozovi cimera QR kodom.", "Shared pantry is now in the cloud ✓ Invite a roommate with the QR code."));
}
async function hhJoin(code, name) {
  if (!CLOUD.user) return false;
  await CLOUD.db.collection("households").doc(code).update({members: FV().arrayUnion(CLOUD.user.uid)});
  S.hh = {code, name: name || "Zajedničko domaćinstvo", cloud: true}; CLOUD.hhMergePending = true; save(); hhStart(); return true;
}
async function hhLeave() {
  if (!S.hh.cloud) return; if (!confirm(L("Napustiti zajedničku ostavu? Namirnice ostaju kod tebe kao lična ostava.", "Leave the shared pantry? The items stay with you as a personal pantry."))) return;
  try { await CLOUD.db.collection("households").doc(S.hh.code).update({members: FV().arrayRemove(CLOUD.user.uid)}) } catch (e) {}
  hhStop(); S.hh = {code: hhNewCode(), name: "Moje domaćinstvo"}; save();
}
function hhStop() { if (CLOUD.hhUnsub) { try { CLOUD.hhUnsub() } catch (e) {} CLOUD.hhUnsub = null } CLOUD.hhMembers = 0 }
function hhStart() {
  hhStop(); if (!CLOUD.user || !S.hh.cloud) return;
  CLOUD.hhUnsub = CLOUD.db.collection("households").doc(S.hh.code).onSnapshot(s => {
    if (!s.exists || s.metadata.hasPendingWrites) return; const d = s.data();
    CLOUD.hhMembers = (d.members || []).length; S.hh.name = d.name || S.hh.name;
    if (CLOUD.hhMergePending) { CLOUD.hhMergePending = false; S.inv = unionById(d.inv, S.inv); save(); return }
    if (d.updatedBy !== CLOUD.device && d.saveId !== CLOUD.seenHh && !CLOUD.timer) { CLOUD.seenHh = d.saveId; S.inv = d.inv || []; LS.set(KEY, S); render(); rerenderActive() } else render();
  }, e => { CLOUD.err = e.message; renderAccount() });
}
function hhStatusHtml() {
  if (!cloudConfigured()) return `<div class="muted">${L("Sinhronizacija sa cimerom radi kad se podesi Firebase (prijava).", "Syncing with a roommate works once Firebase is set up (sign-in).")}</div>`;
  if (!CLOUD.user) return `<button class="btn small outline" onclick="toggleAccount(true)">${L("Prijavi se za sinhronizaciju sa cimerom", "Sign in to sync with a roommate")}</button>`;
  if (!S.hh.cloud) return `<button class="btn small" onclick="hhCreate()">☁️ ${L("Uključi zajedničku ostavu u oblaku", "Turn on the shared pantry in the cloud")}</button>`;
  return `<div class="ok" style="margin:0">☁️ ${L("Sinhronizovano", "Synced")} · ${CLOUD.hhMembers || 1} ${L(CLOUD.hhMembers === 1 ? "član" : "člana", CLOUD.hhMembers === 1 ? "member" : "members")}</div><button class="btn small outline" style="margin-top:6px" onclick="hhLeave()">${L("Napusti zajedničku ostavu", "Leave the shared pantry")}</button>`;
}

/* ---------- Razmjena viška (offers) ---------- */
function cloudOffersForList() {
  if (!CLOUD.user) return [];
  return CLOUD.offers.filter(o => o.uid !== CLOUD.user.uid && !S.offers.some(x => String(x.id) === String(o.id)));
}
async function cloudPostOffer(o) {
  if (!CLOUD.user) return;
  await CLOUD.db.collection("offers").doc(String(o.id)).set(JSON.parse(JSON.stringify({id: o.id, name: o.name, qty: o.qty, cat: o.cat, expiry: o.expiry, place: o.place, lat: o.lat, lng: o.lng, by: S.user, uid: CLOUD.user.uid, status: "dostupno", createdAt: Date.now()})));
}
async function cloudOfferStatus(id, status) { if (!CLOUD.user) return; try { const r = CLOUD.db.collection("offers").doc(String(id)); if (status === "obrisano") await r.delete(); else await r.update({status}) } catch (e) {} }
async function cloudTakeOffer(o) {
  const ref = CLOUD.db.collection("offers").doc(String(o.id));
  await CLOUD.db.runTransaction(async tx => {
    const s = await tx.get(ref); if (!s.exists || s.data().status !== "dostupno") throw Error(L("Ponudu je već preuzeo neko drugi.", "Someone else has already picked up this offer."));
    tx.update(ref, {status: "preuzeto", takenBy: CLOUD.user.uid, takenByName: S.user, takenAt: Date.now()});
  });
}

/* ---------- Push notifikacije (Firebase Cloud Messaging) ---------- */
async function cloudPushEnable() {
  const c = cloudCfg();
  if (!CLOUD.user || !c.vapidKey || !swReg || !firebase.messaging) return null;
  try { if (firebase.messaging.isSupported && !(await firebase.messaging.isSupported())) return null } catch (e) { return null }
  const m = firebase.messaging();
  const token = await m.getToken({vapidKey: c.vapidKey, serviceWorkerRegistration: swReg});
  if (!token) return null;
  await CLOUD.db.collection("users").doc(CLOUD.user.uid).set({tokens: FV().arrayUnion(token), lang: LANG, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Podgorica"}, {merge: true});
  S.pushOn = true; LS.set(KEY, S);
  m.onMessage(p => { const d = p.data || {}; try { swReg.showNotification(d.title || "FoodLoop", {body: d.body || "", tag: d.tag || "foodloop"}) } catch (e) {} });
  return token;
}
