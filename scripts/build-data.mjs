#!/usr/bin/env node
// Daily data job (run by .github/workflows/refresh-data.yml).
//
// Fetches trades, the congressional roster and price histories server-side (no CORS,
// no public proxies) and writes same-origin snapshots into data/. Each part is
// independent: if a source fails, its previous snapshot is kept untouched.
//
//   node scripts/build-data.mjs            # everything
//   node scripts/build-data.mjs --skip-prices
//   node scripts/build-data.mjs --main-down  # drill: carry on without the main source (don't commit the result)
//
// Reuses the browser's own normalizers so the snapshot and the live path can't drift.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCapitolTrades } from "../js/data/normalize.js";
import { compactRoster, createRosterIndex } from "../js/data/roster.js";
import { parseYahooChart, thinHistory, copyHistory, copyDate, isImplausible, yahooSymbol } from "../js/data/prices.js";
import { packTrades, unpackTrades, stampAdded, dropRefiled, fullerFilings, dropDisclosedBefore, PACK_FORMAT } from "../js/data/archive.js";
import { SITE_URL, UPSTREAM, RULES, ARCHIVE_CUTOFF } from "../js/config.js";
import { isBuy, isSell, isoToMs, toISODate, addDays, DAY_MS } from "../js/lib/format.js";
import { enrich } from "../js/core/analytics.js";
import { buildSignals, firstListed, recordList, liveRecord } from "../js/core/signals.js";
import { buildFeeds } from "../js/core/feeds.js";
import { buildArchive } from "./build-archive.mjs";
import { officialSource, symbolFinder, READER } from "./official.mjs";
import { buildHoldings } from "./holdings.mjs";
import { REPO, FILES, officialFile, executiveTrades } from "./executive.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const args = new Set(process.argv.slice(2));

const CONFIG = {
  tradePagesMax: 400,        // × 100 rows; stops early once past ARCHIVE_CUTOFF
  minTradesToPublish: 50,    // refuse to overwrite a good snapshot with a near-empty one
  requestGapMs: 300,
  officialPerRun: 400,       // filings read directly in one run
  officialRetryMs: 60_000,   // wait before asking again for any that failed
  priceConcurrency: 4,
  priceActiveDays: 400,      // tickers traded this recently are repriced daily
  priceStaleDays: 7,         // the rest are repriced about weekly
  priceStalePerRun: 600,
  priceRetryMissingDays: 30  // delisted symbols are only retried monthly
};

const UA = "Mozilla/5.0 (compatible; congressional-stock-tracker/4.0; +https://github.com/leop89/Stock-Tracker)";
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

/* ---------- Trades ----------
   Main source: Capitol Trades. Filings it lacks are read from the House and Senate directly
   (scripts/official.mjs), which also keeps the site going when it is down.
   data/official.json: { checked: { filing: trades found, or -1 if scanned }, ...packed trades } */
async function mainSource() {
  if (args.has("--main-down")) throw new Error("switched off for a drill");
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
  const rows = normalizeCapitolTrades(raw).filter((t) => (t.filed || t.date) >= ARCHIVE_CUTOFF && (!t.filed || t.date <= t.filed));
  if (rows.length < CONFIG.minTradesToPublish) throw new Error(`only ${rows.length} usable trades`);
  if (!reachedCutoff) throw new Error("ran out of pages before the archive cutoff");
  const kinds = {};
  for (const r of raw) { const k = r.asset?.assetType ?? "unlabelled"; kinds[k] = (kinds[k] ?? 0) + 1; }
  log(`  asset types: ${JSON.stringify(kinds)}`);
  return rows;
}

const tradeKey = (t) => [t.ticker, t.date, t.side, t.amount].join("|");

