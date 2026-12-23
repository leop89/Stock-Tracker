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

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCapitolTrades } from "../js/data/normalize.js";
import { compactRoster, createRosterIndex } from "../js/data/roster.js";
import { parseYahooChart, thinHistory, copyHistory, copyDate, isImplausible, yahooSymbol } from "../js/data/prices.js";
import { packTrades, unpackTrades, stampAdded, dropRefiled, PACK_FORMAT } from "../js/data/archive.js";
import { SITE_URL, UPSTREAM, RULES, ARCHIVE_CUTOFF } from "../js/config.js";
import { isBuy, isSell, isoToMs, toISODate, addDays, DAY_MS } from "../js/lib/format.js";
import { encodeFiling } from "../js/data/filings.js";
import { enrich } from "../js/core/analytics.js";
import { buildSignals, firstListed, liveRecord, SIGNAL_RULE } from "../js/core/signals.js";
import { buildFeeds } from "../js/core/feeds.js";
import { buildArchive } from "./build-archive.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const args = new Set(process.argv.slice(2));

const CONFIG = {
  tradePagesMax: 400,        // × 100 rows; stops early once past ARCHIVE_CUTOFF
  minTradesToPublish: 50,    // refuse to overwrite a good snapshot with a near-empty one
  requestGapMs: 300,
  priceConcurrency: 4,
  priceActiveDays: 400,      // tickers traded this recently are repriced daily
  priceStaleDays: 7,         // the rest are repriced about weekly
  priceStalePerRun: 600,
  priceRetryMissingDays: 30  // delisted symbols are only retried monthly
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
  const stopBefore = addDays(ARCHIVE_CUTOFF, -10);
  let reachedCutoff = false;
  for (let page = 1; page <= CONFIG.tradePagesMax; page++) {
    const json = await getJSON(`${UPSTREAM.capitolTrades}?page=${page}&pageSize=100`);
    const rows = json?.data ?? [];
    raw.push(...rows);
    const total = json?.meta?.paging?.totalPages;
    // Pages run newest-published first.
    if (rows.length && rows.every((r) => toISODate(r.pubDate) && toISODate(r.pubDate) < stopBefore)) { reachedCutoff = true; break; }
    if (!rows.length || (total && page >= total)) { reachedCutoff = true; break; }
    await sleep(CONFIG.requestGapMs);
  }
  const rows = dropRefiled(normalizeCapitolTrades(raw), (t) => t.member).filter((t) => (t.filed || t.date) >= ARCHIVE_CUTOFF && (!t.filed || t.date <= t.filed));
  if (rows.length < CONFIG.minTradesToPublish) throw new Error(`only ${rows.length} usable trades`);
  if (!reachedCutoff) throw new Error("ran out of pages before the archive cutoff");
  const prev = await readJSON(join(DATA, "trades.json"));
  if (prev?.cutoff === ARCHIVE_CUTOFF && rows.length < prev.count * 0.8) throw new Error(`${rows.length} trades, down from ${prev.count}`);
  const now = new Date().toISOString();
  stampAdded(rows, unpackTrades(prev), now);
  const kinds = {};
  for (const r of raw) { const k = r.asset?.assetType ?? "unlabelled"; kinds[k] = (kinds[k] ?? 0) + 1; }
  log(`  asset types: ${JSON.stringify(kinds)}`);
  const linked = rows.filter((t) => t.filing).length;
  log(`trades: ${linked} of ${rows.length} link to a filing, ${rows.filter((t) => t.added === now).length} new since the last run`);
  if (linked < rows.length) log("  unrecognized filing links:", JSON.stringify([...new Set(raw.filter((r) => !encodeFiling(r.filingURL)).map((r) => r.filingURL))].slice(0, 5)));
  await writeJSON(join(DATA, "trades.json"), { generatedAt: now, source: "capitoltrades.com", cutoff: ARCHIVE_CUTOFF, count: rows.length, ...packTrades(rows) });
  return rows;
}

/* ---------- Archive (built once; --rebuild-archive to redo) ---------- */
async function ensureArchive() {
  const path = join(DATA, "archive.json");
  const have = await readJSON(path);
  const info = (a) => ({ count: a.rows.length, earlyHouse: a.earlyHouse, capitolMembers: a.capitolMembers });
  if (have?.cutoff === ARCHIVE_CUTOFF && have.capitolMembers !== undefined && have.format === PACK_FORMAT && !args.has("--rebuild-archive")) return info(have);
  const next = await buildArchive({ log, getJSON, roster: await readJSON(join(DATA, "roster.json")) });
  if (have?.cutoff === ARCHIVE_CUTOFF && next.rows.length < have.rows.length * 0.9) throw new Error(`rebuilt archive shrank to ${next.rows.length}`);
  await writeJSON(path, next);
  return info(next);
}

