/* FoodLoop v12 — JEZIK: crnogorski (podrazumijevano) i engleski.
   Prekidač CG/EN u zaglavlju pamti izbor u localStorage ("foodloop_lang") i ponovo učitava stranicu.
   Kako radi prevod:
     1) novi kod koristi L("crnogorski", "English");
     2) postojeći interfejs prevodi rječnik I18N_EN (cijeli tekst) i I18N_RX (tekst sa brojevima),
        a dugi tekstovi se dijele po " · " i " — " i prevode dio po dio;
     3) MutationObserver prevodi i sve što aplikacija naknadno ispiše (kartice, poruke, tabele). */
const LANG = (() => { try { return localStorage.getItem("foodloop_lang") === "en" ? "en" : "sr" } catch (e) { return "sr" } })();
function L(sr, en) { return LANG === "en" ? en : sr }
function setLang(l) { try { localStorage.setItem("foodloop_lang", l) } catch (e) {} location.reload() }

const I18N_EN = {};      // popunjava js/i18n-en.js
const I18N_RX = [];      // [regex, funkcija] — popunjava js/i18n-en.js
const I18N_SKIP = new Set(["SCRIPT", "STYLE", "CODE", "TEXTAREA", "SVG", "svg"]);

function trCore(c, depth = 0) {
  if (I18N_EN[c] !== undefined) return I18N_EN[c];
  for (const [rx, f] of I18N_RX) { const m = c.match(rx); if (m) { const r = f(...m); if (r != null) return r } }
  if (depth > 3) return null;
  for (const sep of [" · ", " — ", " - ", ", ", ": "]) {
    if (!c.includes(sep)) continue;
    let changed = false;
    const parts = c.split(sep).map(p => { const t = p.trim(); if (!t) return p; const r = trCore(t, depth + 1); if (r !== null && r !== t) { changed = true; return p.replace(t, r) } return p });
    if (changed) return parts.join(sep);
  }
  return null;
}
function trText(s) {
  if (LANG !== "en" || !s) return s;
  const core = s.trim(); if (!core || !/[A-Za-zČĆŠŽĐčćšžđ]/.test(core)) return s;
  const out = trCore(core); return out === null ? s : s.replace(core, out);
}
function trMsg(m) { return String(m ?? "").split("\n").map(trText).join("\n") }
function trNode(root) {
  if (LANG !== "en" || !root) return;
  if (root.nodeType === 3) { const p = root.parentNode; if (p && !I18N_SKIP.has(p.nodeName)) { const v = trText(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v } return }
  if (root.nodeType !== 1 || I18N_SKIP.has(root.nodeName)) return;
  for (const a of ["placeholder", "title", "alt", "aria-label"]) if (root.hasAttribute && root.hasAttribute(a)) { const v = trText(root.getAttribute(a)); if (v !== root.getAttribute(a)) root.setAttribute(a, v) }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {acceptNode: n => n.nodeType === 1 && I18N_SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
  let n; while ((n = w.nextNode())) {
    if (n.nodeType === 3) { const v = trText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
    else for (const a of ["placeholder", "title", "alt", "aria-label"]) if (n.hasAttribute(a)) { const v = trText(n.getAttribute(a)); if (v !== n.getAttribute(a)) n.setAttribute(a, v) }
  }
}

if (LANG === "en") {
  const _alert = window.alert.bind(window), _confirm = window.confirm.bind(window);
  window.alert = m => _alert(trMsg(m));
  window.confirm = m => _confirm(trMsg(m));
}

document.addEventListener("DOMContentLoaded", () => {
  const b = document.getElementById("langBtn"); if (b) b.textContent = LANG === "en" ? "🌐 CG" : "🌐 EN";
  if (LANG !== "en") return;
  document.documentElement.lang = "en";
  document.title = "FoodLoop — smart fight against food waste";
  // Podaci koji se prikazuju na više mjesta: nazivi vrsta namirnica i lokalni recepti
  if (typeof CO2CAT !== "undefined" && typeof I18N_CAT !== "undefined") Object.entries(CO2CAT).forEach(([k, c]) => { if (I18N_CAT[k]) c.l = I18N_CAT[k] });
  if (typeof RECIPES !== "undefined" && typeof I18N_RECIPES !== "undefined") RECIPES.forEach(r => { const t = I18N_RECIPES[r.n]; if (t) { r.d = t[1]; r.n = t[0] } });
  trNode(document.body);
  new MutationObserver(list => list.forEach(m => {
    if (m.type === "characterData") trNode(m.target);
    else m.addedNodes.forEach(trNode);
  })).observe(document.body, {childList: true, subtree: true, characterData: true});
});
