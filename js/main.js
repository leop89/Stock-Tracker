// Application controller: state, data flow, rendering and user actions.
//
//   data (sources.js) ──► enrich (analytics.js) ──► rows
//   store (filters, tab, …) ──► memoized selectors ──► views (pure template functions)
//   DOM events ──► data-action dispatcher ──► store.set() ──► render() on next frame

import { APP_VERSION, ENDPOINTS, RULES, SITE_URL, STALE_DATA_MS, STORAGE, UI } from "./config.js";
import { html, mount } from "./lib/html.js";
import { createStore, memoize } from "./lib/store.js";
import { fmtInt, fmtMoney, fmtDate, fmtMonth, fmtPct, relativeTime, sideLabel, msToISO, DAY_MS } from "./lib/format.js";
import { fetchJSON } from "./lib/net.js";
import { loadData } from "./data/sources.js";
import { createRosterIndex } from "./data/roster.js";
import { getDemoTrades, getDemoRoster } from "./data/demo.js";
import { loadPrices, loadHistory, recentQuote, yahooUrl } from "./data/prices.js";
import { filingUrl } from "./data/filings.js";
import { STATES, stateName } from "./data/states.js";
import { tradeAreas, areaLabel, AREA_LABELS } from "./data/areas.js";
import {
  enrich, latestDate, summarize, topTickers, monthly, byParty, tickerStats,
  memberYears, memberTopTickers, tradePerformance, buildLeaderboard, sortRows, median
} from "./core/analytics.js";
import { stockTimeline, stockMembers } from "./core/stock.js";
import { indexSales, copyLots, copyTotals, copyTimeline, copyRanking } from "./core/copycat.js";
import { headlines, marketMap, byState, byIndustry, slowest, partyFavorites, compareMembers, searchIndex, suggest } from "./core/explore.js";
import { DEFAULT_FILTERS, TABS, applyFilters, encodeState, decodeState } from "./core/filters.js";
import { groupDisclosures, feedTickers, memberFeed, tickerFeed, opml, ALL_FEED } from "./core/feeds.js";
import { icon } from "./ui/icons.js";
import { openMenu, closeMenu, refreshMenu } from "./ui/menu.js";
import { toast, setupHoverCard, trapFocus, releaseFocus } from "./ui/overlays.js";
import { attachChartTips, monthlyTip, valueTip, stockTip, sparkline } from "./ui/charts.js";
import { tradesTable, mapTable, compareTable } from "./core/exports.js";
import { setupSearch } from "./ui/search.js";
import { countUp, enter } from "./ui/motion.js";
import { renderHero } from "./ui/views/hero.js";
import { renderExplore } from "./ui/views/explore.js";
import { renderCompare } from "./ui/views/compare.js";
import { renderFilterbar, rangeLabel, partyMenu, dateMenu, extraMenu, moreMenu, sourceMenu, shortcutsMenu } from "./ui/views/filterbar.js";
import { renderOverview } from "./ui/views/overview.js";
import { renderLatest, alertsMenu } from "./ui/views/latest.js";
import { renderTrades } from "./ui/views/trades.js";
import { renderPerformance } from "./ui/views/performance.js";
import { renderStock } from "./ui/views/stock.js";
import { renderWhatIf } from "./ui/views/whatif.js";
import { renderProfile, profilePerfSummary } from "./ui/views/drawer.js";

const $ = (id) => document.getElementById(id);

/* ======================================================================
   Persistent preferences
   ====================================================================== */
const prefs = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } }
};

const watchlist = new Set(prefs.get(STORAGE.watchlist, [])); // tickers
const following = new Set(prefs.get(STORAGE.members, [])); // members
// What counts as new is fixed when the page opens, so it stays marked while you read.
const lastSeen = prefs.get(STORAGE.lastSeen, "");
const savedTheme = (() => { try { return localStorage.getItem(STORAGE.theme) || "system"; } catch { return "system"; } })();

/* ======================================================================
   Data held outside the store (large, changes rarely)
   ====================================================================== */
const data = {
  rows: [],            // enriched Row[]
  index: null,         // roster index
  officials: {},       // executive branch: {name: {title, agency, former}}
  prices: null,        // {TICKER: {t, c}} once loaded
  signals: null,       // today's top buy signals and their track record
  history: null,       // {TICKER: {t, c, m0, m}}, loaded when the What if tab first opens
  earliest: "",
  anchor: ""
};

const perfCache = new Map(); // "ticker|date|side" → {ret, bench, edge} | null

/** Performance of one trade: undefined while prices load, null if it can't be priced. */
function perfFor(r) {
  if (store.get().priceStatus !== "ready") return store.get().priceStatus === "error" ? null : undefined;
  if (r.option) return null;
  const key = `${r.ticker}|${r.date}|${r.side}`;
  let p = perfCache.get(key);
  if (p === undefined) perfCache.set(key, (p = tradePerformance(r, data.prices[r.ticker], data.prices[RULES.benchmark])));
  return p;
}

/* ======================================================================
   Store
   ====================================================================== */
const initial = decodeState(location.hash);
const store = createStore({
  ...initial,
  trades: { ...initial.trades, sort: { key: "date", dir: -1 } },
  topSort: { key: "volume", dir: -1 },
  lbSort: { key: "rank", dir: 1 },
  lbAll: false,
  whatif: { ...initial.whatif, rankSort: { key: "rank", dir: 1 }, pickSort: { key: "gain", dir: -1 }, rankAll: false, picksAll: false },
  historyStatus: "idle", // idle | loading | ready | error
  theme: savedTheme,
  chartMode: "chart",
  stockRange: "all",
  mapMetric: "volume",
  strip: prefs.get(STORAGE.strip, ""),
  latest: { shown: UI.latestPageSize, open: [] },
  loading: true,
  error: "",
  source: null,
  hasCommittees: false,
  rowsVersion: 0,
  watchVersion: 0,
  priceStatus: "loading", // loading | ready | error
  signalsVersion: 0,
  dismissedNotice: ""
});

/* ======================================================================
   Selectors (memoized on input identity)
   ====================================================================== */
let lastFiltered = null;
const selectFiltered = memoize((rowsVersion, filters, watchVersion) => {
  const next = applyFilters(data.rows, filters, { anchor: data.anchor, watchlist, following });
  // Starring a ticker only changes the count on the Watchlist chip. Keep the same array so
  // everything memoized on it stays valid.
  if (!filters.watch && lastFiltered?.filters === filters && lastFiltered.rowsVersion === rowsVersion) next.rows = lastFiltered.rows;
  lastFiltered = { rowsVersion, filters, rows: next.rows };
  return next;
});