/* ---------- Roster ---------- */
async function buildRoster() {
  const base = UPSTREAM.roster;
  const [legislators, committees, membership, historical] = await Promise.all(
    ["legislators-current.json", "committees-current.json", "committee-membership-current.json", "legislators-historical.json"].map((f) => getJSON(base + f))
  );
  const roster = compactRoster(legislators, committees, membership, historical);
  if (roster.legs.length < 400) throw new Error(`roster looks incomplete (${roster.legs.length})`);
  await writeJSON(join(DATA, "roster.json"), { ...roster, generatedAt: new Date().toISOString(), source: "unitedstates/congress-legislators" });
  return roster;
}

/* ---------- Prices ----------
   data/history.json: { asOf, tickers: { T: {t, c, m0, m} } } (see copyHistory)
   data/prices.json: { asOf, tickers: { T: {f, t, c} }, missing: { T: lastTried } }
   t = UTC day numbers, c = adjusted closes; only sessions that trades need, plus the
   last month (the benchmark keeps every session). f = day fetched. */
async function buildPrices(trades) {
  const path = join(DATA, "prices.json");
  const prev = (await readJSON(path)) ?? {};
  const historyPath = join(DATA, "history.json");
  const prevHistory = (await readJSON(historyPath)) ?? {};
  const today = new Date().toISOString().slice(0, 10);
  const datesOf = new Map([[RULES.benchmark, new Set()]]);
  const copyDatesOf = new Map([[RULES.benchmark, new Set()]]); // days a disclosure could be acted on
  let earliest = today;
  // The live record needs the price on the day after each stock joined the top 5.
  const joined = firstListed((await readJSON(join(DATA, "picks.json")))?.lists ?? []);
  for (const t of trades) {
    if (t.option || !(isBuy(t.type) || isSell(t.type)) || !/^[A-Z][A-Z.\-]*$/.test(t.ticker)) continue; // skip placeholder IDs like 3733Z
    if (!datesOf.has(t.ticker)) { datesOf.set(t.ticker, new Set()); copyDatesOf.set(t.ticker, new Set()); }
    datesOf.get(t.ticker).add(t.date);
    if (t.filed) copyDatesOf.get(t.ticker).add(copyDate(t.filed));
    if (t.date < earliest) earliest = t.date;
  }
  for (const [t, date] of joined) copyDatesOf.get(t)?.add(copyDate(date));
  const tickers = {}, missing = {}, history = {};
  for (const t of datesOf.keys()) {
    if (prev.tickers?.[t]) tickers[t] = prev.tickers[t];
    if (prevHistory.tickers?.[t]) history[t] = prevHistory.tickers[t];
    if (prev.missing?.[t]) missing[t] = prev.missing[t];
  }
  const lastTrade = (t) => [...datesOf.get(t)].reduce((a, b) => (b > a ? b : a), "");
  const activeFrom = addDays(today, -CONFIG.priceActiveDays);
  const must = [], stale = [];
  for (const t of datesOf.keys()) {
    if (t === RULES.benchmark) { must.unshift(t); continue; }
    if (missing[t] && missing[t] > addDays(today, -CONFIG.priceRetryMissingDays)) continue;
    const suspect = history[t] && isImplausible({ c: history[t].m }, t); // recheck it against daily prices
    if (!tickers[t] || !history[t] || suspect || lastTrade(t) >= activeFrom) must.push(t);
    else if (tickers[t].f <= addDays(today, -CONFIG.priceStaleDays)) stale.push(t);
  }
  stale.sort((a, b) => (tickers[a].f < tickers[b].f ? -1 : 1));
  const queue = [...must, ...stale.slice(0, CONFIG.priceStalePerRun)];
  log(`prices: fetching ${queue.length} of ${datesOf.size} tickers`);

  let ok = 0, throttled = 0;
  const period2 = Math.floor(Date.now() / 1000);
  const worker = async () => {
    while (queue.length && throttled < 8) {
      const t = queue.shift();
      const dates = [...datesOf.get(t)];
      const first = t === RULES.benchmark ? earliest : dates.reduce((a, b) => (b < a ? b : a));
      const period1 = Math.floor((isoToMs(first) - 5 * DAY_MS) / 1000);
      try {
        const hist = parseYahooChart(await getJSON(`${UPSTREAM.yahooChart}${encodeURIComponent(yahooSymbol(t))}?period1=${period1}&period2=${Math.max(period2, period1 + 60 * 86400)}&interval=1d&events=div%2Csplit`, { retries: 2 }));
        throttled = 0;
        const corrupt = hist && isImplausible(hist, t);
        if (corrupt) log(`  price ${t}: rejected, implausible prices`);
        if (!hist || corrupt) { delete tickers[t]; delete history[t]; missing[t] = today; continue; }
        tickers[t] = { f: today, ...thinHistory(hist, dates, t === RULES.benchmark ? Infinity : 22) };
        if (t !== RULES.benchmark) history[t] = copyHistory(hist, copyDatesOf.get(t));
        delete missing[t];
        ok++;
      } catch (err) {
        if (err.fatal) { throttled = 0; missing[t] = today; if (/404/.test(err.message)) { delete tickers[t]; delete history[t]; } } else { throttled++; log(`  price ${t}: ${err.message}`); }
      }
      await sleep(CONFIG.requestGapMs);
    }
  };
  await Promise.all(Array.from({ length: CONFIG.priceConcurrency }, worker));
  if (throttled >= 8) log("prices: source is throttling, stopping early; the rest carry over to the next run");
  if (!tickers[RULES.benchmark]) throw new Error("no benchmark prices");
  const asOf = new Date().toISOString();
  await writeJSON(path, { asOf, tickers, missing });
  await writeJSON(historyPath, { asOf, tickers: history });
  return { tickers: datesOf.size, priced: Object.keys(tickers).length, fetched: ok, unavailable: Object.keys(missing).length };
}

