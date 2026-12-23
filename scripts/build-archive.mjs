// Builds data/archive.json: every disclosed trade with a ticker FILED before
// ARCHIVE_CUTOFF. From that date on, the daily job takes over with Capitol Trades,
// so the two never overlap. Sources, split by filing date (all pinned):
//   Senate 2012+ and House from Apr 2022: LuxAlgo/market-trackers-data (CC0)
//   House 2020 - Apr 2022: House Stock Watcher, via a public copy
//     (92% of rows match the official set exactly where they overlap)
//   About the last 3 years: also Capitol Trades, which covers filings scanned from paper
//     (Ro Khanna's, for one) that parsers can't read. Neither source is complete, so each
//     member-month uses whichever lists more trades
//   House before 2020: TattooedHead/house-stock-watcher-data
//     (rows are 97-99% accurate, but roughly half the trades are missing, and its
//     disclosure dates are unreliable, so those come from the House Clerk's own index)
import { gunzipSync } from "node:zlib";
import { toISODate } from "../js/lib/format.js";
import { normalizeCapitolTrades } from "../js/data/normalize.js";
import { houseFilingDates } from "./house-index.mjs";
import { createRosterIndex } from "../js/data/roster.js";
import { normalizeOfficial, packTrades, mergeAmendments, fullerOf, dropRefiled } from "../js/data/archive.js";
import { UPSTREAM, ARCHIVE_CUTOFF } from "../js/config.js";

const RELEASES = "https://github.com/LuxAlgo/market-trackers-data/releases/download";
const SETS = [["archive-senate-efd-2012-01-01-2026-08-27", 2012], ["archive-house-clerk-2008-01-01-2026-08-30", 2015]];
const HOUSE_2020 = "https://raw.githubusercontent.com/noodleslove/House-of-Representative-Analysis-I/01e06030d189b8e522b89e4359f278abe3e2bd6b/data/all_transactions.csv";
const HOUSE_2014 = "https://raw.githubusercontent.com/TattooedHead/house-stock-watcher-data/35d6a6bbeec6b8e1a830a246689438c1b844c572/data/all_transactions.json";
const HOUSE_OFFICIAL_FROM = "2022-04-08"; // first House filing in the official set

async function get(url, ms) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function official() {
  const byId = new Map();
  for (const [tag, from] of SETS) {
    for (let y = from; y <= 2026; y++) {
      const buf = await get(`${RELEASES}/${tag}/snapshot-${y}.json.gz`, 60_000);
      if (buf) for (const x of JSON.parse(gunzipSync(buf).toString("utf8"))) byId.set(x.id, x);
    }
  }
  return [...byId.values()].filter((x) => x.assetType !== "bond");
}

function parseCSV(text) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else if (ch === '"') quoted = false;
      else row[row.length - 1] += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push("");
    else if (ch === "\n") rows.push([""]);
    else if (ch !== "\r") row[row.length - 1] += ch;
  }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const BUCKETS = new Set([1, 1001, 15001, 50001, 100001, 250001, 500001, 1000001, 5000001, 25000001, 50000001, 1000000]);

/** Reshape a Stock Watcher row to match the official set. */
function watcherRow(x, docId, docUrl) {
  const [min, max] = (String(x.amount).replace(/,/g, "").match(/\d+/g) ?? []).map(Number);
  const type = String(x.type).toLowerCase();
  return {
    docId, provenance: { sourceUrl: docUrl }, chamber: "house", member: { name: x.representative }, owner: String(x.owner).toLowerCase(), assetType: "stock",
    ticker: x.ticker === "--" ? "" : x.ticker, assetDescription: x.asset_description,
    side: type.includes("purchase") ? "buy" : type.includes("sale") ? "sell" : "exchange",
    transactedAt: toISODate(x.transaction_date), filedAt: toISODate(x.disclosure_date),
    amountRange: { min, max }, clean: BUCKETS.has(min) // a few amounts were misread from the PDFs
  };
}

