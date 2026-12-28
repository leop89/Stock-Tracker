// Values worked out from state and data, each remembered until its inputs change.
import { RULES, UI } from "../config.js";
import { buildLeaderboard, byParty, latestDate, median, monthly, sortRows, summarize, topTickers, tradePerformance } from "../core/analytics.js";
import { copyLots, copyRanking, copyTimeline, copyTotals, indexSales } from "../core/copycat.js";
import { byIndustry, byState, compareMembers, headlines, marketMap, partyFavorites, searchIndex, slowest } from "../core/explore.js";
import { feedTickers, groupDisclosures } from "../core/feeds.js";
import { applyFilters } from "../core/filters.js";
import { stockMembers } from "../core/stock.js";
import { AREA_LABELS } from "../data/areas.js";
import { STATES, stateName } from "../data/states.js";
import { mostHeld, selectPeople, sortPeople } from "../core/holdings.js";
import * as desk from "../core/desk.js";
import { memoize } from "../lib/store.js";
import { data, following, lastSeen, store, watchlist } from "./state.js";

export const perfCache = new Map(); // "ticker|date|side" → {ret, bench, edge} | null

/** Performance of one trade: undefined while prices load, null if it can't be priced. */
export function perfFor(r) {
  if (store.get().priceStatus !== "ready") return store.get().priceStatus === "error" ? null : undefined;
  if (r.option) return null;
  const key = `${r.ticker}|${r.date}|${r.side}`;
  let p = perfCache.get(key);
  if (p === undefined) perfCache.set(key, (p = tradePerformance(r, data.prices[r.ticker], data.prices[RULES.benchmark])));
  return p;
}

let lastFiltered = null;
const selectFiltered = memoize((rowsVersion, filters, watchVersion) => {
  const next = applyFilters(data.rows, filters, { anchor: data.anchor, watchlist, following });
  // Starring a ticker only changes the count on the Watchlist chip. Keep the same array so
  // everything memoized on it stays valid.
  if (!filters.watch && lastFiltered?.filters === filters && lastFiltered.rowsVersion === rowsVersion) next.rows = lastFiltered.rows;
  lastFiltered = { rowsVersion, filters, rows: next.rows };
  return next;
});

export const selectSummary = memoize(summarize);

/** Chart the whole selected span, within limits. */
function chartMonths(rows, anchor) {
  if (!anchor) return UI.chartMinMonths;
  let first = anchor;
  for (const r of rows) if (r.date < first) first = r.date;
  const span = (+anchor.slice(0, 4) - +first.slice(0, 4)) * 12 + (+anchor.slice(5, 7) - +first.slice(5, 7)) + 1;
  return Math.min(UI.chartMaxMonths, Math.max(UI.chartMinMonths, span));
}

export const selectOverview = memoize((rows) => {
  const anchor = latestDate(rows);
  return {
    anchor,
    monthly: monthly(rows, anchor, chartMonths(rows, anchor)),
    parties: byParty(rows),
    top: topTickers(rows, 20)
  };
});

const selectTrades = memoize((rows, side, outliers, sort, priceStatus) => {
  const want = { buy: 1, sell: -1 }[side];
  const list = want || outliers ? rows.filter((r) => (!want || r.side === want) && (!outliers || r.z >= RULES.outlierZ)) : rows;
  return sortRows(list, sort, { perf: (r) => perfFor(r)?.edge ?? null });
});

export const selectLatest = memoize((rows) => groupDisclosures(rows));
export const isNew = (g) => !!lastSeen && g.added > lastSeen;
export const selectNewCount = memoize((rows) => (lastSeen ? groupDisclosures(rows.filter((r) => r.added > lastSeen)).length : 0));

export const selectLeaderboard = memoize((rows, priceStatus) => {
  const all = rows.filter((r) => r.side === 1);
  const buys = all.filter((r) => !r.option);
  const entries = priceStatus === "ready" ? buys.map((row) => ({ row, perf: perfFor(row) })).filter((e) => e.perf) : [];
  return { buys: buys.length, options: all.length - buys.length, priced: entries.length, rows: buildLeaderboard(entries) };
});

const selectSales = memoize((rowsVersion) => indexSales(data.rows)); // every sale, even ones the filters hide
export const selectBuyers = memoize((rowsVersion) => [...new Set(data.rows.filter((r) => r.side === 1).map((r) => r.member))].sort());
const copyRun = (rows, exit) => copyLots(rows, { history: data.history, prices: data.prices, sales: exit ? selectSales(store.get().rowsVersion) : null });
const selectCopyAll = memoize((rows, exit, version) => { const run = copyRun(rows, exit); return { ...run, ranking: copyRanking(run.lots) }; });
const selectCopyOne = memoize((rows, exit, who, version) => copyRun(rows.filter((r) => r.member === who), exit));
const selectCopyTimeline = memoize((lots, stake) => copyTimeline(lots, { history: data.history, prices: data.prices, stake }));

/** Everything the What if tab shows. */
export function copyView(s, rows) {
  const { who, stake, exit } = s.whatif;
  const base = { ...s.whatif, members: s.loading ? [] : selectBuyers(s.rowsVersion) };
  const status = s.priceStatus === "error" || s.historyStatus === "error" ? "error" : !s.loading && s.priceStatus === "ready" && s.historyStatus === "ready" ? "ready" : "loading";
  if (status !== "ready") return { ...base, status };
  const everyone = selectCopyAll(rows, exit, s.rowsVersion);
  const run = who ? selectCopyOne(rows, exit, who, s.rowsVersion) : everyone;
  return {
    ...base, status, ranking: everyone.ranking, ranked: sortRows(everyone.ranking, s.whatif.rankSort),
    totals: copyTotals(run.lots, stake), timeline: selectCopyTimeline(run.lots, stake), skipped: run,
    picks: who ? sortRows(run.lots, s.whatif.pickSort, { gain: (l) => l.ret, worth: (l) => l.ret, ticker: (l) => l.row.ticker, filed: (l) => l.row.filed }) : []
  };
}