const selectSummary = memoize(summarize);

/** Chart the whole selected span, within limits. */
function chartMonths(rows, anchor) {
  if (!anchor) return UI.chartMinMonths;
  let first = anchor;
  for (const r of rows) if (r.date < first) first = r.date;
  const span = (+anchor.slice(0, 4) - +first.slice(0, 4)) * 12 + (+anchor.slice(5, 7) - +first.slice(5, 7)) + 1;
  return Math.min(UI.chartMaxMonths, Math.max(UI.chartMinMonths, span));
}

const selectOverview = memoize((rows) => {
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

const selectLatest = memoize((rows) => groupDisclosures(rows));
const isNew = (g) => !!lastSeen && g.added > lastSeen;
const selectNewCount = memoize((rows) => (lastSeen ? groupDisclosures(rows.filter((r) => r.added > lastSeen)).length : 0));

const selectLeaderboard = memoize((rows, priceStatus) => {
  const all = rows.filter((r) => r.side === 1);
  const buys = all.filter((r) => !r.option);
  const entries = priceStatus === "ready" ? buys.map((row) => ({ row, perf: perfFor(row) })).filter((e) => e.perf) : [];
  return { buys: buys.length, options: all.length - buys.length, priced: entries.length, rows: buildLeaderboard(entries) };
});

const selectSales = memoize((rowsVersion) => indexSales(data.rows)); // every sale, even ones the filters hide
const selectBuyers = memoize((rowsVersion) => [...new Set(data.rows.filter((r) => r.side === 1).map((r) => r.member))].sort());
const copyRun = (rows, exit) => copyLots(rows, { history: data.history, prices: data.prices, sales: exit ? selectSales(store.get().rowsVersion) : null });
const selectCopyAll = memoize((rows, exit, version) => { const run = copyRun(rows, exit); return { ...run, ranking: copyRanking(run.lots) }; });
const selectCopyOne = memoize((rows, exit, who, version) => copyRun(rows.filter((r) => r.member === who), exit));
const selectCopyTimeline = memoize((lots, stake) => copyTimeline(lots, { history: data.history, prices: data.prices, stake }));

/** Everything the What if tab shows. */
function copyView(s, rows) {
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

const selectNews = memoize((rowsVersion) => headlines(data.rows));
const selectSearch = memoize((rowsVersion) => searchIndex(data.rows, { states: STATES, industries: AREA_LABELS }));
/** Committees that have members with trades: Map(id → name), in name order. */
const selectCommittees = memoize((rowsVersion) => {
  const map = new Map();
  for (const r of data.rows) for (const c of r.committees) if (!map.has(c.id)) map.set(c.id, c.name);
  return new Map([...map].sort((a, b) => (a[1] < b[1] ? -1 : 1)));
});
const committeeName = (id) => selectCommittees(store.get().rowsVersion).get(id) ?? "Committee";
const selectMap = memoize((rows, metric) => marketMap(rows, metric));
const selectExplore = memoize((rows) => ({ states: byState(rows), industries: byIndustry(rows), slow: slowest(rows), dems: partyFavorites(rows, "D"), reps: partyFavorites(rows, "R") }));
/** "Secretary, Department of the Interior", or "" for members of Congress. */
function officialTitle(name) {
  const o = data.officials[name];
  if (!o) return "";
  const title = /^(Secretary|Deputy Secretary|Administrator|Commissioner|Chairman|Director)$/.test(o.title) ? `${o.title}, ${o.agency}` : o.title;
  return o.former ? `Former ${title}` : title;
}
const selectNames = memoize((rowsVersion) => [...new Set(data.rows.map((r) => r.member))].sort());
/** The two biggest traders of each party, paired off. */
const selectIdeas = memoize((rowsVersion) => {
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
function selectPair(s, rows) {
  const [a, b] = [["a", selectHalf], ["b", selectHalfB]].map(([k, half]) => (s.loading || !s.compare[k] ? null : half(rows, s.compare[k], s.rowsVersion, s.priceStatus)));
  return { a, b, cmp: a && b ? compareMembers(a.rows, b.rows) : null };
}

const filtered = () => { const s = store.get(); return selectFiltered(s.rowsVersion, s.filters, s.watchVersion); };
const tradeList = (s, rows) => selectTrades(rows, s.trades.side, s.trades.outliers, s.trades.sort, s.priceStatus);

/* ======================================================================
   Rendering
   ====================================================================== */
const lastHTML = new Map();

/** Mount only if the markup changed, and keep keyboard focus on the equivalent control. */
function patch(el, template) {
  if (!el) return false;
  const markup = String(template);
  if (lastHTML.get(el) === markup) return false;
  const active = document.activeElement;
  let focusSel = null;
  if (active && el.contains(active) && active !== el) {
    const attrs = ["data-action", "data-key", "data-value", "data-ticker", "data-member"]
      .filter((a) => active.hasAttribute(a))
      .map((a) => `[${a}="${CSS.escape(active.getAttribute(a))}"]`).join("");
    focusSel = attrs || null;
  }
  el.innerHTML = markup;
  lastHTML.set(el, markup);
  if (focusSel) el.querySelector(focusSel)?.focus({ preventScroll: true });
  return true;
}

function renderHeader(s) {
  const src = s.source;
  const kind = s.loading ? "loading" : s.error ? "error" : src.kind;
  const label = s.loading ? "Loading…" : s.error ? "Couldn't load" : src.asOf ? `Updated ${relativeTime(src.asOf)}` : src.label;
  patch($("sourceBtn"), html`<span class="dot dot--${kind}"></span><span id="sourceLabel">${label}</span>${icon("chevronDown", { size: 13 })}`);
  $("refreshBtn").classList.toggle("is-spinning", s.loading);
}

function renderNotice(s) {
  const stale = s.source?.asOf && Date.now() - s.source.asOf > STALE_DATA_MS;
  const kind = s.loading ? "" : s.error ? "error" : s.source.kind === "demo" ? "demo" : stale ? "stale" : "";
  if (!kind || s.dismissedNotice === kind) { patch($("notice"), ""); return; }
  const body = {
    error: html`<strong>The trade data didn't load.</strong> ${s.error}. Check your connection and try again.`,
    demo: html`<strong>You're looking at sample data.</strong> These members and trades are fictional, to show how the tracker works.`,
    stale: html`<strong>This data is out of date.</strong> The daily update last worked ${relativeTime(s.source?.asOf)}, so newer trades are missing.`
  }[kind];
  patch($("notice"), html`<div class="notice notice--${kind === "demo" ? "demo" : "warn"}">
    ${icon(kind === "demo" ? "info" : "alert", { size: 16 })}<div class="notice__body">${body}</div>
    <div class="notice__actions"><button type="button" class="btn btn--sm" data-action="refresh">${icon("refresh", { size: 13 })}${kind === "demo" ? "Back to real data" : "Try again"}</button>
    <button type="button" class="icon-btn" style="width:28px;height:28px" data-action="dismiss-notice" aria-label="Dismiss notice">${icon("x", { size: 15 })}</button></div>
  </div>`);
}

let tabShown = "";
function renderTabs(s, rows) {
  const tabs = [
    { id: "overview", label: "Overview", i: "grid" },
    { id: "latest", label: "Latest", i: "bell", fresh: s.loading ? 0 : selectNewCount(rows) },
    { id: "trades", label: "Trades", i: "list", count: s.loading ? null : rows.length },
    { id: "explore", label: "Explore", i: "map" },
    { id: "performance", label: "Performance", i: "trophy" },
    { id: "compare", label: "Compare", i: "versus" },
    { id: "whatif", label: "What if", i: "trend" }
  ];
  for (const t of tabs) {
    const el = $(`tab-${t.id}`);
    const selected = s.tab === t.id;
    el.setAttribute("aria-selected", String(selected));
    el.tabIndex = selected ? 0 : -1;
    patch(el, html`${icon(t.i, { size: 15 })}${t.label}${t.count !== undefined && t.count !== null ? html`<span class="tab__count">${fmtInt(t.count)}</span>` : ""}${t.fresh ? html`<span class="tab__count tab__count--new">${fmtInt(t.fresh)} new</span>` : ""}`);
    $(`view-${t.id}`).hidden = !selected;
  }
  // On a phone the tabs scroll sideways: keep the current one in view when it changes.
  if (tabShown !== `${s.tab}|${s.loading}`) {
    tabShown = `${s.tab}|${s.loading}`;
    const el = $(`tab-${s.tab}`), row = el.parentElement;
    row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
  }
  const sum = s.loading ? null : selectSummary(rows);
  patch($("tabsMeta"), !sum ? "" : s.tab === "overview" ? (sum.count ? html`${fmtDate(sum.first)} – ${fmtDate(sum.last)}` : "") : html`<strong>${fmtInt(sum.count)}</strong> trades · <strong>${fmtInt(sum.members)}</strong> people · <strong>${fmtMoney(sum.volume)}</strong> est. volume`);
}

function chartWidth() {
  const el = $("monthlyChart");
  if (el?.clientWidth) return el.clientWidth;
  const view = $("view-overview");
  const w = view?.clientWidth || 1000;
  return window.innerWidth > 1100 ? (w - 16) * (2 / 3) - 38 : w - 38;
}

function renderActiveView(s, rows) {
  if (s.tab === "overview") {
    const ov = selectOverview(rows);
    const changed = patch($("view-overview"), renderOverview({
      ...ov, summary: selectSummary(rows), top: sortRows(ov.top, s.topSort), watchlist, sort: s.topSort,
      signals: data.signals, signalsVersion: s.signalsVersion, chartMode: s.chartMode, chartWidth: chartWidth(), rosterReady: s.hasCommittees, loading: s.loading
    }));
    const wrap = changed && $("monthlyChart");
    if (wrap) attachChartTips(wrap, (i) => ov.monthly[i], monthlyTip, zoomToMonth);
    if (changed && !s.loading) countUp($("view-overview"));
  } else if (s.tab === "latest") {
    patch($("view-latest"), renderLatest({
      groups: selectLatest(rows), shown: s.latest.shown, open: s.latest.open, isNew, newCount: selectNewCount(rows),
      loading: s.loading, following, watchlist, perfFor
    }));
    if (!s.loading && s.source?.asOf) prefs.set(STORAGE.lastSeen, new Date(s.source.asOf).toISOString());
  } else if (s.tab === "trades") {
    const list = tradeList(s, rows);
    const pageCount = Math.max(1, Math.ceil(list.length / UI.tradesPageSize));
    const pageNo = Math.min(s.trades.page, pageCount);
    patch($("view-trades"), renderTrades({
      page: { rows: list.slice((pageNo - 1) * UI.tradesPageSize, pageNo * UI.tradesPageSize), size: UI.tradesPageSize },
      total: list.length, pageCount, trades: { ...s.trades, page: pageNo }, watchlist, perfFor, loading: s.loading, isNew
    }));
  } else if (s.tab === "explore") {
    const el = $("view-explore");
    patch(el, renderExplore({ loading: s.loading, groups: s.loading ? [] : selectMap(rows, s.mapMetric), ...selectExplore(rows), filters: s.filters, metric: s.mapMetric, width: (el.clientWidth || 1000) - 38 }));
  } else if (s.tab === "compare") {
    patch($("view-compare"), renderCompare({ loading: s.loading, names: s.loading ? [] : selectNames(s.rowsVersion), ideas: s.loading ? [] : selectIdeas(s.rowsVersion), ...selectPair(s, rows) }));
  } else if (s.tab === "whatif") {
    const v = copyView(s, rows);
    const el = $("view-whatif");
    const changed = patch(el, renderWhatIf({ ...v, mode: s.chartMode, width: (el.clientWidth || 1000) - 38 }));
    const wrap = changed && $("valueChart");
    if (wrap) attachChartTips(wrap, (i) => v.timeline[i], valueTip);
  } else {
    const lb = selectLeaderboard(rows, s.priceStatus);
    patch($("view-performance"), renderPerformance({ ...lb, sorted: sortRows(lb.rows, s.lbSort), sort: s.lbSort, showAll: s.lbAll, status: s.loading ? "loading" : s.priceStatus }));
  }
}

function renderDrawer(s) {
  const drawer = $("drawer");
  const panel = $("drawerPanel");
  if ((!s.member && !s.stock) || s.loading) {
    if (!drawer.hidden) { drawer.hidden = true; document.body.style.overflow = ""; releaseFocus($("drawerPanel")); lastHTML.delete($("drawerPanel")); }
    return;
  }
  const opening = drawer.hidden;
  const subject = s.member ? `m:${s.member}` : `s:${s.stock}`;
  if (opening) { drawer.hidden = false; document.body.style.overflow = "hidden"; trapFocus(panel); } // shown first, so the chart can measure it
  if (s.member) renderMember(s, panel); else renderStockPage(s, panel);
  if (opening || panel.dataset.subject !== subject) {
    panel.dataset.subject = subject;
    panel.scrollTop = 0;
    panel.querySelector(".drawer__close")?.focus({ preventScroll: true });
  }
}

const selectStock = memoize((ticker, rowsVersion) => {
  const rows = sortRows(data.rows.filter((r) => r.ticker === ticker), { key: "date", dir: -1 });
  return { rows, summary: summarize(rows), members: stockMembers(rows), company: rows.find((r) => r.company)?.company ?? "" };
});

function renderStockPage(s, panel) {
  const t = s.stock;
  const info = selectStock(t, s.rowsVersion);
  const failed = s.priceStatus === "error" || s.historyStatus === "error";
  const ready = s.priceStatus === "ready" && s.historyStatus === "ready";
  const years = { "1y": 365, "3y": 1096 }[s.stockRange];
  const from = years ? msToISO(Date.now() - years * DAY_MS) : "";
  const timeline = ready ? stockTimeline(info.rows, { history: data.history[t], daily: data.prices[t] }, from) : null;
  const rank = data.signals?.picks?.findIndex((p) => p.ticker === t) ?? -1;
  const changed = patch(panel, renderStock({
    ...info, ticker: t, timeline, chartStatus: failed ? "error" : ready ? "ready" : "loading", range: s.stockRange,
    quote: recentQuote(data.prices?.[t]), width: panel.clientWidth - (panel.clientWidth > 600 ? 86 : 70),
    watched: watchlist.has(t), hasFeed: selectFeedTickers(s.rowsVersion).has(t), signalRank: rank + 1, perfFor
  }));
  const wrap = changed && $("stockChart");
  if (wrap) attachChartTips(wrap, (i) => timeline.months[i], stockTip);
}

function renderMember(s, panel) {
  const rows = sortRows(data.rows.filter((r) => r.member === s.member), { key: "date", dir: -1 });
  const congress = rows.find((r) => r.chamber !== "Executive");
  const leg = rows.length && !congress ? null : data.index?.find(s.member, congress?.chamber) ?? null;
  patch(panel, renderProfile({
    name: s.member, title: officialTitle(s.member), rows, summary: summarize(rows), leg,
    committees: data.index?.committees(leg) ?? [], hasCommittees: s.hasCommittees, isFollowed: following.has(s.member),
    years: memberYears(rows), topTickers: memberTopTickers(rows, 6), perfFor,
    perfSummary: profilePerfSummary(rows.filter((r) => r.side === 1).map(perfFor))
  }));
}

let lastScene = "";
function render(s) {
  const { rows, counts } = s.loading ? { rows: [], counts: null } : filtered();
  const home = s.tab === "overview";
  $("hero").hidden = !home;
  $("altTitle").hidden = home;
  if (home) patch($("hero"), renderHero({ news: s.loading ? null : selectNews(s.rowsVersion), loading: s.loading, paused: s.strip === "paused", total: s.loading ? 0 : data.rows.length }));
  const view = { explore: "Explore", compare: "Compare", latest: "Latest", trades: "Trades", performance: "Performance", whatif: "What if you'd copied them?" }[s.tab];
  document.title = [s.member || s.stock || view, "Congressional Stock Tracker"].filter(Boolean).join(" · ");
  renderHeader(s);
  renderNotice(s);
  patch($("filterbar"), renderFilterbar({ filters: s.filters, anchor: data.anchor, counts, rosterReady: s.hasCommittees, committeeName }));
  renderTabs(s, rows);
  renderActiveView(s, rows);
  renderDrawer(s);
  hover?.refresh();
  // Play the entrance once per new view, not on every star click.
  const scene = JSON.stringify([s.tab, s.filters, s.rowsVersion, s.compare]);
  if (!s.loading && scene !== lastScene) { lastScene = scene; enter($(`view-${s.tab}`)); }
}

/* ======================================================================
   URL sync
   ====================================================================== */
let lastHash = location.hash.replace(/^#/, "");
let shownPlace = { tab: initial.tab, panel: initial.member || initial.stock };
function syncURL(s) {
  const hash = encodeState(s);
  const panel = s.member || s.stock;
  const opened = panel && panel !== shownPlace.panel;
  const moved = opened || s.tab !== shownPlace.tab; // a new place, so Back should return from it
  shownPlace = { tab: s.tab, panel };
  if (hash === lastHash) return;
  lastHash = hash;
  const url = hash ? `#${hash}` : location.pathname + location.search;
  try {
    if (moved) history.pushState({ panel: !!panel }, "", url);
    else history.replaceState(history.state, "", url);
  } catch { /* sandboxed */ }
}

/** Close the profile or stock page; if opening it added a history entry, step back over it. */
function closePanel() {
  if (history.state?.panel) history.back();
  else store.set({ member: "", stock: "" });
}

function followURL() {
  const next = location.hash.replace(/^#/, "");
  if (next === lastHash) return;
  lastHash = next;
  const d = decodeState(next);
  store.set((s) => ({ ...d, trades: { ...d.trades, sort: s.trades.sort }, whatif: { ...s.whatif, ...d.whatif } }));
  shownPlace = { tab: d.tab, panel: d.member || d.stock };
  $("searchInput").value = d.filters.q;
}
window.addEventListener("popstate", followURL);
window.addEventListener("hashchange", followURL);

/* ======================================================================
   Theme
   ====================================================================== */
const media = matchMedia("(prefers-color-scheme: light)");
function applyTheme(theme) {
  const resolved = theme === "system" ? (media.matches ? "light" : "dark") : theme;
  document.documentElement.dataset.theme = resolved;
}
media.addEventListener?.("change", () => applyTheme(store.get().theme));

/* ======================================================================
   Data loading
   ====================================================================== */
async function load({ fresh = false, demo = false } = {}) {
  const run = (load.run = Symbol("load")); // a newer load supersedes this one
  load.fresh = fresh;
  store.set({ loading: true, error: "", priceStatus: "loading", historyStatus: demo ? "error" : "idle" });
  data.signals = null;
  // Extra, so the page doesn't wait for it and works without it.
  if (!demo) fetchJSON(ENDPOINTS.signals, { fresh }).then((x) => { if (load.run === run) { data.signals = x; store.set((s) => ({ signalsVersion: s.signalsVersion + 1 })); } }).catch(() => {});
  const prices = demo ? Promise.reject(new Error("demo")) : loadPrices({ fresh });
  prices.catch(() => {}); // handled below, after the trades have rendered
  try {
    const { trades, roster, officials, source } = demo
      ? { trades: getDemoTrades(), roster: getDemoRoster(), officials: {}, source: { kind: "demo", label: "Sample data", detail: "Fictional members and trades", asOf: null } }
      : await loadData({ fresh });
    if (load.run !== run) return;
    data.officials = officials;
    data.index = roster ? createRosterIndex(roster) : null;
    data.rows = enrich(trades, { index: data.index });
    data.anchor = latestDate(data.rows);
    data.earliest = data.rows.reduce((m, r) => (!m || r.date < m ? r.date : m), "");
    perfCache.clear();
    store.set((s) => ({ loading: false, source, hasCommittees: !!roster, rowsVersion: s.rowsVersion + 1, dismissedNotice: "" }));
    if (fresh) toast(source.asOf ? `Latest data loaded · updated ${relativeTime(source.asOf)}` : "Latest data loaded");
  } catch (err) {
    if (load.run !== run) return;
    console.error(err);
    store.set({ loading: false, error: err.message, source: store.get().source ?? { kind: "error", label: "", detail: err.message, asOf: null } });
    return;
  }
  try {
    data.prices = await prices;
    if (load.run === run) store.set({ priceStatus: "ready" });
  } catch {
    if (load.run === run) store.set({ priceStatus: "error" });
  }
}

/** Copy-day prices are a separate 1 MB download, so only fetch them when something needs them. */
async function ensureHistory(s) {
  if ((s.tab !== "whatif" && !s.stock) || s.historyStatus !== "idle" || s.loading) return;
  const run = load.run;
  store.set({ historyStatus: "loading" });
  try {
    const history = await loadHistory({ fresh: load.fresh });
    if (run !== load.run) return;
    data.history = history;
    store.set({ historyStatus: "ready" });
  } catch {
    if (run === load.run) store.set({ historyStatus: "error" });
  }
}

/* ======================================================================
   Hover card
   ====================================================================== */
const hover = setupHoverCard({
  render(t) {
    const st = tickerStats(filtered().rows.length ? filtered().rows : data.rows, t);
    const status = store.get().priceStatus;
    const recent = status === "loading" ? undefined : recentQuote(data.prices?.[t]);
    const areas = tradeAreas({ ticker: t, company: st.company, sector: data.rows.find((r) => r.ticker === t)?.sector });
    const isFiltered = store.get().filters.ticker === t;
    return html`
      <div class="hovercard__head"><span class="hovercard__ticker">${t}</span>${areas.length ? html`<span class="flag" style="background:var(--surface-3);color:var(--text-2)">${areas.map(areaLabel).join(" · ")}</span>` : ""}</div>
      <div class="hovercard__company">${st.company || "—"}</div>
      <div class="hovercard__price">${recent === undefined ? html`<span class="skel" style="width:110px;height:18px"></span>`
        : recent ? html`<strong>$${recent.price.toFixed(2)}</strong><span class="${recent.changePct >= 0 ? "is-pos" : "is-neg"}">${fmtPct(recent.changePct)} 1M</span>`
        : html`<span class="is-muted">Price unavailable</span>`}</div>
      <div class="hovercard__spark">${recent === undefined ? html`<span class="skel" style="width:100%;height:40px"></span>` : recent ? sparkline(recent.closes) : ""}</div>
      <dl>
        <dt>Trades in view</dt><dd>${fmtInt(st.filings)}</dd>
        <dt>People</dt><dd>${fmtInt(st.memberCount)}</dd>
        <dt>Buys / sells</dt><dd><span class="is-pos">${st.buys}</span> / <span class="is-neg">${st.sells}</span></dd>
        <dt>Est. volume</dt><dd>${fmtMoney(st.volume)}</dd>
        <dt>Last trade</dt><dd>${fmtDate(st.last)}</dd>
      </dl>
      <div class="hovercard__actions">
        <button type="button" class="btn btn--sm" data-action="${isFiltered ? "clear-ticker" : "filter-ticker"}" data-ticker="${t}">${icon("filter", { size: 13 })}${isFiltered ? "Clear filter" : "Filter"}</button>
        <button type="button" class="btn btn--sm" data-action="toggle-watch" data-ticker="${t}">${icon("star", { size: 13 })}${watchlist.has(t) ? "Unwatch" : "Watch"}</button>
        <a class="btn btn--sm" href="${yahooUrl(t)}" target="_blank" rel="noopener noreferrer">Yahoo ${icon("external", { size: 12 })}</a>
      </div>
      ${recent ? html`<div class="hovercard__note">Closing price from the daily update</div>` : ""}`;
  }
});

/* ======================================================================
   Export
   ====================================================================== */
function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCSV(filename, header, rows) {
  const esc = (v) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = `'${s}`; // spreadsheets run cells that start like formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  download(filename, csv, "text/csv;charset=utf-8");
}

const dayISO = (n) => msToISO(n * DAY_MS);

const saveTable = ({ name, header, rows }) => downloadCSV(name, header, rows);

function exportView() {
  const s = store.get();
  if (s.loading) return;
  const { rows } = filtered();
  if (s.tab === "performance") {
    downloadCSV("congress-performance.csv", ["Rank", "Member", "Party", "Chamber", "Priced buys", "Stocks", "Median return", "Median S&P", "Median excess", "Beat rate"],
      sortRows(selectLeaderboard(rows, s.priceStatus).rows, s.lbSort).map((r) => [r.rank, r.member, r.party, r.chamber, r.n, r.stocks, r.ret.toFixed(4), r.bench.toFixed(4), r.excess.toFixed(4), r.beatRate.toFixed(3)]));
  } else if (s.tab === "whatif") {
    const v = copyView(s, rows);
    if (v.status !== "ready") return;
    if (v.who) downloadCSV("congress-copied-trades.csv", ["Member", "Ticker", "Asset", "Trade date", "Disclosed", "You buy", "You sell", "Stock return", "S&P return", `$${v.stake} became`, "Official filing"],
      v.picks.map((l) => [l.row.member, l.row.ticker, l.row.company, l.row.date, l.row.filed, dayISO(l.day), l.open ? "" : dayISO(l.end), l.ret.toFixed(4), l.bench.toFixed(4), (v.stake * (1 + l.ret)).toFixed(2), filingUrl(l.row.filing)]));
    else downloadCSV("congress-who-to-copy.csv", ["Rank", "Member", "Party", "Chamber", "Trades", "Stocks", "Your return", "S&P return", "Difference", "Best stock", "Difference without it"],
      v.ranked.map((r) => [r.rank, r.member, r.party, r.chamber, r.n, r.stocks, r.ret.toFixed(4), r.bench.toFixed(4), r.excess.toFixed(4), r.best, r.without.toFixed(4)]));
  } else if (s.tab === "trades") {
    saveTable(tradesTable(tradeList(s, rows), perfFor));
  } else if (s.tab === "latest") { // the filings shown so far
    saveTable(tradesTable(selectLatest(rows).slice(0, s.latest.shown).flatMap((g) => g.rows), perfFor, "congress-latest.csv"));
  } else if (s.tab === "explore") {
    saveTable(mapTable(selectMap(rows, s.mapMetric)));
  } else if (s.tab === "compare") {
    const { a, b, cmp } = selectPair(s, rows);
    if (!cmp) { toast("Pick two people to compare first", "alert"); return; }
    saveTable(compareTable(a, b, cmp));
  } else {
    downloadCSV("congress-top-tickers.csv", ["Rank", "Ticker", "Asset", "Members", "Buys", "Sells", "Buy volume", "Sell volume", "Net flow", "Last trade"],
      sortRows(selectOverview(rows).top, s.topSort).map((t) => [t.rank, t.ticker, t.company, t.memberCount, t.buys, t.sells, t.buyVol, t.sellVol, t.net, t.last]));
  }
  toast("CSV downloaded", "download");
}

async function copyLink() {
  syncURL(store.get());
  try { await navigator.clipboard.writeText(location.href); toast("Link copied"); }
  catch { window.prompt("Copy this link:", location.href); }
}

/* ======================================================================
   Actions
   ====================================================================== */
const setFilters = (patchF) => store.set((s) => ({ filters: { ...s.filters, ...patchF }, trades: { ...s.trades, page: 1 }, latest: { shown: UI.latestPageSize, open: [] } }));
const toggleSort = (current, key, defaultDir = -1) => (current.key === key ? { key, dir: -current.dir } : { key, dir: ["member", "ticker", "company", "chamber", "rank"].includes(key) ? 1 : defaultDir });

const setWhatIf = (p) => store.set((s) => ({ whatif: { ...s.whatif, ...p } }));

const selectFeedTickers = memoize((rowsVersion) => feedTickers(data.rows));
const watchlistFeeds = () => {
  const has = selectFeedTickers(store.get().rowsVersion);
  return [
    ...[...following].map((m) => ({ title: `${m}: stock trades`, url: SITE_URL + memberFeed(m) })),
    ...[...watchlist].filter((t) => has.has(t)).map((t) => ({ title: `${t}: disclosed trades`, url: SITE_URL + tickerFeed(t) }))
  ];
};

/** Chart months are clickable: show just that month, then select it again to go back to the earlier dates. */
let beforeZoom = null;
function zoomToMonth(d) {
  if (!d.nBuy && !d.nSell) return;
  const { range, from, to } = store.get().filters;
  const start = `${d.ym}-01`;
  const end = msToISO(Date.UTC(+d.ym.slice(0, 4), +d.ym.slice(5, 7), 0));
  if (range === "custom" && from === start && to === end) { setFilters(beforeZoom ?? { range: "all", from: "", to: "" }); beforeZoom = null; return; }
  beforeZoom = { range, from, to };
  setFilters({ range: "custom", from: start, to: end });
  toast(`Showing ${fmtMonth(d.ym)}. Select it again to go back.`, "calendar");
}

/* ---------- Saved views ---------- */
const savedViews = () => prefs.get(STORAGE.views, []).filter((v) => typeof v?.name === "string" && typeof v?.hash === "string");
function viewName(s) {
  const f = s.filters;
  const parts = [s.member || s.stock, s.tab === "compare" && s.compare.a && s.compare.b ? `${s.compare.a} vs ${s.compare.b}` : "", s.tab === "whatif" && s.whatif.who ? `Copying ${s.whatif.who}` : "", f.q && `“${f.q}”`, f.ticker, { house: "House", senate: "Senate", executive: "Executive" }[f.chamber], { D: "Democrats", R: "Republicans", I: "Independents" }[f.party],
    f.state && stateName(f.state), f.industry && areaLabel(f.industry), f.committee && committeeName(f.committee), f.size !== "0" && `$${fmtInt(+f.size)}+`, f.watch && "Watchlist", f.late && "Late", f.overlap && "Overlap", f.range !== "all" && rangeLabel(f, data.anchor)].filter(Boolean);
  return parts.join(", ") || { latest: "Latest", trades: "Trades", explore: "Explore", performance: "Performance", compare: "Compare", whatif: "What if" }[s.tab] || "";
}

const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];
const setCompare = (p) => store.set((s) => ({ tab: "compare", member: "", stock: "", compare: { ...s.compare, ...p } }));
/** The full name for something typed into a member box; tells the visitor when it's unclear. */
function memberFrom(text, names) {
  const typed = text.trim().toLowerCase();
  if (!typed) return "";
  const hits = names.filter((n) => n.toLowerCase().includes(typed));
  const name = names.find((n) => n.toLowerCase() === typed) ?? (hits.length === 1 ? hits[0] : null);
  if (name === null) toast(hits.length ? `${hits.length} people match "${text}". Pick one from the list.` : `No one called "${text}"`, "alert");
  return name;
}

const MENUS = {
  extra: { render: () => extraMenu(store.get().filters, { committees: [...selectCommittees(store.get().rowsVersion)], states: new Set(selectSearch(store.get().rowsVersion).state.map((x) => x.id)) }), label: "More filters", role: "dialog" },
  party: { render: () => partyMenu(store.get().filters), label: "Party" },
  date: { render: () => dateMenu(store.get().filters, data.anchor, { first: data.earliest, last: data.anchor }), label: "Date range", role: "dialog" },
  alerts: {
    render: () => {
      const { ticker } = store.get().filters;
      const has = selectFeedTickers(store.get().rowsVersion);
      const tickers = [...new Set([...(ticker ? [ticker] : []), ...watchlist])].filter((t) => has.has(t));
      return alertsMenu({
        feeds: [{ label: "All new trades", path: ALL_FEED }, ...[...following].map((m) => ({ label: m, path: memberFeed(m) })), ...tickers.map((t) => ({ label: t, path: tickerFeed(t) }))].slice(0, 9),
        canExport: watchlistFeeds().length > 0
      });
    },
    label: "Get alerts", align: "end"
  },
  more: { render: () => moreMenu({ theme: store.get().theme, sourceKind: store.get().source?.kind, views: savedViews(), canSave: !!encodeState(store.get()) && !savedViews().some((v) => v.hash === encodeState(store.get())) }), label: "More options", align: "end" },
  source: { render: () => { const s = store.get(); return sourceMenu({ source: s.source, loading: s.loading, rowCount: data.rows.length, hasCommittees: s.hasCommittees }); }, label: "Data source" },
  shortcuts: { render: shortcutsMenu, label: "Keyboard shortcuts", align: "end" }
};

const actions = {
  "set-extra": (el) => {
    const { key, value } = el.dataset, now = store.get().filters[key];
    setFilters({ [key]: now === value ? DEFAULT_FILTERS[key] : value });
  },
  "set-map-metric": (el) => store.set({ mapMetric: el.dataset.value }),
  "toggle-strip": () => store.set((s) => { const strip = s.strip === "paused" ? "" : "paused"; prefs.set(STORAGE.strip, strip); return { strip }; }),
  "surprise": () => {
    const busy = selectSearch(store.get().rowsVersion).member.filter((m) => m.n >= 20);
    if (busy.length) store.set({ member: pickRandom(busy).id, stock: "" });
  },
  "compare-with": (el) => { const m = el.dataset.member, c = store.get().compare; setCompare({ a: m, b: c.b === m ? "" : c.b }); if (!store.get().compare.b) requestAnimationFrame(() => $("compare-b")?.focus()); },
  "compare-pair": (el) => setCompare({ a: el.dataset.a, b: el.dataset.b }),
  "swap-compare": () => { const { a, b } = store.get().compare; setCompare({ a: b, b: a }); },
  "compare-random": () => {
    const busy = selectSearch(store.get().rowsVersion).member.filter((m) => m.n >= 50).map((m) => m.id);
    const a = pickRandom(busy);
    setCompare({ a, b: pickRandom(busy.filter((x) => x !== a)) });
  },
  "save-view": () => { const s = store.get(); prefs.set(STORAGE.views, [{ name: viewName(s), hash: encodeState(s) }, ...savedViews()].slice(0, 12)); refreshMenu(); toast("View saved in this browser", "bookmark"); },
  "open-view": (el) => { const v = savedViews()[+el.dataset.value]; closeMenu({ restoreFocus: false }); if (v) location.hash = v.hash; },
  "remove-view": (el) => { prefs.set(STORAGE.views, savedViews().filter((_, i) => i !== +el.dataset.value)); refreshMenu(); },
  "open-menu": (el) => { const m = MENUS[el.dataset.menu]; openMenu(el, m.render, { id: el.dataset.menu, label: m.label, align: m.align, role: m.role }); },
  "set-chamber": (el) => setFilters({ chamber: el.dataset.value }),
  "set-party": (el) => { setFilters({ party: el.dataset.value }); closeMenu(); },
  "set-range": (el) => { setFilters({ range: el.dataset.value, from: "", to: "" }); closeMenu(); },
  "toggle-filter": (el) => setFilters({ [el.dataset.key]: !store.get().filters[el.dataset.key] }),
  "filter-ticker": (el) => { hover.hide(); setFilters({ ticker: el.dataset.ticker }); toast(`Filtered to ${el.dataset.ticker}`, "filter"); },
  "clear-ticker": () => { hover.hide(); setFilters({ ticker: "" }); },
  "clear-search": () => { $("searchInput").value = ""; setFilters({ q: "" }); $("searchInput").focus(); },
  "reset-filters": () => { $("searchInput").value = ""; setFilters({ ...DEFAULT_FILTERS }); },
  "toggle-watch": (el) => {
    const t = el.dataset.ticker;
    if (watchlist.has(t)) watchlist.delete(t); else watchlist.add(t);
    prefs.set(STORAGE.watchlist, [...watchlist]);
    store.set((s) => ({ watchVersion: s.watchVersion + 1 }));
    toast(watchlist.has(t) ? `${t} added to watchlist` : `${t} removed from watchlist`, "star");
  },
  "toggle-follow": (el) => {
    const m = el.dataset.member;
    if (following.has(m)) following.delete(m); else following.add(m);
    prefs.set(STORAGE.members, [...following]);
    store.set((s) => ({ watchVersion: s.watchVersion + 1 }));
    toast(following.has(m) ? `Following ${m}` : `Unfollowed ${m}`, "star");
  },
  "copy-member": (el) => { hover.hide(); store.set({ tab: "whatif", member: "", stock: "" }); setWhatIf({ who: el.dataset.member, picksAll: false }); $("tab-whatif").scrollIntoView({ block: "center" }); },
  "copy-everyone": () => { setWhatIf({ who: "" }); requestAnimationFrame(() => $("whoInput")?.focus()); },
  "set-stake": (el) => setWhatIf({ stake: +el.dataset.value }),
  "set-exit": (el) => setWhatIf({ exit: !!el.dataset.value }),
  "sort-picks": (el) => setWhatIf({ pickSort: toggleSort(store.get().whatif.pickSort, el.dataset.key) }),
  "sort-copy": (el) => setWhatIf({ rankSort: toggleSort(store.get().whatif.rankSort, el.dataset.key) }),
  "toggle-picks": () => setWhatIf({ picksAll: !store.get().whatif.picksAll }),
  "toggle-copy-ranking": () => setWhatIf({ rankAll: !store.get().whatif.rankAll }),
  "toggle-leaderboard": () => store.set((s) => ({ lbAll: !s.lbAll })),
  "toggle-disclosure": (el) => store.set((s) => {
    const { open } = s.latest, k = el.dataset.key;
    return { latest: { ...s.latest, open: open.includes(k) ? open.filter((x) => x !== k) : [...open, k] } };
  }),
  "more-latest": () => store.set((s) => ({ latest: { ...s.latest, shown: s.latest.shown + UI.latestPageSize } })),
  "copy-feed": async (el) => {
    const url = SITE_URL + el.dataset.value;
    closeMenu();
    try { await navigator.clipboard.writeText(url); toast("Feed link copied. Paste it into your feed reader."); }
    catch { window.prompt("Copy this feed link:", url); }
  },
  "download-opml": () => { closeMenu(); download("congress-watchlist.opml", opml(watchlistFeeds()), "text/x-opml"); toast("Watchlist file downloaded", "download"); },
  "set-tab": (el) => { store.set({ tab: el.dataset.value }); },
  "set-side": (el) => store.set((s) => ({ trades: { ...s.trades, side: el.dataset.value, page: 1 } })),
  "toggle-outliers": (el) => store.set((s) => ({ trades: { ...s.trades, outliers: el.checked, page: 1 } })),
  "page": (el) => { store.set((s) => ({ trades: { ...s.trades, page: Math.max(1, +el.dataset.value) } })); $("view-trades").scrollIntoView({ block: "nearest" }); },
  "sort-trades": (el) => store.set((s) => ({ trades: { ...s.trades, sort: toggleSort(s.trades.sort, el.dataset.key), page: 1 } })),
  "sort-top": (el) => store.set((s) => ({ topSort: toggleSort(s.topSort, el.dataset.key) })),
  "sort-lb": (el) => store.set((s) => ({ lbSort: toggleSort(s.lbSort, el.dataset.key) })),
  "open-member": (el) => { hover.hide(); store.set({ member: el.dataset.member, stock: "" }); },
  "open-stock": (el) => { hover.hide(); store.set({ stock: el.dataset.ticker, member: "" }); },
  "stock-trades": (el) => { $("searchInput").value = ""; store.set({ tab: "trades", stock: "" }); setFilters({ ...DEFAULT_FILTERS, ticker: el.dataset.ticker }); },
  "set-stock-range": (el) => store.set({ stockRange: el.dataset.value }),
  "close-drawer": closePanel,
  "toggle-chart-mode": () => store.set((s) => ({ chartMode: s.chartMode === "chart" ? "table" : "chart" })),
  "set-theme": (el) => {
    const theme = el.dataset.value;
    try { localStorage.setItem(STORAGE.theme, theme); } catch { /* ignore */ }
    applyTheme(theme);
    store.set({ theme });
    refreshMenu();
  },
  "export-view": () => { closeMenu({ restoreFocus: false }); exportView(); },
  "copy-link": () => { closeMenu({ restoreFocus: false }); copyLink(); },
  "refresh": () => { closeMenu({ restoreFocus: false }); load({ fresh: true }); },
  "load-demo": () => { closeMenu({ restoreFocus: false }); load({ demo: true }); },
  "dismiss-notice": () => store.set((s) => ({ dismissedNotice: s.source?.kind ?? "" })),
  "show-shortcuts": () => { closeMenu({ restoreFocus: false }); const b = $("moreBtn"); openMenu(b, shortcutsMenu, { id: "shortcuts", label: "Keyboard shortcuts", align: "end" }); }
};

document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-action]");
  if (!el || el.matches("input[type=checkbox]")) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  if (el.tagName === "A") return;
  e.preventDefault();
  fn(el, e);
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset?.change === "copy-who") {
    const who = memberFrom(el.value, selectBuyers(store.get().rowsVersion));
    if (who === null) return;
    el.value = who;
    setWhatIf({ who, picksAll: false });
    return;
  }
  if (el.dataset?.change === "compare") {
    const who = memberFrom(el.value, selectNames(store.get().rowsVersion));
    if (who !== null) { el.value = who; setCompare({ [el.dataset.side]: who }); }
    return;
  }
  if (el.dataset?.change === "extra") { setFilters({ [el.dataset.key]: el.value }); return; }
  if (el.matches?.("input[type=checkbox][data-action]")) actions[el.dataset.action]?.(el, e);
});
document.addEventListener("submit", (e) => {
  const form = e.target;
  if (form.dataset.form !== "custom-range") return;
  e.preventDefault();
  let from = form.elements.from.value;
  let to = form.elements.to.value;
  if (from && to && from > to) [from, to] = [to, from];
  setFilters({ range: from || to ? "custom" : "all", from, to });
  closeMenu();
});

// Tabs: arrow-key navigation per WAI-ARIA tabs pattern
$("tab-overview").parentElement.addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const ids = TABS;
  const i = ids.indexOf(store.get().tab);
  const next = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
  e.preventDefault();
  store.set({ tab: ids[next] });
  requestAnimationFrame(() => $(`tab-${ids[next]}`).focus());
});