/** Read filings `have` lacks. Returns every trade from filings read this way, now or before. */
async function officialTrades(have, { trusted, known }) {
  const path = join(DATA, "official.json");
  const stored = await readJSON(path);
  const saved = stored?.reader === READER ? stored : { checked: {} };
  const source = officialSource({ userAgent: UA, roster: await readJSON(join(DATA, "roster.json")), findSymbol: symbolFinder(known) });
  const byFiling = Map.groupBy(have, (t) => t.filing);
  const results = await Promise.allSettled([source.listHouse(ARCHIVE_CUTOFF), source.listSenate(ARCHIVE_CUTOFF)]);
  const [house, senate] = results.map((r) => r.value ?? []);
  const problems = results.filter((r) => r.status === "rejected").map((r) => r.reason.message);
  if (problems.length === 2) throw new Error(problems.join("; "));

  // Before trusting the readers, reread a few filings the main source also has.
  if (trusted) {
    let same = 0, all = 0;
    for (const list of [house, senate]) {
      const sample = list.filter((f) => !f.scanned && byFiling.has(f.code)).sort((a, b) => (a.filed < b.filed ? 1 : -1)).slice(0, 4);
      for (const f of sample) {
        let mine;
        try { mine = ((await source.read(f)) ?? []).map(tradeKey); }
        catch (err) { log(`  couldn't reread ${f.code}: ${err.message}`); break; } // refused: don't keep asking that site
        for (const t of byFiling.get(f.code)) { const i = mine.indexOf(tradeKey(t)); all++; if (i !== -1) { same++; mine.splice(i, 1); } }
      }
    }
    log(`  official readers agree on ${same} of ${all} trades`);
    if (!all) throw new Error("no official filing could be reread to check the readers");
    if (all >= 10 && same / all < 0.7) throw new Error(`the official filings no longer read correctly (${same} of ${all} trades match)`);
  }

  const checked = saved.checked;
  const trades = unpackTrades(saved);
  // The main source cuts off trades around three years old, so filings that reach back that far are read too.
  const cutShort = (code) => byFiling.get(code).some((t) => t.delayDays > 1000);
  const missing = [...house, ...senate].filter((f) => (!byFiling.has(f.code) || cutShort(f.code)) && checked[f.code] === undefined).sort((a, b) => (a.filed < b.filed ? 1 : -1));
  let added = 0;
  /** Read each filing; returns the ones that couldn't be read. Stops after five in a row. */
  const readAll = async (filings) => {
    const failed = [];
    let inARow = 0;
    for (const f of filings) {
      if (f.scanned) { checked[f.code] = -1; continue; }
      if (inARow >= 5) { failed.push(f); continue; }
      try {
        const found = await source.read(f);
        inARow = 0;
        checked[f.code] = found ? found.length : -1;
        if (found?.length) { trades.push(...found); added += found.length; log(`  added ${f.member} ${f.filed}: ${found.length} trades (${f.code})`); }
      } catch (err) { inARow++; failed.push(f); log(`  ${f.code}: ${err.message}`); }
    }
    return failed;
  };
  let failed = await readAll(missing.slice(0, CONFIG.officialPerRun));
  if (failed.length) { await sleep(CONFIG.officialRetryMs); failed = await readAll(failed); } // the Senate site sometimes refuses one
  if (problems.length || failed.length) log(`  official filings: ${problems.join("; ")} ${failed.length} left for the next run`);
  await writeJSON(path, { reader: READER, checked, ...packTrades(trades) });
  log(`official filings: ${house.length} House and ${senate.length} Senate since ${ARCHIVE_CUTOFF}, ${missing.length} not in the main source, ${added} trades added`);
  return trades;
}

/** Use the name and sector the site already has for a stock, so one company isn't spelled two ways. */
function borrowNames(rows, known) {
  const best = new Map();
  for (const t of known) if (t.company && !best.has(t.ticker)) best.set(t.ticker, t);
  for (const t of rows) { const k = best.get(t.ticker); if (k) { t.company = k.company; t.sector ||= k.sector; } }
}

