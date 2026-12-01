const rowsEl = document.getElementById("rows");
const updatedEl = document.getElementById("updated");
const monthLabelEl = document.getElementById("month-label");
const summaryEl = document.getElementById("summary");
const prevBtn = document.getElementById("prev");
const nextBtn = document.getElementById("next");
const sortHoursBtn = document.getElementById("sort-hours");
const sortActivityBtn = document.getElementById("sort-activity");

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function shiftMonth(month, delta) {
  let [y, m] = month.split("-").map(Number);
  m += delta;
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  return `${y}-${String(m).padStart(2, "0")}`;
}
function monthLabel(month) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
function fmtHours(h) {
  const hours = Math.floor(h);
  const mins = Math.round((h - hours) * 60);
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}
function pillClass(a) {
  if (!a) return "red";
  if (a > 50) return "green";
  return "orange";
}
function fmtMoney(v, cur) {
  const n = Math.round(v).toLocaleString("ru-RU");
  return cur === "USD" ? n + " $" : n + " ₽";
}
const RATE_KEY = "hub_report_rate";
function loadRate() {
  try {
    const s = Number(localStorage.getItem(RATE_KEY));
    if (Number.isFinite(s) && s > 0) return s;
  } catch {}
  return 1000;
}
function saveRate(v) {
  try { localStorage.setItem(RATE_KEY, String(v)); } catch {}
}

// Per-person rate overrides (keyed by user id), edited in the table and persisted.
const OVERRIDES_KEY = "hub_report_rate_overrides";
function loadOverrides() {
  try { return JSON.parse(localStorage.getItem(OVERRIDES_KEY)) || {}; } catch { return {}; }
}
function saveOverrides(o) {
  try { localStorage.setItem(OVERRIDES_KEY, JSON.stringify(o)); } catch {}
}
// Effective rate: your per-person value if set, else the default rate.
function rateFor(p) {
  const ov = state.overrides[p.id];
  if (Number.isFinite(ov) && ov >= 0) return ov;
  return state.rate;
}

// Per-person currency (RUB default, USD when toggled), persisted.
const CUR_KEY = "hub_report_cur";
function loadCur() {
  try { return JSON.parse(localStorage.getItem(CUR_KEY)) || {}; } catch { return {}; }
}
function saveCur(o) {
  try { localStorage.setItem(CUR_KEY, JSON.stringify(o)); } catch {}
}
function curFor(p) {
  return state.cur[p.id] === "USD" ? "USD" : "RUB";
}

// Which people's per-project breakdown is open (by user id), persisted.
const EXPANDED_KEY = "hub_report_expanded";
function loadExpanded() {
  try {
    const a = JSON.parse(localStorage.getItem(EXPANDED_KEY));
    return new Set(Array.isArray(a) ? a : []);
  } catch { return new Set(); }
}
function saveExpanded(set) {
  try { localStorage.setItem(EXPANDED_KEY, JSON.stringify([...set])); } catch {}
}

// USD→RUB exchange rate (rubles per 1 dollar), persisted.
const USD_KEY = "hub_report_usd";
function loadUsd() {
  try {
    const s = Number(localStorage.getItem(USD_KEY));
    if (Number.isFinite(s) && s > 0) return s;
  } catch {}
  return 90;
}
function saveUsd(v) {
  try { localStorage.setItem(USD_KEY, String(v)); } catch {}
}

// A person's earnings converted to rubles (for the grand total).
function earnedRub(p) {
  const amt = p.hours * rateFor(p);
  return curFor(p) === "USD" ? amt * state.usd : amt;
}
// compact hours for a tiny cell: "6.3" or "10"
function hCompact(h) {
  if (h <= 0) return "";
  return h >= 10 ? String(Math.round(h)) : String(Math.round(h * 10) / 10);
}
function daysInMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
// green heatmap: faint for low activity, solid for high; transparent when no work
function heatBg(activity) {
  if (!activity) return "transparent";
  const alpha = (0.16 + 0.84 * (activity / 100)).toFixed(2);
  return `rgba(46, 204, 113, ${alpha})`;
}
function dayGrid(daily) {
  const g = document.createElement("div");
  g.className = "daygrid";
  g.style.setProperty("--n", daily.length || 1);
  for (const d of daily) {
    const c = document.createElement("div");
    if (d.hours > 0) {
      c.className = "dcell";
      c.style.background = heatBg(d.activity);
      c.textContent = hCompact(d.hours);
      c.title = `Day ${d.day}: ${d.activity}% · ${fmtHours(d.hours)}`;
    } else {
      c.className = "dcell off";
      c.title = `Day ${d.day}: —`;
    }
    g.appendChild(c);
  }
  return g;
}

