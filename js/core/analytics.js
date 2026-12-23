// Pure analytics over Trade records. No DOM, no network: everything here is covered
// by tests/analytics.test.mjs.
import { RULES } from "../config.js";
import { isBuy, isSell, isoToMs, addDays, DAY_MS } from "../lib/format.js";
import { tradeAreas } from "../data/areas.js";
import { displayName } from "../data/roster.js";

/**
 * @typedef {import("../data/normalize.js").Trade & {
 *   id:number, party:string, late:boolean, overlap:{name:string,areas:string[]}[], z:number
 * }} Row
 */

/**
 * Attach derived fields: party, late flag, committee overlap and size z-score.
 * The z-score is computed on log10(amount) across the whole dataset: disclosure
 * amounts are bucketed and heavy-tailed, so raw-dollar z-scores only ever flag $1M+.
 * @returns {Row[]}
 */
export function enrich(trades, { index = null, partyFallback = {} } = {}) {
  const logs = trades.filter((t) => t.amount > 0).map((t) => Math.log10(t.amount));
  const mean = logs.length ? logs.reduce((s, v) => s + v, 0) / logs.length : 0;
  const sd = logs.length ? Math.sqrt(logs.reduce((s, v) => s + (v - mean) ** 2, 0) / logs.length) || 1 : 1;

  const newest = latestDate(trades);
  const overlapFrom = newest ? addDays(newest, -RULES.overlapMaxAgeDays) : "";

  return trades.map((t, id) => {
    const leg = index?.find(t.member, t.chamber) ?? null;
    const party = t.partyDirect !== "N/A" ? t.partyDirect : leg && leg.p !== "N/A" ? leg.p : partyFallback[t.member] ?? "N/A";
    let overlap = [];
    if (leg && t.date >= overlapFrom) {
      const areas = tradeAreas(t);
      if (areas.length) {
        for (const c of index.committees(leg)) {
          const hit = c.areas.filter((a) => areas.includes(a));
          if (hit.length) overlap.push({ name: c.name, areas: hit });
        }
      }
    }
    return {
      ...t,
      member: leg ? displayName(leg) : t.member, // merges name variants across sources
      id,
      party,
      late: typeof t.delayDays === "number" && t.delayDays > RULES.lateFilingDays,
      overlap,
      z: t.amount > 0 ? (Math.log10(t.amount) - mean) / sd : 0
    };
  });
}

export function latestDate(rows) {
  let max = "";
  for (const r of rows) if (r.date > max) max = r.date;
  return max;
}

export function summarize(rows) {
  const members = new Set();
  const delays = [];
  let known = 0, late = 0, overlap = 0, buys = 0, sells = 0, buyVol = 0, sellVol = 0, first = "", last = "";
  for (const r of rows) {
    members.add(r.member);
    if (typeof r.delayDays === "number") { known++; delays.push(r.delayDays); if (r.late) late++; }
    if (r.overlap?.length) overlap++;
    if (isBuy(r.type)) { buys++; buyVol += r.amount; } else if (isSell(r.type)) { sells++; sellVol += r.amount; }
    if (r.date && (!first || r.date < first)) first = r.date;
    if (r.date > last) last = r.date;
  }
  delays.sort((a, b) => a - b);
  return {
    count: rows.length, members: members.size, known, late,
    lateShare: known ? late / known : null,
    medianDelay: known ? delays[known >> 1] : null,
    overlap, buys, sells, buyVol, sellVol, volume: buyVol + sellVol, first, last
  };
}

/** Most-traded tickers by estimated dollar volume. */
export function topTickers(rows, limit = 20) {
  const map = new Map();
  for (const r of rows) {
    let h = map.get(r.ticker);
    if (!h) map.set(r.ticker, (h = { ticker: r.ticker, company: r.company, members: new Set(), buys: 0, sells: 0, buyVol: 0, sellVol: 0, volume: 0, last: "" }));
    h.members.add(r.member);
    if (!h.company && r.company) h.company = r.company;
    if (isBuy(r.type)) { h.buys++; h.buyVol += r.amount; } else if (isSell(r.type)) { h.sells++; h.sellVol += r.amount; }
    h.volume += r.amount;
    if (r.date > h.last) h.last = r.date;
  }
  return [...map.values()]
    .sort((a, b) => b.volume - a.volume)
    .slice(0, limit)
    .map((h, i) => ({ ...h, rank: i + 1, memberCount: h.members.size, net: h.buyVol - h.sellVol }));
}

/** Buy/sell volume per calendar month for the `months` months ending at anchorISO. */
export function monthly(rows, anchorISO, months = 24) {
  if (!anchorISO) return [];
  const [ay, am] = anchorISO.split("-").map(Number);
  const out = [];
  const index = new Map();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(ay, am - 1 - i, 1));
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    index.set(ym, out.length);
    out.push({ ym, buy: 0, sell: 0, nBuy: 0, nSell: 0 });
  }
  for (const r of rows) {
    const i = index.get(r.date.slice(0, 7));
    if (i === undefined) continue;
    if (isBuy(r.type)) { out[i].buy += r.amount; out[i].nBuy++; } else if (isSell(r.type)) { out[i].sell += r.amount; out[i].nSell++; }
  }
  return out;
}

export function byParty(rows) {
  const groups = { D: null, R: null, I: null, "N/A": null };
  for (const k of Object.keys(groups)) groups[k] = { party: k, buy: 0, sell: 0, n: 0, members: new Set() };
  for (const r of rows) {
    const g = groups[r.party] ?? groups["N/A"];
    g.n++;
    g.members.add(r.member);
    if (isBuy(r.type)) g.buy += r.amount; else if (isSell(r.type)) g.sell += r.amount;
  }
  return Object.values(groups).filter((g) => g.n > 0).map((g) => ({ ...g, memberCount: g.members.size }));
}