async function buildTrades() {
  const prev = await readJSON(join(DATA, "trades.json"));
  const before = unpackTrades(prev), archive = unpackTrades(await readJSON(join(DATA, "archive.json")));
  const index = createRosterIndex(await readJSON(join(DATA, "roster.json")));
  const memberKey = (t) => index.find(t.member, t.chamber)?.b ?? t.member;
  let main, mainError = null;
  try { main = await mainSource(); } catch (err) { mainError = err; main = before; log(`main source FAILED: ${err.message}`); }

  let extra;
  try { extra = await officialTrades(main, { trusted: !mainError, known: main.concat(archive) }); status.official = { ok: true, trades: extra.length }; }
  catch (err) {
    status.official = { ok: false, error: err.message };
    if (mainError) throw new Error(`${mainError.message}; backup: ${err.message}`, { cause: err });
    extra = unpackTrades(await readJSON(join(DATA, "official.json"))); // what earlier runs found still stands
  }
  if (mainError) status.capitol = { ok: false, error: mainError.message };

  ({ main, direct: extra } = fullerFilings(main, extra));
  borrowNames(extra, main.concat(archive));
  const combined = dropRefiled(main.concat(extra), memberKey);
  const rows = dropDisclosedBefore(combined, archive, memberKey);
  log(`trades: ${main.length} from the main source, ${extra.length} read from filings, ${combined.length - rows.length} already disclosed in the archive`);
  if (prev?.cutoff === ARCHIVE_CUTOFF && rows.length < prev.count * 0.8) throw new Error(`${rows.length} trades, down from ${prev.count}`);
  const now = new Date().toISOString();
  stampAdded(rows, before, now);
  log(`trades: ${rows.filter((t) => t.filing).length} of ${rows.length} link to a filing, ${rows.filter((t) => t.added === now).length} new since the last run`);
  await writeJSON(join(DATA, "trades.json"), { generatedAt: now, source: mainError ? "official filings" : "capitoltrades.com and official filings", ...(mainError ? { backup: true } : {}), cutoff: ARCHIVE_CUTOFF, count: rows.length, ...packTrades(rows) });
  return rows;
}