// Default to the previous (last completed) month — e.g. in October it opens September.
// Use the ‹ › arrows to switch to the current month or further back.
let state = {
  month: shiftMonth(thisMonth(), -1),
  sort: "hours",
  rate: loadRate(),
  overrides: loadOverrides(),
  cur: loadCur(),
  usd: loadUsd(),
  expanded: loadExpanded(), // person ids whose per-project breakdown is open
  data: null,
};

const rateInput = document.getElementById("rate");
rateInput.value = state.rate;
const usdInput = document.getElementById("usd");
usdInput.value = state.usd;

function sortPeople(people) {
  const arr = [...people];
  if (state.sort === "activity") arr.sort((a, b) => b.activity - a.activity || b.hours - a.hours);
  else if (state.sort === "name") arr.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  else arr.sort((a, b) => b.hours - a.hours || b.activity - a.activity);
  return arr;
}

function render() {
  monthLabelEl.textContent = monthLabel(state.month);
  // disable "next" when we're at or beyond the current month
  nextBtn.disabled = state.month >= thisMonth();

  const d = state.data;
  if (!d) return;
  const people = sortPeople(d.people || []);

  // summary
  const totalHours = people.reduce((s, p) => s + p.hours, 0);
  const avgAct = people.length
    ? Math.round(people.reduce((s, p) => s + p.activity * p.hours, 0) / (totalHours || 1))
    : 0;
  summaryEl.innerHTML = "";
  const earnedTile = tile(fmtMoney(people.reduce((s, p) => s + earnedRub(p), 0), "RUB"), "total earned (₽)");
  earnedTile.querySelector(".tval").id = "total-earned-val";
  summaryEl.append(
    tile(people.length, "people"),
    tile(fmtHours(totalHours), "total hours"),
    tile(avgAct + "%", "avg activity"),
    earnedTile
  );

  // day-number header above the grid
  const gh = document.getElementById("grid-head");
  const nd = daysInMonth(state.month);
  gh.style.setProperty("--n", nd);
  gh.innerHTML = "";
  for (let day = 1; day <= nd; day++) {
    const n = document.createElement("div");
    n.className = "dnum";
    n.textContent = day;
    gh.appendChild(n);
  }

  rowsEl.innerHTML = "";
  if (!people.length) {
    rowsEl.innerHTML = '<div class="empty">No tracked time this month</div>';
  } else {
    const maxH = Math.max(...people.map((p) => p.hours), 1);
    people.forEach((p, i) => {
      const r = row(p, i + 1, maxH);
      rowsEl.appendChild(r);
      // keep an open breakdown open across re-renders (sort / rate edits)
      if (state.expanded.has(p.id) && Array.isArray(p.projects) && p.projects.length > 1) {
        r.classList.add("expanded");
        r.after(buildDetail(p));
      }
    });
  }

  const t = new Date(d.updatedAt || Date.now());
  updatedEl.textContent =
    "Updated " + t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
    (d.source === "mock" ? " · demo data" : "") + (d.stale ? " · stale" : "");
}

function updateTotalEarned() {
  const el = document.getElementById("total-earned-val");
  if (!el || !state.data) return;
  const ppl = state.data.people || [];
  el.textContent = fmtMoney(ppl.reduce((s, p) => s + earnedRub(p), 0), "RUB");
}

function tile(value, label) {
  const el = document.createElement("div");
  el.className = "tile";
  el.innerHTML = `<div class="tval"></div><div class="tlab"></div>`;
  el.querySelector(".tval").textContent = value;
  el.querySelector(".tlab").textContent = label;
  return el;
}