/* ---------- Alert feeds ---------- */
async function writeFeeds() {
  const roster = await readJSON(join(DATA, "roster.json"));
  const rows = enrich([...unpackTrades(await readJSON(join(DATA, "trades.json"))), ...unpackTrades(await readJSON(join(DATA, "archive.json")))], { index: roster ? createRosterIndex(roster) : null });
  const feeds = buildFeeds(rows, SITE_URL);
  let changed = 0;
  for (const [path, text] of feeds) {
    const file = join(ROOT, path);
    if ((await readFile(file, "utf8").catch(() => "")) === text) continue;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    changed++;
  }
  // Feeds that dropped out of the list are left in place so nobody's subscription breaks.
  return { count: feeds.size, changed };
}

/* ---------- Buy signals ---------- */
async function writeSignals() {
  const read = (f) => readJSON(join(DATA, f));
  const roster = await read("roster.json");
  const rows = enrich([...unpackTrades(await read("trades.json")), ...unpackTrades(await read("archive.json"))], { index: roster ? createRosterIndex(roster) : null });
  const today = new Date().toISOString().slice(0, 10);
  const history = (await read("history.json")).tickers, prices = (await read("prices.json")).tickers;
  const signals = buildSignals(rows, { history, prices, today });
  // Keep every list as it was published; the live record is worked out from this file.
  const log = (await read("picks.json")) ?? { lists: [] };
  const now = signals.picks.map((p) => p.ticker), last = log.lists.at(-1);
  if (now.length && last?.date !== today && last?.tickers.join() !== now.join()) {
    log.lists.push({ date: today, rule: SIGNAL_RULE, tickers: now });
    await writeJSON(join(DATA, "picks.json"), log);
  }
  signals.live = liveRecord(log.lists, { history, bench: prices[RULES.benchmark] });
  await writeJSON(join(DATA, "signals.json"), signals);
  return { picks: signals.picks.map((p) => p.ticker).join(" ") };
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

try {
  status.archive = { ok: true, ...(await ensureArchive()) };
  log(`archive: ${status.archive.count} trades (${status.archive.earlyHouse} early House, ${status.archive.capitolMembers} members from Capitol Trades)`);
} catch (err) {
  status.archive = { ok: false, error: err.message };
  log(`archive FAILED (keeping previous): ${err.message}`);
}

if (!args.has("--skip-prices")) {
  try {
    const recent = unpackTrades(await readJSON(join(DATA, "trades.json")));
    const old = unpackTrades(await readJSON(join(DATA, "archive.json")));
    status.prices = { ok: true, ...(await buildPrices([...recent, ...old])) };
    log(`prices: ${status.prices.priced}/${status.prices.tickers} tickers priced, ${status.prices.fetched} fetched now`);
  } catch (err) {
    status.prices = { ok: false, error: err.message };
    log(`prices FAILED: ${err.message}`);
  }
}

try {
  status.feeds = { ok: true, ...(await writeFeeds()) };
  log(`feeds: ${status.feeds.changed} of ${status.feeds.count} updated`);
} catch (err) {
  status.feeds = { ok: false, error: err.message };
  log(`feeds FAILED: ${err.message}`);
}

try {
  status.signals = { ok: true, ...(await writeSignals()) };
  log(`signals: ${status.signals.picks}`);
} catch (err) {
  status.signals = { ok: false, error: err.message };
  log(`signals FAILED: ${err.message}`);
}

await writeJSON(join(DATA, "meta.json"), { ...meta, lastRun: new Date().toISOString(), status });
// Fail the run (GitHub emails the owner) if anything went wrong, instead of quietly going
// stale. The workflow still commits whatever did succeed.
const failed = Object.entries(status).filter(([, v]) => !v.ok);
for (const [name, v] of failed) console.log(`::error title=${name} not updated::${v.error}`);
process.exitCode = failed.length ? 1 : 0;
