import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from the app directory, regardless of the process working directory.
dotenv.config({ path: path.join(__dirname, ".env") });

const { default: express } = await import("express");
const { getMockDashboard, getMockReport } = await import("./mock.js");
const { getDashboard, getMonthlyReport } = await import("./hubstaff.js");
const app = express();
app.use(express.json({ limit: "256kb" }));

const USE_MOCK = String(process.env.USE_MOCK ?? "true").toLowerCase() !== "false";
const PORT = Number(process.env.PORT || 3000);
const CACHE_TTL_MS = Number(process.env.CACHE_TTL_SEC || 60) * 1000;

let cache = { data: null, at: 0, error: null };

async function loadData() {
  if (USE_MOCK) return getMockDashboard();
  return getDashboard();
}

app.get("/api/dashboard", async (req, res) => {
  const fresh = Date.now() - cache.at < CACHE_TTL_MS;
  if (cache.data && fresh) return res.json(cache.data);

  try {
    const data = await loadData();
    cache = { data, at: Date.now(), error: null };
    res.json(data);
  } catch (err) {
    console.error("[dashboard] load failed:", err.message);
    cache.error = err.message;
    // Serve stale data if we have any; otherwise surface the error.
    if (cache.data) return res.json({ ...cache.data, stale: true, error: err.message });
    res.status(502).json({ error: err.message });
  }
});

// Monthly report. ?month=YYYY-MM (defaults to current month). Cached per month.
const REPORT_TTL_MS = 10 * 60 * 1000; // months change slowly; cache longer
const reportCache = new Map(); // month -> { data, at }

app.get("/api/report", async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || "") ? req.query.month : null;
  const key = month || "current";
  const hit = reportCache.get(key);
  if (hit && Date.now() - hit.at < REPORT_TTL_MS) return res.json(hit.data);

  try {
    const data = USE_MOCK ? getMockReport(month) : await getMonthlyReport(month);
    reportCache.set(key, { data, at: Date.now() });
    res.json(data);
  } catch (err) {
    console.error("[report] load failed:", err.message);
    if (hit) return res.json({ ...hit.data, stale: true, error: err.message });
    res.status(502).json({ error: err.message });
  }
});

// ---- Rate settings, stored on disk so they survive restarts and are shared
// across every device/kiosk that opens the report (localStorage is per-browser
// and gets wiped when the kiosk restarts). ----
const SETTINGS_FILE = path.join(__dirname, ".settings.json");
const DEFAULT_SETTINGS = { rate: 1000, usd: 90, overrides: {}, cur: {} };
let settings = { ...DEFAULT_SETTINGS };
// Whether the server has ever had settings saved. When false, the server is
// UNCONFIGURED: clients must NOT treat its defaults as authoritative (that once
// clobbered rates that lived only in a browser's localStorage). Instead the
// first client to load seeds the server from its own localStorage.
let settingsSaved = false;

try {
  settings = { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(SETTINGS_FILE, "utf8")) };
  settingsSaved = true;
} catch {
  /* no settings file yet — stays unconfigured until a client seeds it */
}

function sanitizeSettings(body) {
  const s = { ...DEFAULT_SETTINGS };
  if (body && typeof body === "object") {
    if (Number.isFinite(body.rate) && body.rate >= 0) s.rate = body.rate;
    if (Number.isFinite(body.usd) && body.usd > 0) s.usd = body.usd;
    if (body.overrides && typeof body.overrides === "object") {
      for (const [k, v] of Object.entries(body.overrides))
        if (Number.isFinite(v) && v >= 0) s.overrides[k] = v;
    }
    if (body.cur && typeof body.cur === "object") {
      for (const [k, v] of Object.entries(body.cur)) if (v === "USD") s.cur[k] = "USD";
    }
  }
  return s;
}

// Deployed version — git short hash + commit date, read once at startup. Lets you
// confirm at a glance whether `./update.sh` actually pulled the latest build on the Pi.
function getVersion() {
  try {
    const commit = execSync("git rev-parse --short HEAD", { cwd: __dirname }).toString().trim();
    const date = execSync('git log -1 --format=%cd --date=format:"%Y-%m-%d %H:%M"', {
      cwd: __dirname,
    })
      .toString()
      .trim()
      .replace(/"/g, "");
    return { commit, date };
  } catch {
    return { commit: "unknown", date: "" };
  }
}
const VERSION = getVersion();
app.get("/api/version", (req, res) => res.json(VERSION));

app.get("/api/settings", (req, res) => res.json({ ...settings, saved: settingsSaved }));

app.put("/api/settings", async (req, res) => {
  settings = sanitizeSettings(req.body);
  try {
    await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    settingsSaved = true;
    res.json({ ...settings, saved: true });
  } catch (err) {
    console.error("[settings] save failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(
    `Dashboard on http://localhost:${PORT}  (source: ${USE_MOCK ? "MOCK" : "Hubstaff API"}, version: ${VERSION.commit} ${VERSION.date})`
  );
});