const selectPool = memoize((local, place, level, held, find) => {
  const { pool, shown } = selectPeople(local.people, { place, level, held, find });
  return { pool, shown, top: mostHeld(pool) };
});
/** Everything the State & local tab shows. */
export function selectLocal(s) {
  if (s.localStatus !== "ready") return {};
  const { place, level, held, find, sort } = s.local;
  const { pool, shown, top } = selectPool(data.local, place, level, held, find);
  return { pool, top, sorted: sortPeople(shown, sort), names: data.local.names, reviewed: data.local.reviewed };
}

const selectMarket = memoize((market) => { const edge = desk.hiddenEdge(market); return { edge, close: desk.prices(market, edge) }; });
/** Put ideas to the referee, after everything already on the record. */
export const judgeIdeas = (d, names) => desk.review(selectMarket(d.market).close, names, d.record.at(-1)?.tries ?? 0);
export const selectDesk = memoize((d) => {
  const { edge, close } = selectMarket(d.market), last = d.record.at(-1);
  return { last, edge, days: close.length, points: last ? desk.growth(close, last.name, last.sealed === null ? desk.BUILD_DAYS : close.length) : [] };
});

export const selectNews = memoize((rowsVersion) => headlines(data.rows));
export const selectSearch = memoize((rowsVersion) => searchIndex(data.rows, { states: STATES, industries: AREA_LABELS }));
/** Committees that have members with trades: Map(id → name), in name order. */
export const selectCommittees = memoize((rowsVersion) => {
  const map = new Map();
  for (const r of data.rows) for (const c of r.committees) if (!map.has(c.id)) map.set(c.id, c.name);
  return new Map([...map].sort((a, b) => (a[1] < b[1] ? -1 : 1)));
});
export const committeeName = (id) => selectCommittees(store.get().rowsVersion).get(id) ?? "Committee";
export const selectMap = memoize((rows, metric) => marketMap(rows, metric));
export const selectExplore = memoize((rows) => ({ states: byState(rows), industries: byIndustry(rows), slow: slowest(rows), dems: partyFavorites(rows, "D"), reps: partyFavorites(rows, "R") }));
/** "Secretary, Department of the Interior", or "" for members of Congress. */
export function officialTitle(name) {
  const o = data.officials[name];
  if (!o) return "";
  const title = /^(Secretary|Deputy Secretary|Administrator|Commissioner|Chairman|Director)$/.test(o.title) ? `${o.title}, ${o.agency}` : o.title;
  return o.former ? `Former ${title}` : title;
}
export const selectNames = memoize((rowsVersion) => [...new Set(data.rows.map((r) => r.member))].sort());
/** The two biggest traders of each party, paired off. */
export const selectIdeas = memoize((rowsVersion) => {
  const volume = new Map();
  for (const r of data.rows) { const m = volume.get(r.member) ?? { party: r.party, v: 0 }; m.v += r.amount; volume.set(r.member, m); }
  const top = (p) => [...volume].filter(([, m]) => m.party === p).sort((a, b) => b[1].v - a[1].v).slice(0, 2).map(([name]) => name);
  const d = top("D"), r = top("R");
  return d.map((x, i) => [x, r[i]]).filter(([, y]) => y);
});
const makeHalf = () => memoize((rows, name, rowsVersion, priceStatus) => {
  const all = data.rows.find((r) => r.member === name);
  if (!all) return null;
  const mine = rows.filter((r) => r.member === name);
  const edges = mine.filter((r) => r.side === 1).map(perfFor);
  const priced = edges.filter(Boolean).map((p) => p.edge);
  return { name, party: all.party, chamber: all.chamber, state: stateName(all.state), title: officialTitle(name), rows: mine, s: summarize(mine), edge: edges.includes(undefined) ? undefined : priced.length ? median(priced) : null };
});
const selectHalf = makeHalf(), selectHalfB = makeHalf();
/** Both sides of the Compare tab; cmp is null until two members are picked. */
export function selectPair(s, rows) {
  const [a, b] = [["a", selectHalf], ["b", selectHalfB]].map(([k, half]) => (s.loading || !s.compare[k] ? null : half(rows, s.compare[k], s.rowsVersion, s.priceStatus)));
  return { a, b, cmp: a && b ? compareMembers(a.rows, b.rows) : null };
}

export const filtered = () => { const s = store.get(); return selectFiltered(s.rowsVersion, s.filters, s.watchVersion); };
export const tradeList = (s, rows) => selectTrades(rows, s.trades.side, s.trades.outliers, s.trades.sort, s.priceStatus);

export const selectStock = memoize((ticker, rowsVersion) => {
  const rows = sortRows(data.rows.filter((r) => r.ticker === ticker), { key: "date", dir: -1 });
  return { rows, summary: summarize(rows), members: stockMembers(rows), company: rows.find((r) => r.company)?.company ?? "" };
});

export const selectFeedTickers = memoize((rowsVersion) => feedTickers(data.rows));
