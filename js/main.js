// Application controller: state, data flow, rendering and user actions.
//
//   data (sources.js) ──► enrich (analytics.js) ──► rows
//   store (filters, tab, …) ──► memoized selectors ──► views (pure template functions)
//   DOM events ──► data-action dispatcher ──► store.set() ──► render() on next frame

import { APP_VERSION, RULES, STORAGE, UI } from "./config.js";
import { html, mount } from "./lib/html.js";
import { createStore, memoize } from "./lib/store.js";
import { fmtInt, fmtMoney, fmtDate, fmtPct, relativeTime, isBuy, isSell, sideLabel } from "./lib/format.js";
import { loadTrades, loadRoster } from "./data/sources.js";
import { createRosterIndex } from "./data/roster.js";
import { PARTY_FALLBACK } from "./data/party-fallback.js";
import { getDemoTrades, getDemoRoster } from "./data/demo.js";
import { hasPriceBundle, getHistory, getBenchmark, getRecent, yahooUrl } from "./data/prices.js";
import { tradeAreas, AREA_LABELS } from "./data/areas.js";
import {
  enrich, latestDate, summarize, topTickers, monthly, byParty, consensusBuys, tickerStats,
  memberYears, memberTopTickers, tradePerformance, buildLeaderboard, sortRows
} from "./core/analytics.js";
import { DEFAULT_FILTERS, applyFilters, encodeState, decodeState } from "./core/filters.js";
import { icon } from "./ui/icons.js";
import { openMenu, closeMenu, refreshMenu } from "./ui/menu.js";
import { toast, setupHoverCard, trapFocus, releaseFocus } from "./ui/overlays.js";
import { attachChartTips, monthlyTip, sparkline } from "./ui/charts.js";
import { renderFilterbar, partyMenu, dateMenu, moreMenu, sourceMenu, shortcutsMenu } from "./ui/views/filterbar.js";
import { renderOverview } from "./ui/views/overview.js";
import { renderTrades } from "./ui/views/trades.js";
import { renderPerformance } from "./ui/views/performance.js";
import { renderProfile, profilePerfSummary } from "./ui/views/drawer.js";

const $ = (id) => document.getElementById(id);

/* ======================================================================
   Persistent preferences
   ====================================================================== */
const prefs = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } }
};

let watchlist = new Set(prefs.get(STORAGE.watchlist, []));
const savedTheme = (() => { try { return localStorage.getItem(STORAGE.theme) || "system"; } catch { return "system"; } })();

/* ======================================================================
   Data held outside the store (large, changes rarely)
   ====================================================================== */
const data = {
  trades: [],          // normalized Trade[]
  rows: [],            // enriched Row[]
  roster: null,        // real roster (null until loaded)
  index: null,         // roster index currently in use
  earliest: "",
  anchor: "",
  loadController: null
};

const perfResults = new Map(); // tradeKey → {ret, bench, edge} | null
const perfPending = new Set();
const recentPrices = new Map(); // ticker → recent quote | null
const tradeKey = (r) => `${r.ticker}|${r.date}|${isSell(r.type) ? "s" : "b"}`;
const perfFor = (r) => perfResults.get(tradeKey(r));

/* ======================================================================
   Store
   ====================================================================== */
const initial = decodeState(location.hash);
const store = createStore({
  ...initial,
  trades: { ...initial.trades, sort: { key: "date", dir: -1 } },
  topSort: { key: "volume", dir: -1 },
  lbSort: { key: "rank", dir: 1 },
  theme: savedTheme,
  chartMode: "chart",
  loading: true,
  progress: "",
  source: null,
  rosterStatus: "loading",
  rowsVersion: 0,
  watchVersion: 0,
  perfTick: 0,
  dismissedNotice: "",
  lb: { status: "idle", cap: 0, done: 0, total: 0, rows: [], note: "" }
});

/* ======================================================================
   Selectors (memoized on input identity)
   ====================================================================== */