// Search (debounced)
let searchTimer = 0;
$("searchInput").value = store.get().filters.q;
$("searchInput").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const value = e.target.value;
  searchTimer = setTimeout(() => setFilters({ q: value.trim() }), 140);
});
$("searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.target.value = ""; setFilters({ q: "" }); e.target.blur(); }
});

const pickKind = {
  member: (id) => store.set({ member: id, stock: "" }),
  stock: (id) => store.set({ stock: id, member: "" }),
  state: (id) => setFilters({ state: id }),
  industry: (id) => setFilters({ industry: id })
};
setupSearch({
  input: $("searchInput"),
  find: (q) => (store.get().loading ? [] : suggest(selectSearch(store.get().rowsVersion), q)),
  recent: () => {
    if (store.get().loading) return [];
    const ix = selectSearch(store.get().rowsVersion);
    return prefs.get(STORAGE.recent, []).map((r) => ix[r?.kind]?.find((x) => x.id === r.id)).filter(Boolean);
  },
  onPick: (x) => {
    prefs.set(STORAGE.recent, [{ kind: x.kind, id: x.id }, ...prefs.get(STORAGE.recent, []).filter((r) => r.id !== x.id)].slice(0, 6));
    clearTimeout(searchTimer);
    $("searchInput").value = "";
    setFilters({ q: "" });
    pickKind[x.kind](x.id);
  },
  onSubmit: () => { clearTimeout(searchTimer); setFilters({ q: $("searchInput").value.trim() }); store.set({ tab: "trades" }); }
});