// Per-project breakdown panel shown under a row when expanded.
function buildDetail(p) {
  const d = document.createElement("div");
  d.className = "proj-detail";
  const maxH = Math.max(...p.projects.map((x) => x.hours), 1);
  for (const pr of p.projects) {
    const row = document.createElement("div");
    row.className = "pd-row";

    const nm = document.createElement("div");
    nm.className = "pd-name";
    nm.textContent = pr.name;
    nm.title = pr.name;

    const barWrap = document.createElement("div");
    barWrap.className = "pd-bar";
    const fill = document.createElement("i");
    fill.style.width = Math.max(3, (pr.hours / maxH) * 100) + "%";
    barWrap.appendChild(fill);

    const hrs = document.createElement("div");
    hrs.className = "pd-hours";
    hrs.textContent = fmtHours(pr.hours);

    const act = document.createElement("div");
    act.className = "pd-act";
    const pill = document.createElement("span");
    pill.className = "pill " + pillClass(pr.activity);
    pill.textContent = pr.activity + "%";
    act.appendChild(pill);

    const dys = document.createElement("div");
    dys.className = "pd-days";
    dys.textContent = pr.days + " d";

    const earned = document.createElement("div");
    earned.className = "pd-earned";
    earned.textContent = fmtMoney(pr.hours * rateFor(p), curFor(p));

    row.append(nm, barWrap, hrs, act, dys, earned);
    d.appendChild(row);
  }
  return d;
}

function row(p, rank, maxH) {
  const r = document.createElement("div");
  r.className = "row rrow";
  const multi = Array.isArray(p.projects) && p.projects.length > 1;

  const rk = document.createElement("div");
  rk.className = "col-rank rank";
  rk.textContent = rank;

  const member = document.createElement("div");
  member.className = "member" + (multi ? " clickable" : "");
  const caret = document.createElement("span");
  caret.className = "caret" + (multi ? "" : " hidden");
  caret.textContent = "▸";
  member.appendChild(caret);
  const info = document.createElement("div");
  info.className = "info";
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = p.name;
  info.appendChild(name);
  if (p.project) {
    const proj = document.createElement("div");
    proj.className = "proj";
    proj.textContent = multi ? `${p.projects.length} projects · ${p.project}` : p.project;
    info.appendChild(proj);
  }
  member.appendChild(info);

  if (multi) {
    const toggle = () => {
      const isOpen = r.nextElementSibling && r.nextElementSibling.classList.contains("proj-detail");
      if (isOpen) {
        r.nextElementSibling.remove();
        r.classList.remove("expanded");
        state.expanded.delete(p.id);
      } else {
        r.after(buildDetail(p));
        r.classList.add("expanded");
        state.expanded.add(p.id);
      }
      saveExpanded(state.expanded);
    };
    member.onclick = toggle;
  }

  // hours cell with a proportional bar
  const hoursCell = document.createElement("div");
  hoursCell.className = "col-num hours-cell";
  const hv = document.createElement("div");
  hv.className = "hval";
  hv.textContent = fmtHours(p.hours);
  const bar = document.createElement("div");
  bar.className = "hbar";
  const fill = document.createElement("i");
  fill.style.width = Math.max(2, (p.hours / maxH) * 100) + "%";
  bar.appendChild(fill);
  hoursCell.append(hv, bar);

  const actCell = document.createElement("div");
  actCell.className = "col-num";
  const pill = document.createElement("span");
  pill.className = "pill " + pillClass(p.activity);
  pill.textContent = p.activity + "%";
  actCell.appendChild(pill);

  const daysCell = document.createElement("div");
  daysCell.className = "col-num days";
  daysCell.textContent = p.days;

  const earnedCell = document.createElement("div");
  earnedCell.className = "col-num earned";

  // per-person rate input + currency toggle (₽ / $)
  const rateCell = document.createElement("div");
  rateCell.className = "col-num rate-cell";
  const inp = document.createElement("input");
  inp.type = "number";
  inp.min = "0";
  inp.step = "10";
  inp.className = "rate-input row-rate" + (Number.isFinite(state.overrides[p.id]) ? " custom" : "");
  inp.value = rateFor(p);
  inp.title = "Hourly rate for this person — edit to set";
  const curBtn = document.createElement("button");
  curBtn.className = "cur-toggle";
  const applyCurBtn = () => {
    const usd = curFor(p) === "USD";
    curBtn.textContent = usd ? "$" : "₽";
    curBtn.classList.toggle("usd", usd);
    curBtn.title = usd ? "US dollars — click for rubles" : "Rubles — click for dollars";
  };
  const applyEarned = () => { earnedCell.textContent = fmtMoney(p.hours * rateFor(p), curFor(p)); };
  // if this row's per-project breakdown is open, rebuild it so project earnings
  // follow the new rate/currency
  const refreshDetail = () => {
    const det = r.nextElementSibling;
    if (r.classList.contains("expanded") && det && det.classList.contains("proj-detail")) {
      det.replaceWith(buildDetail(p));
    }
  };
  inp.oninput = () => {
    const v = Number(inp.value);
    if (inp.value === "" || !Number.isFinite(v)) delete state.overrides[p.id];
    else state.overrides[p.id] = v;
    inp.classList.toggle("custom", Number.isFinite(state.overrides[p.id]));
    saveOverrides(state.overrides);
    pushSettings();
    applyEarned();
    refreshDetail();
    updateTotalEarned();
  };
  curBtn.onclick = () => {
    if (curFor(p) === "USD") delete state.cur[p.id];
    else state.cur[p.id] = "USD";
    saveCur(state.cur);
    pushSettings();
    applyCurBtn();
    applyEarned();
    refreshDetail();
    updateTotalEarned();
  };
  rateCell.append(inp, curBtn);
  applyCurBtn();
  applyEarned();

  r.append(rk, member, dayGrid(p.daily || []), hoursCell, actCell, daysCell, rateCell, earnedCell);
  return r;
}