const selectScoped = memoize((rowsVersion, filters, watchVersion) =>
  applyFilters(data.rows, filters, { anchor: data.anchor, watchlist }));

const selectToggleCounts = memoize((rowsVersion, filters, watchVersion) => {
  const base = applyFilters(data.rows, { ...filters, watch: false, late: false, overlap: false }, { anchor: data.anchor, watchlist });
  let late = 0, overlap = 0, watch = 0;
  for (const r of base) { if (r.late) late++; if (r.overlap.length) overlap++; if (watchlist.has(r.ticker)) watch++; }
  return { late, overlap, watch };
});

/** Chart the whole selected span, within limits. */
function chartMonths(rows, anchor) {
  if (!anchor) return UI.chartMinMonths;
  let first = anchor;
  for (const r of rows) if (r.date < first) first = r.date;
  const span = (+anchor.slice(0, 4) - +first.slice(0, 4)) * 12 + (+anchor.slice(5, 7) - +first.slice(5, 7)) + 1;
  return Math.min(UI.chartMaxMonths, Math.max(UI.chartMinMonths, span));
}

const selectOverview = memoize((scoped, topSort) => {
  const anchor = latestDate(scoped);
  return {
    anchor,
    summary: summarize(scoped),
    monthly: monthly(scoped, anchor, chartMonths(scoped, anchor)),
    parties: byParty(scoped),
    consensus: consensusBuys(scoped, anchor),
    top: sortRows(topTickers(scoped, 20), topSort)
  };
});

const selectTrades = memoize((scoped, side, outliers, sort, perfTick) => {
  let rows = scoped;
  if (side === "buy") rows = rows.filter((r) => isBuy(r.type));
  else if (side === "sell") rows = rows.filter((r) => isSell(r.type));
  if (outliers) rows = rows.filter((r) => r.z >= RULES.outlierZ);
  return sortRows(rows, sort, { perf: (r) => perfFor(r)?.edge ?? null });
});

const scoped = () => { const s = store.get(); return selectScoped(s.rowsVersion, s.filters, s.watchVersion); };
const tradesSortTick = (s) => (s.trades.sort.key === "perf" ? s.perfTick : 0);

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
  const kind = s.loading ? "loading" : src?.kind ?? "loading";
  const label = s.loading ? (s.progress || "Loading…") : src ? `${src.label}${src.asOf ? ` · ${relativeTime(src.asOf)}` : ""}` : "—";
  patch($("sourceBtn"), html`<span class="dot dot--${kind}"></span><span id="sourceLabel">${label}</span>${icon("chevronDown", { size: 13 })}`);
  $("refreshBtn").classList.toggle("is-spinning", s.loading);
}

function renderNotice(s) {
  const kind = s.source?.kind;
  if (s.loading || !kind || !["demo", "archive", "cache"].includes(kind) || s.dismissedNotice === kind) { patch($("notice"), ""); return; }
  const body = {
    demo: html`<strong>You're looking at sample data.</strong> The live sources didn't respond, so the members and trades below are fictional. They're here to show how the tracker works.`,
    archive: html`<strong>Showing an archived copy (2023–24).</strong> The daily snapshot and the live API were unavailable, so this is historical data from the House &amp; Senate Stock Watcher projects.`,
    cache: html`<strong>Showing a saved copy</strong> from ${relativeTime(s.source.asOf)}. Live sources didn't respond.`
  }[kind];
  patch($("notice"), html`<div class="notice notice--${kind === "demo" ? "demo" : "warn"}">
    ${icon(kind === "demo" ? "info" : "alert", { size: 16 })}<div class="notice__body">${body}</div>
    <div class="notice__actions"><button type="button" class="btn btn--sm" data-action="refresh">${icon("refresh", { size: 13 })}Try again</button>
    <button type="button" class="icon-btn" style="width:28px;height:28px" data-action="dismiss-notice" aria-label="Dismiss notice">${icon("x", { size: 15 })}</button></div>
  </div>`);
}