/* ---------- Executive branch ---------- */
async function buildExecutive() {
  const path = join(DATA, "executive.json");
  const prev = await readJSON(path);
  const load = async (file, etag) => {
    const ask = () => fetch(REPO + file, { headers: { "User-Agent": UA, ...(etag ? { "If-None-Match": etag } : {}) }, signal: AbortSignal.timeout(120_000) });
    let res = await ask().catch(() => null);
    for (const wait of [15_000, 60_000]) { // short outages happen; a refusal (4xx) is final
      if (res && res.status < 500) break;
      log(`  ${file}: ${res ? `HTTP ${res.status}` : "no answer"}, trying again in ${wait / 1000} s`);
      await sleep(wait);
      res = await ask().catch(() => null);
    }
    if (!res) throw new Error(`no answer for ${file}`);
    if (res.status === 304) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} ${file}`);
    return { json: await res.json(), etag: res.headers.get("etag") ?? "" };
  };
  const data = await load(FILES.trades, prev?.format === PACK_FORMAT ? prev.etag : "");
  if (!data) return { count: prev.rows.length, unchanged: true };
  const symbols = await load(FILES.symbols);
  const filedOn = new Map();
  for (const o of data.json.officials) {
    const { json } = await load(officialFile(o.slug));
    o.party = json.party;
    for (const f of json.sourceFilings ?? []) filedOn.set(f.url, toISODate(f.date));
  }
  const { people, trades, skipped } = executiveTrades(data.json, symbols.json, filedOn);
  borrowNames(trades, unpackTrades(await readJSON(join(DATA, "trades.json"))).concat(unpackTrades(await readJSON(join(DATA, "archive.json")))));
  if (trades.length < 5000 || (prev && trades.length < prev.rows.length * 0.9)) throw new Error(`only ${trades.length} trades${prev ? `, down from ${prev.rows.length}` : ""}`);
  stampAdded(trades, unpackTrades(prev), new Date().toISOString());
  await writeJSON(path, { generatedAt: new Date().toISOString(), source: "Open Cabinet (MIT), from OGE filings", etag: data.etag, people, ...packTrades(trades) });
  log(`executive: skipped ${JSON.stringify(skipped)}`);
  return { count: trades.length, people: Object.keys(people).length };
}

/** Every trade on the site. */
async function allTrades() {
  return (await Promise.all(["trades.json", "archive.json", "executive.json"].map((f) => readJSON(join(DATA, f))))).flatMap(unpackTrades);
}
const enriched = async () => { const roster = await readJSON(join(DATA, "roster.json")); return enrich(await allTrades(), { index: roster ? createRosterIndex(roster) : null }); };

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
/** Which days each ticker needs a price for: when it was traded, and when that became public. */
async function priceDays(trades) {
  const traded = new Map([[RULES.benchmark, new Set()]]), copied = new Map([[RULES.benchmark, new Set()]]);
  for (const t of trades) {
    if (t.option || !(isBuy(t.type) || isSell(t.type)) || !/^[A-Z][A-Z.-]*$/.test(t.ticker)) continue; // skip placeholder IDs like 3733Z
    if (!traded.has(t.ticker)) { traded.set(t.ticker, new Set()); copied.set(t.ticker, new Set()); }
    traded.get(t.ticker).add(t.date);
    if (t.filed) copied.get(t.ticker).add(copyDate(t.filed));
  }
  // The live record needs the price on the day after each stock joined the top 5.
  const joined = firstListed((await readJSON(join(DATA, "picks.json")))?.lists ?? []);
  for (const [t, date] of joined) copied.get(t)?.add(copyDate(date));
  return { traded, copied };
}

/** Tickers to fetch today: new and recently traded ones, then the longest-waiting of the rest. */
function priceQueue(traded, { tickers, history, missing }, today) {
  const newest = (t) => [...traded.get(t)].reduce((a, b) => (b > a ? b : a), "");
  const activeFrom = addDays(today, -CONFIG.priceActiveDays), retryFrom = addDays(today, -CONFIG.priceRetryMissingDays), staleTo = addDays(today, -CONFIG.priceStaleDays);
  const must = [RULES.benchmark], stale = [];
  for (const t of traded.keys()) {
    if (t === RULES.benchmark || missing[t] > retryFrom) continue;
    const suspect = history[t] && isImplausible({ c: history[t].m }, t); // recheck it against daily prices
    if (!tickers[t] || !history[t] || suspect || newest(t) >= activeFrom) must.push(t);
    else if (tickers[t].f <= staleTo) stale.push(t);
  }
  stale.sort((a, b) => (tickers[a].f < tickers[b].f ? -1 : 1));
  return [...must, ...stale.slice(0, CONFIG.priceStalePerRun)];
}

/** Daily closes from the first of `dates` to now; null if the source has none that make sense. */
async function fetchCloses(t, dates) {
  const first = [...dates].reduce((a, b) => (b < a ? b : a));
  const from = Math.floor((isoToMs(first) - 5 * DAY_MS) / 1000), to = Math.max(Math.floor(Date.now() / 1000), from + 60 * 86400);
  const hist = parseYahooChart(await getJSON(`${UPSTREAM.yahooChart}${encodeURIComponent(yahooSymbol(t))}?period1=${from}&period2=${to}&interval=1d&events=div%2Csplit`));
  if (hist && isImplausible(hist, t)) { log(`  price ${t}: rejected, implausible prices`); return null; }
  return hist;
}

async function buildPrices(trades) {
  const path = join(DATA, "prices.json"), historyPath = join(DATA, "history.json");
  const prev = (await readJSON(path)) ?? {}, prevHistory = (await readJSON(historyPath)) ?? {};
  const today = new Date().toISOString().slice(0, 10);
  const { traded, copied } = await priceDays(trades);
  const keep = (from) => Object.fromEntries([...traded.keys()].filter((t) => from?.[t]).map((t) => [t, from[t]]));
  const saved = { tickers: keep(prev.tickers), history: keep(prevHistory.tickers), missing: keep(prev.missing) };
  const { tickers, history, missing } = saved;
  const queue = priceQueue(traded, saved, today);
  const everyDay = new Set([...traded.values()].flatMap((days) => [...days])); // the benchmark is compared with every trade
  log(`prices: fetching ${queue.length} of ${traded.size} tickers`);

  let fetched = 0, throttled = 0;
  const giveUp = (t) => { delete tickers[t]; delete history[t]; missing[t] = today; };
  const worker = async () => {
    while (queue.length && throttled < 8) {
      const t = queue.shift(), isBench = t === RULES.benchmark, dates = isBench ? everyDay : traded.get(t);
      try {
        const hist = await fetchCloses(t, dates);
        throttled = 0;
        if (hist) {
          tickers[t] = { f: today, ...thinHistory(hist, [...dates], isBench ? Infinity : 22) };
          if (!isBench) history[t] = copyHistory(hist, copied.get(t));
          delete missing[t];
          fetched++;
        } else giveUp(t);
      } catch (err) {
        if (!err.fatal) { throttled++; log(`  price ${t}: ${err.message}`); }
        else { throttled = 0; if (/404/.test(err.message)) giveUp(t); else missing[t] = today; }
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
  return { tickers: traded.size, priced: Object.keys(tickers).length, fetched, unavailable: Object.keys(missing).length };
}

/* ---------- Alert feeds ---------- */
async function writeFeeds() {
  const rows = await enriched();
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
  const rows = (await enriched()).filter((t) => t.chamber !== "Executive"); // the list is about Congress
  const today = new Date().toISOString().slice(0, 10);
  const history = (await read("history.json")).tickers, prices = (await read("prices.json")).tickers;
  const signals = buildSignals(rows, { history, prices, today });
  // Keep every list as it was published; the live record is worked out from this file.
  const log = (await read("picks.json")) ?? { lists: [] };
  if (recordList(log, signals.picks.map((p) => p.ticker), new Date().toISOString())) await writeJSON(join(DATA, "picks.json"), log);
  signals.live = liveRecord(log.lists, { history, bench: prices[RULES.benchmark] });
  await writeJSON(join(DATA, "signals.json"), signals);
  return { picks: signals.picks.map((p) => p.ticker).join(" ") };
}

/* ---------- Main ---------- */
const meta = (await readJSON(join(DATA, "meta.json"))) ?? {};
const status = {};

/** Run one part; if it fails, its previous snapshot stays and the others carry on. */
async function step(name, run) {
  try {
    status[name] = { ok: true, ...(await run()) };
    log(`${name}: ${JSON.stringify(status[name])}`);
  } catch (err) {
    status[name] = { ok: false, error: err.message };
    log(`${name} FAILED (keeping the previous snapshot): ${err.message}`);
  }
}

await step("roster", async () => ({ count: (await buildRoster()).legs.length })); // first: trades are matched to it
await step("archive", ensureArchive);
await step("trades", async () => ({ count: (await buildTrades()).length }));
await step("executive", buildExecutive);
if (!args.has("--skip-prices")) await step("prices", async () => buildPrices(await allTrades()));
await step("holdings", async () => {
  const json = await buildHoldings({ known: await allTrades(), userAgent: UA, log }), old = await readJSON(join(DATA, "holdings.json"));
  for (const place of ["WA", "SF"]) { // a sudden drop is a problem with the source or this reader, not real news
    const [now, was] = [json, old].map((j) => j?.people.filter((p) => p.place === place).length ?? 0);
    if (!now || now < was * 0.6) throw new Error(`${place}: only ${now} officials, down from ${was}`);
  }
  await writeJSON(join(DATA, "holdings.json"), json);
  return { count: json.people.length };
});
await step("feeds", writeFeeds);
await step("signals", writeSignals);

await writeJSON(join(DATA, "meta.json"), { ...meta, lastRun: new Date().toISOString(), status });
// Fail the run (GitHub emails the owner) if anything went wrong, instead of quietly going
// stale. The workflow still commits whatever did succeed.
const failed = Object.entries(status).filter(([, v]) => !v.ok);
for (const [name, v] of failed) console.log(`::error title=${name} not updated::${v.error}`);
process.exitCode = failed.length ? 1 : 0;
