/* FoodLoop v12 — PREDVIĐANJE POTROŠNJE I RIZIKA BACANJA
   Model: jednostavno eksponencijalno izglađivanje (SES) sedmične potrošnje po vrsti namirnice.
     x_t   = kg iskorištene i podijeljene hrane te vrste u sedmici t (posljednjih 8 sedmica)
     F_1   = x_1,   F_{t+1} = α·x_t + (1−α)·F_t,   α = 0,4
     prognoza za sljedeću sedmicu = F_9 (kg/sedmica), dnevna potrošnja r = F_9 / 7
   Rizik bacanja (FIFO): namirnice iste vrste troše se redom po roku.
     dan potrošnje namirnice i  = (zbir kg do i, uključujući i) / r
     očekivano bačeno (kg)       = max(0, min(kg_i, zbir kg do i − r · dana do roka))
   Prognoza se ne računa za vrstu bez bar 2 događaja potrošnje u posljednjih 8 sedmica. */
const FC = {ALPHA: 0.4, WEEKS: 8, MIN_EVENTS: 2};

function fcWeekIndex(dateStr) { // 0 = najstarija sedmica, WEEKS-1 = tekuća (posljednjih 7 dana)
  const back = -daysLeft(dateStr);            // koliko dana je prošlo
  if (back < 0 || back >= FC.WEEKS * 7) return -1;
  return FC.WEEKS - 1 - Math.floor(back / 7);
}

function fcSes(series, alpha = FC.ALPHA) {
  if (!series.length) return 0;
  let F = series[0];
  for (let t = 0; t < series.length; t++) F = alpha * series[t] + (1 - alpha) * F;
  return F;
}

function fcModel() {
  const per = {};
  (S.events || []).forEach(e => {
    if (e.type !== "eaten" && e.type !== "shared") return;
    const w = fcWeekIndex(e.date); if (w < 0) return;
    const c = e.cat || "ostalo";
    const p = per[c] || (per[c] = {series: Array(FC.WEEKS).fill(0), n: 0, demo: 0});
    p.series[w] += e.kg || 0; p.n++; if (e.demo) p.demo++;
  });
  Object.values(per).forEach(p => {
    p.ok = p.n >= FC.MIN_EVENTS;
    p.week = p.ok ? fcSes(p.series) : null;            // kg / sedmica
    p.daily = p.ok ? p.week / 7 : null;                  // kg / dan
  });
  return per;
}

function fcRisk() {
  const model = fcModel(), rows = [], byCat = {};
  S.inv.forEach(x => (byCat[x.cat] = byCat[x.cat] || []).push(x));
  Object.entries(byCat).forEach(([c, items]) => {
    items.sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
    const m = model[c]; let cum = 0;
    items.forEach(x => {
      const kg = Number(x.kg || 0); cum += kg;
      const d = daysLeft(x.expiry);
      const r = {item: x, cat: c, kg, days: d, daily: m && m.ok ? m.daily : null, waste: null, level: "nepoznat"};
      if (d === null) r.level = "bez roka";
      else if (r.daily === null) r.level = "nema istorije";
      else {
        const eatable = r.daily * Math.max(d, 0) + (d >= 0 ? r.daily : 0); // i danas se može potrošiti
        const w = Math.max(0, Math.min(kg, cum - eatable));
        r.waste = +w.toFixed(3); r.eur = kg ? +(Number(x.price || 0) * w / kg).toFixed(2) : 0;
        r.dayDone = r.daily > 0 ? cum / r.daily : Infinity;
        r.level = d < 0 ? "isteklo" : w >= 0.5 * kg && w > 0 ? "visok" : w > 0 ? "srednji" : "nizak";
      }
      rows.push(r);
    });
  });
  const ord = {isteklo: 0, visok: 1, srednji: 2, nizak: 3, "nema istorije": 4, "bez roka": 5, nepoznat: 6};
  rows.sort((a, b) => ord[a.level] - ord[b.level] || (a.days ?? 999) - (b.days ?? 999));
  return {model, rows};
}

function fcLevelPill(l) {
  const cls = {isteklo: "bad", visok: "bad", srednji: "warn", nizak: "", "nema istorije": "grey", "bez roka": "grey"}[l] ?? "grey";
  const txt = {isteklo: L("Isteklo", "Expired"), visok: L("Visok", "High"), srednji: L("Srednji", "Medium"), nizak: L("Nizak", "Low"),
    "nema istorije": L("Nema istorije", "No history"), "bez roka": L("Bez roka", "No date"), nepoznat: "—"}[l];
  return `<span class="pill ${cls}">${txt}</span>`;
}

function fcAdvice(r) {
  if (r.level === "isteklo") return L("Provjeri namirnicu: potrošeno ili bačeno", "Check the item: eaten or thrown away");
  if (r.level === "visok") return r.days <= 1 ? L("Iskoristi danas ili podijeli u Razmjeni", "Use it today or share it")
    : L("Podijeli dio ili zamrzni prije roka", "Share part of it or freeze it before the date");
  if (r.level === "srednji") return L("Planiraj obrok sa ovom namirnicom", "Plan a meal with this item");
  if (r.level === "nizak") return L("Stigne se potrošiti prije roka", "Will be used before the date");
  return L("Prognoza nije moguća (premalo podataka)", "No forecast possible (not enough data)");
}

// Preporuka za kupovinu: prognoza za 7 dana minus zaliha koja važi bar još 3 dana
function fcShopping(model) {
  const out = [];
  Object.entries(model).forEach(([c, m]) => {
    if (!m.ok || m.week < 0.05) return;
    const stock = S.inv.filter(x => x.cat === c && (daysLeft(x.expiry) ?? 99) >= 3).reduce((s, x) => s + Number(x.kg || 0), 0);
    out.push({cat: c, week: m.week, stock, need: Math.max(0, m.week - stock), n: m.n, demo: m.demo});
  });
  return out.sort((a, b) => b.need - a.need);
}