function renderTabs(s, sc) {
  const tabs = [
    { id: "overview", label: "Overview", i: "grid" },
    { id: "trades", label: "Trades", i: "list", count: s.loading ? null : sc.length },
    { id: "performance", label: "Performance", i: "trophy" }
  ];
  for (const t of tabs) {
    const el = $(`tab-${t.id}`);
    const selected = s.tab === t.id;
    el.setAttribute("aria-selected", String(selected));
    el.tabIndex = selected ? 0 : -1;
    patch(el, html`${icon(t.i, { size: 15 })}${t.label}${t.count !== undefined && t.count !== null ? html`<span class="tab__count">${fmtInt(t.count)}</span>` : ""}`);
    $(`view-${t.id}`).hidden = !selected;
  }
  const sum = s.loading ? null : selectOverview(sc, s.topSort).summary;
  patch($("tabsMeta"), sum ? html`<strong>${fmtInt(sum.count)}</strong> filings · <strong>${fmtInt(sum.members)}</strong> members · <strong>${fmtMoney(sum.volume)}</strong> est. volume` : "");
}

function chartWidth() {
  const el = $("monthlyChart");
  if (el?.clientWidth) return el.clientWidth;
  const view = $("view-overview");
  const w = view?.clientWidth || 1000;
  return window.innerWidth > 1100 ? (w - 16) * (2 / 3) - 38 : w - 38;
}

function renderActiveView(s, sc) {
  if (s.tab === "overview") {
    const ov = selectOverview(sc, s.topSort);
    const changed = patch($("view-overview"), renderOverview({
      ...ov, watchlist, sort: s.topSort, chartMode: s.chartMode, chartWidth: chartWidth(),
      rosterReady: s.rosterStatus === "ready" || data.index?.demo, loading: s.loading,
      partyOf: (m) => sc.find((r) => r.member === m)?.party ?? "N/A"
    }));
    if (changed) {
      const wrap = $("monthlyChart");
      if (wrap) attachChartTips(wrap, (i) => ov.monthly[i], monthlyTip);
    }
  } else if (s.tab === "trades") {
    const list = selectTrades(sc, s.trades.side, s.trades.outliers, s.trades.sort, tradesSortTick(s));
    const pageCount = Math.max(1, Math.ceil(list.length / UI.tradesPageSize));
    const pageNo = Math.min(s.trades.page, pageCount);
    const rows = list.slice((pageNo - 1) * UI.tradesPageSize, pageNo * UI.tradesPageSize);
    patch($("view-trades"), renderTrades({
      page: { rows, size: UI.tradesPageSize }, total: list.length, pageCount,
      trades: { ...s.trades, page: pageNo }, watchlist, perfFor, loading: s.loading, now: Date.now()
    }));
    if (!s.loading) requestPerf(rows);
  } else {
    patch($("view-performance"), renderPerformance({ lb: s.lb, sort: s.lbSort, buysInScope: sc.filter((r) => isBuy(r.type)).length }));
  }
}

function renderDrawer(s) {
  const drawer = $("drawer");
  if (!s.member || s.loading) {
    if (!drawer.hidden) { drawer.hidden = true; document.body.style.overflow = ""; releaseFocus($("drawerPanel")); lastHTML.delete($("drawerPanel")); }
    return;
  }
  const rows = data.rows.filter((r) => r.member === s.member).sort((a, b) => (a.date < b.date ? 1 : -1));
  const chamber = rows[0]?.chamber;
  const leg = data.index?.find(s.member, chamber) ?? null;
  const recentBuys = rows.filter((r) => isBuy(r.type)).slice(0, 25);
  const shown = rows.slice(0, UI.profileTradeRows);
  const opening = drawer.hidden;
  patch($("drawerPanel"), renderProfile({
    name: s.member, rows, summary: summarize(rows), leg,
    committees: data.index?.committees(leg) ?? [],
    rosterStatus: data.index?.demo ? "ready" : s.rosterStatus,
    years: memberYears(rows), topTickers: memberTopTickers(rows, 6), perfFor,
    perfSummary: profilePerfSummary(recentBuys.map((r) => ({ row: r, perf: perfFor(r) })))
  }));
  if (opening) {
    drawer.hidden = false;
    document.body.style.overflow = "hidden";
    trapFocus($("drawerPanel"));
    $("drawerPanel").querySelector(".drawer__close")?.focus({ preventScroll: true });
  }
  requestPerf([...shown, ...recentBuys]);
}