// Global shortcuts
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
  if (e.key === "Escape" && (store.get().member || store.get().stock)) { closePanel(); return; }
  if (typing) return;
  if (e.key === "/") { e.preventDefault(); $("searchInput").focus(); $("searchInput").select(); }
  else if (e.key === "r" && !store.get().loading) actions.surprise();
  else if (e.key === "?") { e.preventDefault(); actions["show-shortcuts"](); }
  else if (TABS[+e.key - 1] && !store.get().member && !store.get().stock) store.set({ tab: TABS[+e.key - 1] });
});

// Re-render chart at the new width after resizes
let resizeTimer = 0;
let lastWidth = window.innerWidth;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (Math.abs(window.innerWidth - lastWidth) < 8) return;
    lastWidth = window.innerWidth;
    lastHTML.delete($("view-overview"));
    lastHTML.delete($("view-whatif"));
    lastHTML.delete($("view-explore"));
    lastHTML.delete($("drawerPanel"));
    render(store.get());
  }, 150);
});

/* ======================================================================
   Boot
   ====================================================================== */
mount($("refreshBtn"), icon("refresh", { size: 17 }));
mount($("shareBtn"), icon("link", { size: 17 }));
mount($("moreBtn"), icon("more", { size: 18 }));
$("footerVersion").textContent = `v${APP_VERSION} · MIT licensed`;

store.subscribe((s) => { render(s); syncURL(s); ensureHistory(s); });
render(store.get());
load();

// Exposed for debugging in the console: window.cst.state()
window.cst = { state: () => store.get(), data, version: APP_VERSION };
