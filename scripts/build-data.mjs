#!/usr/bin/env node
// Daily data job (run by .github/workflows/refresh-data.yml).
//
// Fetches trades, the congressional roster and price histories server-side (no CORS,
// no public proxies) and writes same-origin snapshots into data/. Each part is
// independent: if a source fails, its previous snapshot is kept untouched.
//
//   node scripts/build-data.mjs            # everything
//   node scripts/build-data.mjs --skip-prices
//
// Reuses the browser's own normalizers so the snapshot and the live path can't drift.

import { mkdir, readFile, writeFile, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCapitolTrades } from "../js/data/normalize.js";
import { compactRoster } from "../js/data/roster.js";
import { parseYahooChart } from "../js/data/prices.js";
import { ENDPOINTS, RULES } from "../js/config.js";
import { isBuy } from "../js/lib/format.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const PRICES = join(DATA, "prices");
const args = new Set(process.argv.slice(2));

const CONFIG = {
  tradePages: 40,          // × 100 rows
  minTradesToPublish: 50,  // refuse to overwrite a good snapshot with a near-empty one
  priceTickers: 150,       // most-bought tickers to snapshot, plus the benchmark
  priceYears: 6,
  requestGapMs: 350
};

const UA = "Mozilla/5.0 (compatible; congressional-stock-tracker/2.0; +https://github.com/leop89/Stock-Tracker)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function getJSON(url, { retries = 2, timeout = 25_000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": UA, Accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.fatal = true; throw e; }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (err.fatal) break;
      await sleep(1000 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function writeJSON(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value)}\n`);
}

async function readJSON(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

/* ---------- Trades ---------- */
async function buildTrades() {
  const raw = [];
  for (let page = 1; page <= CONFIG.tradePages; page++) {
    const json = await getJSON(`${ENDPOINTS.capitolTrades}?page=${page}&pageSize=100`);
    const rows = json?.data ?? [];
    raw.push(...rows);
    const total = json?.meta?.paging?.totalPages;
    if (!rows.length || (total && page >= total)) break;
    await sleep(CONFIG.requestGapMs);
  }
  const rows = normalizeCapitolTrades(raw);
  if (rows.length < CONFIG.minTradesToPublish) throw new Error(`only ${rows.length} usable trades`);
  // Drop fields the client recomputes; keep the file small and stable.
  const slim = rows.map(({ date, filed, delayDays, member, chamber, ticker, company, type, amount, partyDirect, sector }) =>
    ({ date, filed, delayDays, member, chamber, ticker, company, type, amount, partyDirect, sector }));
  await writeJSON(join(DATA, "trades.json"), { generatedAt: new Date().toISOString(), source: "capitoltrades.com", count: slim.length, rows: slim });
  return slim;
}

/* ---------- Roster ---------- */
async function buildRoster() {
  const base = ENDPOINTS.rosterBases[0];
  const [legislators, committees, membership] = await Promise.all(
    ["legislators-current.json", "committees-current.json", "committee-membership-current.json"].map((f) => getJSON(base + f))
  );
  const roster = compactRoster(legislators, committees, membership);
  if (roster.legs.length < 400) throw new Error(`roster looks incomplete (${roster.legs.length})`);
  await writeJSON(join(DATA, "roster.json"), { ...roster, generatedAt: new Date().toISOString(), source: "unitedstates/congress-legislators" });
  return roster;
}

/* ---------- Prices ---------- */
async function buildPrices(trades) {
  const counts = new Map();
  for (const t of trades) if (isBuy(t.type) && t.ticker !== "--") counts.set(t.ticker, (counts.get(t.ticker) ?? 0) + 1);
  const tickers = [RULES.benchmark, ...[...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, CONFIG.priceTickers)];
  const period1 = Math.floor(Date.now() / 1000) - CONFIG.priceYears * 365 * 86400;
  const period2 = Math.floor(Date.now() / 1000);
  let ok = 0;
  for (const ticker of tickers) {
    const symbol = ticker.replace(/\./g, "-");
    try {
      const json = await getJSON(`${ENDPOINTS.yahooChart}${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d&events=div%2Csplit`, { retries: 1 });
      const hist = parseYahooChart(json);
      if (!hist) throw new Error("no data");
      await writeJSON(join(PRICES, `${ticker}.json`), { t: hist.t, c: hist.c.map((v) => +v.toPrecision(6)) });
      ok++;
    } catch (err) {
      log(`  price ${ticker}: ${err.message}`);
    }
    await sleep(CONFIG.requestGapMs);
  }
  // Remove snapshots for tickers that dropped out of the list (keeps the repo lean)
  const keep = new Set(tickers.map((t) => `${t}.json`));
  if (existsSync(PRICES)) for (const f of await readdir(PRICES)) if (f.endsWith(".json") && !keep.has(f)) await unlink(join(PRICES, f));
  if (!ok) throw new Error("no price histories fetched");
  return { requested: tickers.length, fetched: ok };
}

/* ---------- Main ---------- */
const meta = (await readJSON(join(DATA, "meta.json"))) ?? {};
const status = {};

try {
  const trades = await buildTrades();
  status.trades = { ok: true, count: trades.length };
  log(`trades: ${trades.length}`);
} catch (err) {
  status.trades = { ok: false, error: err.message };
  log(`trades FAILED (keeping previous snapshot): ${err.message}`);
}

try {
  const roster = await buildRoster();
  status.roster = { ok: true, count: roster.legs.length };
  log(`roster: ${roster.legs.length} legislators`);
} catch (err) {
  status.roster = { ok: false, error: err.message };
  log(`roster FAILED (keeping previous snapshot): ${err.message}`);
}

if (!args.has("--skip-prices")) {
  const snapshot = await readJSON(join(DATA, "trades.json"));
  if (snapshot?.rows?.length) {
    try {
      const r = await buildPrices(snapshot.rows);
      status.prices = { ok: true, ...r };
      log(`prices: ${r.fetched}/${r.requested}`);
    } catch (err) {
      status.prices = { ok: false, error: err.message };
      log(`prices FAILED: ${err.message}`);
    }
  } else {
    status.prices = { ok: false, error: "no trades snapshot to price" };
  }
}

await writeJSON(join(DATA, "meta.json"), { ...meta, lastRun: new Date().toISOString(), status });
const anyOk = Object.values(status).some((s) => s.ok);
process.exitCode = anyOk ? 0 : 1;