function render(s) {
  const sc = s.loading ? [] : scoped();
  renderHeader(s);
  renderNotice(s);
  patch($("filterbar"), renderFilterbar({
    filters: s.filters, anchor: data.anchor,
    counts: s.loading ? { late: null, overlap: null, watch: null } : selectToggleCounts(s.rowsVersion, s.filters, s.watchVersion),
    rosterReady: !s.loading && (s.rosterStatus === "ready" || !!data.index?.demo)
  }));
  renderTabs(s, sc);
  renderActiveView(s, sc);
  renderDrawer(s);
  hover?.refresh();
}

/* ======================================================================
   URL sync
   ====================================================================== */
let lastHash = location.hash.replace(/^#/, "");
function syncURL(s) {
  const hash = encodeState(s);
  if (hash === lastHash) return;
  lastHash = hash;
  try { history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search); } catch { /* sandboxed */ }
}
window.addEventListener("hashchange", () => {
  const next = location.hash.replace(/^#/, "");
  if (next === lastHash) return;
  lastHash = next;
  const d = decodeState(next);
  store.set((s) => ({ ...d, trades: { ...d.trades, sort: s.trades.sort } }));
  $("searchInput").value = d.filters.q;
});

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
function setRows(trades) {
  data.trades = trades;
  data.rows = enrich(trades, { index: data.index, partyFallback: PARTY_FALLBACK });
  data.anchor = latestDate(data.rows);
  data.earliest = data.rows.reduce((m, r) => (r.date && (!m || r.date < m) ? r.date : m), "");
}

async function load({ force = false, demo = false } = {}) {
  data.loadController?.abort();
  const controller = new AbortController();
  data.loadController = controller;
  store.set({ loading: true, progress: "" });
  try {
    const result = demo
      ? { rows: getDemoTrades(), source: { kind: "demo", label: "Sample data", detail: "Fictional members and trades, for exploring the features", asOf: null } }
      : await loadTrades({ force, signal: controller.signal, onProgress: (msg) => store.set({ progress: msg }) });
    if (controller.signal.aborted) return;
    const isDemo = result.source.kind === "demo";
    data.index = isDemo ? Object.assign(createRosterIndex(getDemoRoster()), { demo: true }) : data.roster ? createRosterIndex(data.roster) : null;
    setRows(result.rows);
    perfResults.clear();
    store.set((s) => ({
      loading: false, progress: "", source: result.source, rowsVersion: s.rowsVersion + 1, dismissedNotice: "",
      lb: { ...s.lb, status: "idle", rows: [], note: "", done: 0, total: 0 }
    }));
    if (force && !isDemo) toast(result.source.kind === "live" ? "Live data loaded" : `Live API unavailable · showing ${result.source.label.toLowerCase()}`, result.source.kind === "live" ? "check" : "info");
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error(err);
    store.set({ loading: false, progress: "" });
    toast("Couldn't load data", "alert");
  }
}

async function initRoster() {
  const roster = await loadRoster();
  data.roster = roster;
  if (!roster) { store.set({ rosterStatus: "error" }); return; }
  if (!data.index?.demo && data.trades.length) {
    data.index = createRosterIndex(roster);
    setRows(data.trades);
    store.set((s) => ({ rosterStatus: "ready", rowsVersion: s.rowsVersion + 1 }));
  } else {
    store.set({ rosterStatus: "ready" });
  }
}

/* ======================================================================
   Performance (prices)
   ====================================================================== */
let perfFlush = 0;
function bumpPerf() {
  if (perfFlush) return;
  perfFlush = requestAnimationFrame(() => { perfFlush = 0; store.set((s) => ({ perfTick: s.perfTick + 1 })); });
}

function requestPerf(rows) {
  for (const r of rows) {
    if (!isBuy(r.type) && !isSell(r.type)) continue;
    const k = tradeKey(r);
    if (perfResults.has(k) || perfPending.has(k)) continue;
    perfPending.add(k);
    Promise.all([getHistory(r.ticker, r.date), getBenchmark(data.earliest)]).then(([hist, bench]) => {
      perfResults.set(k, tradePerformance(r, hist, bench));
      perfPending.delete(k);
      bumpPerf();
    });
  }
}

async function buildLeaderboardNow() {
  const s0 = store.get();
  const buys = scoped().filter((r) => isBuy(r.type) && r.ticker !== "--");
  if (!buys.length) return;
  const counts = new Map();
  const firstDate = new Map();
  for (const r of buys) {
    counts.set(r.ticker, (counts.get(r.ticker) ?? 0) + 1);
    if (!firstDate.has(r.ticker) || r.date < firstDate.get(r.ticker)) firstDate.set(r.ticker, r.date);
  }
  const tickers = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, s0.lb.cap || ((await hasPriceBundle()) ? Infinity : 50)); // live pricing is slow, so cap it
  const runId = Symbol("lb");
  buildLeaderboardNow.current = runId;
  const setLb = (patchLb) => store.set((s) => ({ lb: { ...s.lb, ...patchLb } }));
  setLb({ status: "running", done: 0, total: tickers.length + 1, note: "Loading S&P 500 benchmark…" });

  const bench = await getBenchmark(data.earliest);
  if (buildLeaderboardNow.current !== runId) return;
  if (!bench) { setLb({ status: "error", note: "Couldn't load S&P 500 prices. The price sources may be rate-limiting; try again in a minute." }); return; }

  let done = 1, failed = 0;
  const hists = new Map();
  await Promise.all(tickers.map((t) => getHistory(t, firstDate.get(t)).then((h) => {
    hists.set(t, h);
    if (!h) failed++;
    done++;
    if (buildLeaderboardNow.current === runId && done % 25 === 0) setLb({ done, note: `Priced ${done - 1} of ${tickers.length} tickers…` });
  })));
  if (buildLeaderboardNow.current !== runId) return;

  const priced = new Set(tickers);
  const entries = buys.filter((r) => priced.has(r.ticker)).map((row) => {
    const perf = tradePerformance(row, hists.get(row.ticker), bench);
    perfResults.set(tradeKey(row), perf);
    return { row, perf };
  });
  const rows = buildLeaderboard(entries);
  const scoredBuys = entries.filter((e) => e.perf).length;
  setLb({
    status: "done", rows,
    note: `${fmtInt(rows.length)} members ranked from ${fmtInt(scoredBuys)} priced buys across ${fmtInt(tickers.length - failed)} tickers${failed ? ` (${failed} had no price data)` : ""}.`
  });
  bumpPerf();
}