/** Tickers bought by several members within the window ending at anchorISO. */
export function consensusBuys(rows, anchorISO, windowDays = RULES.consensusWindowDays, minMembers = RULES.consensusMinMembers) {
  if (!anchorISO) return [];
  const from = addDays(anchorISO, -windowDays);
  const map = new Map();
  for (const r of rows) {
    if (!isBuy(r.type) || r.date < from || r.date > anchorISO) continue;
    let c = map.get(r.ticker);
    if (!c) map.set(r.ticker, (c = { ticker: r.ticker, company: r.company, members: new Set(), volume: 0, last: "" }));
    c.members.add(r.member);
    c.volume += r.amount;
    if (r.date > c.last) c.last = r.date;
  }
  return [...map.values()]
    .filter((c) => c.members.size >= minMembers)
    .sort((a, b) => b.members.size - a.members.size || b.volume - a.volume)
    .map((c) => ({ ...c, memberCount: c.members.size, memberList: [...c.members] }));
}

export function tickerStats(rows, ticker) {
  const s = { ticker, company: "", filings: 0, buys: 0, sells: 0, members: new Set(), volume: 0, last: "" };
  for (const r of rows) {
    if (r.ticker !== ticker) continue;
    s.filings++;
    if (!s.company && r.company) s.company = r.company;
    s.members.add(r.member);
    s.volume += r.amount;
    if (isBuy(r.type)) s.buys++; else if (isSell(r.type)) s.sells++;
    if (r.date > s.last) s.last = r.date;
  }
  return { ...s, memberCount: s.members.size };
}

export function memberYears(rows) {
  const years = new Map();
  for (const r of rows) {
    const y = r.date.slice(0, 4);
    if (!years.has(y)) years.set(y, { year: y, buy: 0, sell: 0 });
    const g = years.get(y);
    if (isBuy(r.type)) g.buy += r.amount; else if (isSell(r.type)) g.sell += r.amount;
  }
  return [...years.values()].sort((a, b) => (a.year < b.year ? 1 : -1));
}

export function memberTopTickers(rows, limit = 8) {
  const map = new Map();
  for (const r of rows) {
    const t = map.get(r.ticker) ?? { ticker: r.ticker, volume: 0, n: 0 };
    t.volume += r.amount; t.n++;
    map.set(r.ticker, t);
  }
  return [...map.values()].sort((a, b) => b.volume - a.volume).slice(0, limit);
}

/* ---------- Performance ---------- */

/** Close on the first trading day on/after iso. null if the series starts >10 days later. */
export function closeOnOrAfter(hist, iso) {
  if (!hist?.t?.length) return null;
  const day = Math.floor(isoToMs(iso) / DAY_MS);
  let lo = 0, hi = hist.t.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hist.t[mid] >= day) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  if (ans === -1 || hist.t[ans] - day > 10) return null;
  return hist.c[ans];
}

/** Last close on or before a day number. */
function closeAt(hist, day) {
  let i = hist.t.length - 1;
  while (i > 0 && hist.t[i] > day) i--;
  return hist.c[i];
}

/**
 * Stock return from the trade date to its latest close, vs the benchmark over exactly
 * the same days (so a stock that stopped trading isn't compared with today's S&P).
 * edge: for buys, stock minus benchmark; for sells, benchmark minus stock
 * (a sale "wins" if the stock lagged afterwards).
 */
export function tradePerformance(trade, hist, bench) {
  if (!hist || !bench) return null;
  const p0 = closeOnOrAfter(hist, trade.date);
  const b0 = closeOnOrAfter(bench, trade.date);
  if (!p0 || !b0) return null;
  const ret = hist.c[hist.c.length - 1] / p0 - 1;
  const benchRet = closeAt(bench, hist.t[hist.t.length - 1]) / b0 - 1;
  return { ret, bench: benchRet, edge: isSell(trade.type) ? benchRet - ret : ret - benchRet };
}

/** Aggregate per-buy performance into a member leaderboard. */
export function buildLeaderboard(entries, minBuys = RULES.leaderboardMinBuys) {
  const byMember = new Map();
  for (const { row, perf } of entries) {
    if (!perf) continue;
    let m = byMember.get(row.member);
    if (!m) byMember.set(row.member, (m = { member: row.member, party: row.party, chamber: row.chamber, rets: [], benches: [], wins: 0 }));
    m.rets.push(perf.ret); m.benches.push(perf.bench);
    if (perf.edge > 0) m.wins++;
  }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return [...byMember.values()]
    .filter((m) => m.rets.length >= minBuys)
    .map((m) => ({
      member: m.member, party: m.party, chamber: m.chamber, n: m.rets.length,
      avgRet: avg(m.rets), avgBench: avg(m.benches), excess: avg(m.rets) - avg(m.benches), beatRate: m.wins / m.rets.length
    }))
    .sort((a, b) => b.excess - a.excess)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/* ---------- Sorting ---------- */

export function sortRows(rows, { key, dir }, accessors = {}) {
  const get = accessors[key] ?? ((r) => r[key]);
  const norm = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : typeof v === "string" ? v.toLowerCase() : v);
  return rows.slice().sort((a, b) => {
    const va = norm(get(a)), vb = norm(get(b));
    if (va === vb) return 0;
    if (va === null) return 1; // nulls always last
    if (vb === null) return -1;
    return (va < vb ? -1 : 1) * dir;
  });
}