async function earlyHouse(log) {
  const csv = await get(HOUSE_2020, 60_000);
  const json = await get(HOUSE_2014, 60_000);
  if (!csv || !json) throw new Error("early House data not found");
  const dates = await houseFilingDates(get, log);
  const stats = { confirmed: 0, corrected: 0, unknown: 0 };
  /** Use the Clerk's filing date. Without one, keep the source's only if it can be `trusted`. */
  const dated = (x, trusted) => {
    const real = dates.get(String(x.provenance.sourceUrl ?? "").match(/(\d+)\.pdf$/i)?.[1]);
    if (real) { stats.confirmed++; if (real !== x.filedAt) stats.corrected++; return { ...x, filedAt: real }; }
    if (trusted) return x;
    stats.unknown++;
    return { ...x, filedAt: "" };
  };
  const linkYear = (x) => String(x.provenance.sourceUrl ?? "").match(/\/(\d{4})\/\d+\.pdf$/i)?.[1] ?? "";
  const from2020 = parseCSV(csv.toString("utf8"))
    .filter((x) => !/\b(bond|treasury|t-bill|notes?)\b/i.test(x.asset_description))
    .map((x) => dated(watcherRow(x, x.ptr_link, x.ptr_link), true)).filter((x) => x.filedAt >= "2020-01-01" && x.filedAt < HOUSE_OFFICIAL_FROM);
  const before = JSON.parse(json.toString("utf8")).map((x) => watcherRow(x, x.filing_id, x.source_url))
    .filter((x) => linkYear(x) < "2021").map((x) => dated(x, false)).filter((x) => (x.filedAt || linkYear(x)) < "2020");
  log(`House filing dates before Apr 2022: ${JSON.stringify(stats)}`);
  return [...from2020, ...before].filter((x) => x.clean);
}

const usable = (x) => x.ticker && x.transactedAt && x.filedAt && x.transactedAt <= x.filedAt;

/**
 * One-time import of Capitol Trades history, member by member (its unfiltered listing
 * stops after about 10,000 rows). Returns Map(bioguide → Trade[]).
 */
async function capitolHistory(getJSON, log) {
  const page = async (query, n) => {
    await new Promise((r) => setTimeout(r, 300));
    return getJSON(`${UPSTREAM.capitolTrades}?page=${n}&pageSize=100${query}`);
  };
  const seen = new Map();
  for (let n = 1; n <= 100; n++) {
    const rows = (await page("", n).catch(() => null))?.data ?? [];
    if (!rows.length) break;
    for (const r of rows) if (r._politicianId) seen.set(r._politicianId, (seen.get(r._politicianId) ?? 0) + 1);
  }
  const out = new Map();
  for (const id of [...seen.keys()].sort((a, b) => seen.get(b) - seen.get(a))) {
    const raw = [];
    let total = 0;
    try {
      for (let n = 1; n <= 100; n++) {
        const json = await page(`&politician=${encodeURIComponent(id)}`, n);
        const rows = json?.data ?? [];
        if (rows.some((r) => r._politicianId !== id)) throw new Error("the member filter isn't honored");
        total = json?.meta?.paging?.totalItems ?? total;
        raw.push(...rows);
        if (rows.length < 100) break;
      }
    } catch (err) {
      log(`  ${id}: ${err.message}`);
      if (/filter/.test(err.message)) return new Map(); // nothing here can be trusted
      continue;
    }
    if (raw.length < total) log(`  ${id}: got ${raw.length} of ${total}`);
    out.set(id, normalizeCapitolTrades(raw).filter((t) => t.filed && t.date <= t.filed && t.filed < ARCHIVE_CUTOFF));
  }
  log(`Capitol Trades history: ${out.size} members, ${[...out.values()].flat().length} trades`);
  return out;
}

export async function buildArchive({ log = console.log, getJSON = null, roster = null } = {}) {
  const off = (await official()).filter(usable);
  const early = (await earlyHouse(log)).filter(usable);
  const capitol = getJSON && roster ? await capitolHistory(getJSON, log) : null;
  const index = roster ? createRosterIndex(roster) : null;
  const memberKey = (t) => index?.find(t.member, t.chamber)?.b ?? t.member;
  const parsed = mergeAmendments([...off, ...early]).map(normalizeOfficial);
  const merged = capitol?.size ? fullerOf(parsed, dropRefiled([...capitol.values()].flat(), memberKey), memberKey) : parsed;
  const all = dropRefiled(merged, memberKey)
    .filter((t) => t.date >= "2012-01-01" && t.ticker !== "--" && t.filed < ARCHIVE_CUTOFF)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  log(`trades reported in more than one filing: ${merged.length - dropRefiled(merged, memberKey).length} dropped`);
  log(`archive sources: ${off.length} official, ${early.length} early House, ${all.length} after merging amendments`);
  if (off.length < 20_000) throw new Error(`archive looks incomplete (${off.length})`);
  return { builtAt: new Date().toISOString(), cutoff: ARCHIVE_CUTOFF, earlyHouse: early.length, ...(capitol ? { capitolMembers: capitol.size } : {}), ...packTrades(all) };
}