/* ======================================================================
   Hover card
   ====================================================================== */
const hover = setupHoverCard({
  render(t) {
    const st = tickerStats(scoped().length ? scoped() : data.rows, t);
    const recent = recentPrices.get(t);
    const areas = tradeAreas({ ticker: t, company: st.company, sector: data.rows.find((r) => r.ticker === t)?.sector });
    const filtered = store.get().filters.ticker === t;
    return html`
      <div class="hovercard__head"><span class="hovercard__ticker">${t}</span>${areas.length ? html`<span class="flag" style="background:var(--surface-3);color:var(--text-2)">${areas.map((a) => AREA_LABELS[a]).join(" · ")}</span>` : ""}</div>
      <div class="hovercard__company">${st.company || "—"}</div>
      <div class="hovercard__price">${recent === undefined ? html`<span class="skel" style="width:110px;height:18px"></span>`
        : recent ? html`<strong>$${recent.price.toFixed(2)}</strong><span class="${recent.changePct >= 0 ? "is-pos" : "is-neg"}">${fmtPct(recent.changePct)} 1M</span>`
        : html`<span class="is-muted">Price unavailable</span>`}</div>
      <div class="hovercard__spark">${recent === undefined ? html`<span class="skel" style="width:100%;height:40px"></span>` : recent ? sparkline(recent.closes) : ""}</div>
      <dl>
        <dt>Filings in view</dt><dd>${fmtInt(st.filings)}</dd>
        <dt>Members</dt><dd>${fmtInt(st.memberCount)}</dd>
        <dt>Buys / sells</dt><dd><span class="is-pos">${st.buys}</span> / <span class="is-neg">${st.sells}</span></dd>
        <dt>Est. volume</dt><dd>${fmtMoney(st.volume)}</dd>
        <dt>Last filing</dt><dd>${fmtDate(st.last)}</dd>
      </dl>
      <div class="hovercard__actions">
        <button type="button" class="btn btn--sm" data-action="${filtered ? "clear-ticker" : "filter-ticker"}" data-ticker="${t}">${icon("filter", { size: 13 })}${filtered ? "Clear filter" : "Filter"}</button>
        <button type="button" class="btn btn--sm" data-action="toggle-watch" data-ticker="${t}">${icon("star", { size: 13 })}${watchlist.has(t) ? "Unwatch" : "Watch"}</button>
        <a class="btn btn--sm" href="${yahooUrl(t)}" target="_blank" rel="noopener noreferrer">Yahoo ${icon("external", { size: 12 })}</a>
      </div>
      ${recent && !recent.live ? html`<div class="hovercard__note">Price from the daily snapshot</div>` : ""}`;
  },
  onShow(t, rerender) {
    if (recentPrices.has(t)) return;
    getRecent(t).then((r) => { recentPrices.set(t, r); rerender(); });
  }
});