// --- server-side settings (rates/currency/usd) so they persist on the Pi and
// are shared across every device/kiosk, not just this browser's localStorage ---
async function syncSettings() {
  try {
    const r = await fetch("/api/settings", { cache: "no-store" });
    if (!r.ok) return;
    const s = await r.json();
    if (!s.saved) {
      // Server was never configured. Do NOT pull its defaults (that would wipe
      // rates that currently live only in this browser's localStorage). Instead
      // seed the server from whatever we have locally.
      pushSettings();
      return;
    }
    // Server is the source of truth now.
    if (Number.isFinite(s.rate) && s.rate >= 0) state.rate = s.rate;
    if (Number.isFinite(s.usd) && s.usd > 0) state.usd = s.usd;
    if (s.overrides && typeof s.overrides === "object") state.overrides = s.overrides;
    if (s.cur && typeof s.cur === "object") state.cur = s.cur;
    // mirror to localStorage as an offline cache
    saveRate(state.rate); saveUsd(state.usd);
    saveOverrides(state.overrides); saveCur(state.cur);
    rateInput.value = state.rate;
    usdInput.value = state.usd;
    if (state.data) render();
  } catch {}
}

let pushTimer = null;
function pushSettings() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rate: state.rate,
        usd: state.usd,
        overrides: state.overrides,
        cur: state.cur,
      }),
    }).catch(() => {});
  }, 400);
}

async function load() {
  rowsEl.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const res = await fetch(`/api/report?month=${state.month}`, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    state.data = await res.json();
    render();
  } catch (err) {
    rowsEl.innerHTML = '<div class="empty">Cannot load report</div>';
    updatedEl.textContent = "Connection error";
  }
}

prevBtn.onclick = () => { state.month = shiftMonth(state.month, -1); load(); };
nextBtn.onclick = () => { if (state.month < thisMonth()) { state.month = shiftMonth(state.month, 1); load(); } };
rateInput.oninput = () => {
  const v = Number(rateInput.value);
  state.rate = Number.isFinite(v) && v >= 0 ? v : 0;
  saveRate(state.rate);
  pushSettings();
  render();
};
usdInput.oninput = () => {
  const v = Number(usdInput.value);
  state.usd = Number.isFinite(v) && v > 0 ? v : 0;
  saveUsd(state.usd);
  pushSettings();
  updateTotalEarned();
};
const sortBtns = document.querySelectorAll(".sort .pillbtn");
sortBtns.forEach((btn) => {
  btn.onclick = () => {
    state.sort = btn.dataset.sort;
    sortBtns.forEach((b) => b.classList.toggle("active", b === btn));
    render();
  };
});

syncSettings();
load();
