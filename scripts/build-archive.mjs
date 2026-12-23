// Builds data/archive.json: every disclosed trade with a ticker FILED before
// ARCHIVE_CUTOFF. From that date on, the daily job takes over with Capitol Trades,
// so the two never overlap. Sources:
//   Senate 2012+, House filings from April 2022: LuxAlgo/market-trackers-data (CC0),
//     parsed from the official Senate eFD and House Clerk filings
//   Earlier House filings: House Stock Watcher, via its Wayback Machine copy
import { gunzipSync } from "node:zlib";
import { normalizeHouse } from "../js/data/normalize.js";
import { normalizeOfficial, packTrades, mergeAmendments } from "../js/data/archive.js";
import { ENDPOINTS, ARCHIVE_CUTOFF } from "../js/config.js";

const RELEASES = "https://github.com/LuxAlgo/market-trackers-data/releases/download";
const SETS = [["archive-senate-efd-2012-01-01-2026-08-27", 2012], ["archive-house-clerk-2008-01-01-2026-08-30", 2015]];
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
  const rows = [...byId.values()].filter((x) => x.ticker && x.assetType !== "bond" && x.transactedAt <= x.filedAt);
  return mergeAmendments(rows)
    .map(normalizeOfficial);
}

async function earlyHouse(log) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const buf = await get(ENDPOINTS.waybackHouse, 240_000);
      if (!buf) throw new Error("not found");
      const raw = JSON.parse(buf.toString("utf8")).filter((x) => !/bond/i.test(x.asset_description || ""));
      const rows = normalizeHouse(raw).filter((t) => t.filed && t.filed < HOUSE_OFFICIAL_FROM && t.date <= t.filed);
      return rows;
    } catch (err) { log(`early House attempt ${attempt}: ${err.message}`); }
  }
  return [];
}

export async function buildArchive(log = console.log) {
  const off = await official();
  const early = await earlyHouse(log);
  const all = [...off, ...early]
    .filter((t) => t.date >= "2012-01-01" && t.ticker !== "--" && t.filed < ARCHIVE_CUTOFF)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (off.length < 20_000) throw new Error(`archive looks incomplete (${off.length})`);
  return { builtAt: new Date().toISOString(), cutoff: ARCHIVE_CUTOFF, earlyHouse: early.length, ...packTrades(all) };
}