/* ======================================================================
   Export
   ====================================================================== */
function downloadCSV(filename, header, rows) {
  const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportView() {
  const s = store.get();
  const sc = scoped();
  if (s.tab === "performance") {
    if (s.lb.status !== "done") { toast("Build the leaderboard first", "info"); return; }
    downloadCSV("congress-performance.csv", ["Rank", "Member", "Party", "Chamber", "Priced buys", "Avg return", "Avg S&P", "Excess", "Beat rate"],
      sortRows(s.lb.rows, s.lbSort).map((r) => [r.rank, r.member, r.party, r.chamber, r.n, r.avgRet.toFixed(4), r.avgBench.toFixed(4), r.excess.toFixed(4), r.beatRate.toFixed(3)]));
  } else if (s.tab === "trades") {
    const list = selectTrades(sc, s.trades.side, s.trades.outliers, s.trades.sort, tradesSortTick(s));
    downloadCSV("congress-trades.csv",
      ["Trade date", "Filed", "Days to file", "Late", "Member", "Party", "Chamber", "Ticker", "Asset", "Type", "Amount (midpoint)", "Size z", "Committee overlap", "Return since trade", "S&P since trade"],
      list.map((r) => { const p = perfFor(r); return [r.date, r.filed, r.delayDays ?? "", r.late ? "yes" : "", r.member, r.party, r.chamber, r.ticker, r.company, sideLabel(r.type), r.amount, r.z.toFixed(2), r.overlap.map((o) => o.name).join("; "), p ? p.ret.toFixed(4) : "", p ? p.bench.toFixed(4) : ""]; }));
  } else {
    const top = selectOverview(sc, s.topSort).top;
    downloadCSV("congress-top-tickers.csv", ["Rank", "Ticker", "Asset", "Members", "Buys", "Sells", "Buy volume", "Sell volume", "Net flow", "Last trade"],
      top.map((t) => [t.rank, t.ticker, t.company, t.memberCount, t.buys, t.sells, t.buyVol, t.sellVol, t.net, t.last]));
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
const setFilters = (patchF) => store.set((s) => ({
  filters: { ...s.filters, ...patchF },
  trades: { ...s.trades, page: 1 },
  lb: s.lb.status === "done" ? { ...s.lb, note: "Filters changed since this was built. Rebuild to update." } : s.lb
}));
const toggleSort = (current, key, defaultDir = -1) => (current.key === key ? { key, dir: -current.dir } : { key, dir: ["member", "ticker", "company", "chamber", "rank"].includes(key) ? 1 : defaultDir });

const MENUS = {
  party: { render: () => partyMenu(store.get().filters), label: "Party" },
  date: { render: () => dateMenu(store.get().filters, data.anchor, { first: data.earliest, last: data.anchor }), label: "Date range", role: "dialog" },
  more: { render: () => moreMenu({ theme: store.get().theme, sourceKind: store.get().source?.kind }), label: "More options", align: "end" },
  source: { render: () => { const s = store.get(); return sourceMenu({ source: s.source, loading: s.loading, rowCount: data.rows.length, roster: data.index?.demo ? "ready" : s.rosterStatus }); }, label: "Data source" },
  shortcuts: { render: shortcutsMenu, label: "Keyboard shortcuts", align: "end" }
};

const actions = {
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
  "set-tab": (el) => { store.set({ tab: el.dataset.value }); },
  "set-side": (el) => store.set((s) => ({ trades: { ...s.trades, side: el.dataset.value, page: 1 } })),
  "toggle-outliers": (el) => store.set((s) => ({ trades: { ...s.trades, outliers: el.checked, page: 1 } })),
  "page": (el) => { store.set((s) => ({ trades: { ...s.trades, page: Math.max(1, +el.dataset.value) } })); $("view-trades").scrollIntoView({ block: "nearest" }); },
  "sort-trades": (el) => store.set((s) => ({ trades: { ...s.trades, sort: toggleSort(s.trades.sort, el.dataset.key), page: 1 } })),
  "sort-top": (el) => store.set((s) => ({ topSort: toggleSort(s.topSort, el.dataset.key) })),
  "sort-lb": (el) => store.set((s) => ({ lbSort: toggleSort(s.lbSort, el.dataset.key) })),
  "open-member": (el) => { hover.hide(); store.set({ member: el.dataset.member }); },
  "close-drawer": () => store.set({ member: "" }),
  "toggle-chart-mode": () => store.set((s) => ({ chartMode: s.chartMode === "chart" ? "table" : "chart" })),
  "set-lb-cap": (el) => store.set((s) => ({ lb: { ...s.lb, cap: +el.dataset.value } })),
  "build-leaderboard": () => buildLeaderboardNow(),
  "set-theme": (el) => {
    const theme = el.dataset.value;
    try { localStorage.setItem(STORAGE.theme, theme); } catch { /* ignore */ }
    applyTheme(theme);
    store.set({ theme });
    refreshMenu();
  },
  "export-view": () => { closeMenu({ restoreFocus: false }); exportView(); },
  "copy-link": () => { closeMenu({ restoreFocus: false }); copyLink(); },
  "refresh": () => { closeMenu({ restoreFocus: false }); load({ force: true }); },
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
  const ids = ["overview", "trades", "performance"];
  const i = ids.indexOf(store.get().tab);
  const next = e.key === "Home" ? 0 : e.key === "End" ? 2 : (i + (e.key === "ArrowRight" ? 1 : -1) + 3) % 3;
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

// Global shortcuts
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
  if (e.key === "Escape" && store.get().member) { store.set({ member: "" }); return; }
  if (typing) return;
  if (e.key === "/") { e.preventDefault(); $("searchInput").focus(); $("searchInput").select(); }
  else if (e.key === "?") { e.preventDefault(); actions["show-shortcuts"](); }
  else if (["1", "2", "3"].includes(e.key) && !store.get().member) store.set({ tab: ["overview", "trades", "performance"][+e.key - 1] });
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

store.subscribe((s) => { render(s); syncURL(s); });
render(store.get());
initRoster();
load();

// Exposed for debugging in the console: window.cst.state()
window.cst = { state: () => store.get(), data, version: APP_VERSION };