function fcSummary() {
  const {rows} = fcRisk();
  const risky = rows.filter(r => r.level === "visok" || r.level === "srednji");
  return {risky, kg: risky.reduce((s, r) => s + (r.waste || 0), 0), eur: risky.reduce((s, r) => s + (r.eur || 0), 0)};
}

function renderForecast() {
  const el = $("forecast"); if (!el) return;
  const {model, rows} = fcRisk(), shop = fcShopping(model), sum = fcSummary();
  const usesDemo = Object.values(model).some(m => m.demo);
  const head = `<div class="stats" style="margin-top:0">
    <div class="stat"><small>${L("Predviđeno bacanje (do isteka rokova)", "Forecast waste (until expiry)")}</small><strong>${num(sum.kg, 2)} kg</strong></div>
    <div class="stat"><small>${L("Vrijednost u riziku", "Value at risk")}</small><strong>${euro(sum.eur)}</strong></div>
    <div class="stat"><small>${L("Namirnice sa rizikom", "Items at risk")}</small><strong>${sum.risky.length}</strong></div>
    <div class="stat"><small>${L("Vrste sa prognozom", "Food types with a forecast")}</small><strong>${Object.values(model).filter(m => m.ok).length}</strong></div></div>`;
  const table = rows.length ? `<div style="overflow-x:auto"><table><tr><th>${L("Namirnica", "Item")}</th><th>${L("Rok", "Date")}</th><th>${L("Potrošnja (kg/dan)", "Use (kg/day)")}</th><th>${L("Očekivano bačeno", "Expected waste")}</th><th>${L("Rizik", "Risk")}</th><th>${L("Preporuka", "Advice")}</th></tr>${rows.map(r => {
      const c = CO2CAT[r.cat] || CO2CAT.ostalo;
      return `<tr><td>${c.i} ${esc(r.item.name)}</td><td>${r.item.expiry || "—"}${r.days !== null ? ` <span class="muted">(${r.days < 0 ? L("isteklo", "expired") : r.days + " d"})</span>` : ""}</td><td>${r.daily !== null ? num(r.daily, 2) : "—"}</td><td>${r.waste !== null ? num(r.waste, 2) + " kg" : "—"}</td><td>${fcLevelPill(r.level)}</td><td class="muted">${fcAdvice(r)}</td></tr>`;
    }).join("")}</table></div>` : `<div class="muted">${L("Ostava je prazna.", "The pantry is empty.")}</div>`;
  const shopHtml = shop.length ? `<table><tr><th>${L("Vrsta", "Type")}</th><th>${L("Prognoza za 7 dana", "7-day forecast")}</th><th>${L("Imaš (rok ≥ 3 dana)", "You have (≥ 3 days left)")}</th><th>${L("Preporuka", "Advice")}</th></tr>${shop.map(s => {
      const c = CO2CAT[s.cat] || CO2CAT.ostalo;
      return `<tr><td>${c.i} ${c.l}</td><td>${num(s.week, 2)} kg</td><td>${num(s.stock, 2)} kg</td><td>${s.need > 0.05 ? L(`kupi oko ${num(s.need, 2)} kg`, `buy about ${num(s.need, 2)} kg`) : `<b>${L("ne kupuj — imaš dovoljno", "don't buy — you have enough")}</b>`}</td></tr>`;
    }).join("")}</table>` : `<div class="muted">${L("Za preporuku kupovine potrebno je bar 2 događaja potrošnje po vrsti u posljednjih 8 sedmica.", "A shopping forecast needs at least 2 consumption events per food type in the last 8 weeks.")}</div>`;
  el.innerHTML = head + `<h4>${L("Rizik bacanja po namirnici", "Waste risk per item")}</h4>` + table +
    `<h4>${L("Preporuka za kupovinu sljedeće sedmice", "Shopping advice for next week")}</h4>` + shopHtml +
    `<p class="muted"><b>${L("Kako prognoziramo", "How we forecast")}:</b> ${L("sedmična potrošnja po vrsti (posljednjih 8 sedmica) izglađena je eksponencijalno: F<sub>t+1</sub> = α·x<sub>t</sub> + (1−α)·F<sub>t</sub>, α = 0,4. Dnevna potrošnja = F / 7. Namirnice iste vrste troše se redom po roku (FIFO); očekivano bačeno = količina koja ostane kad istekne rok.", "weekly use per food type (last 8 weeks) is exponentially smoothed: F<sub>t+1</sub> = α·x<sub>t</sub> + (1−α)·F<sub>t</sub>, α = 0.4. Daily use = F / 7. Items of the same type are used in order of their dates (FIFO); expected waste = the amount left when the date passes.")}${usesDemo ? " " + L("Prognoza trenutno koristi i <b>demo istoriju</b>.", "The forecast currently also uses the <b>demo history</b>.") : ""}</p>`;
}

// Kratka prognoza za listu za kupovinu (jedna vrsta)
function fcShopHint(name) {
  const c = guessCat(name), m = fcModel()[c];
  if (!m || !m.ok) return "";
  const stock = S.inv.filter(x => x.cat === c).reduce((s, x) => s + Number(x.kg || 0), 0);
  return L(`📈 Prognoza: trošiš ~${num(m.week, 2)} kg sedmično, imaš ${num(stock, 2)} kg`, `📈 Forecast: you use ~${num(m.week, 2)} kg a week, you have ${num(stock, 2)} kg`);
}
