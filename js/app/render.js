// Draws the page from state. Views return markup; this decides which ones to update.
import { STALE_DATA_MS, STORAGE, UI } from "../config.js";
import { memberTopTickers, memberYears, sortRows, summarize } from "../core/analytics.js";
import { stockTimeline } from "../core/stock.js";
import { recentQuote } from "../data/prices.js";
import { DAY_MS, fmtDate, fmtInt, fmtMoney, msToISO, relativeTime } from "../lib/format.js";
import { html } from "../lib/html.js";
import { attachChartTips, monthlyTip, stockTip, valueTip } from "../ui/charts.js";
import { icon } from "../ui/icons.js";
import { countUp, enter } from "../ui/motion.js";
import { releaseFocus, trapFocus } from "../ui/overlays.js";
import { renderCompare } from "../ui/views/compare.js";
import { profilePerfSummary, renderProfile } from "../ui/views/drawer.js";
import { renderDesk } from "../ui/views/desk.js";
import { renderExplore } from "../ui/views/explore.js";
import { renderFilterbar } from "../ui/views/filterbar.js";
import { renderHero } from "../ui/views/hero.js";
import { renderLatest } from "../ui/views/latest.js";
import { renderLocal } from "../ui/views/local.js";
import { renderOverview } from "../ui/views/overview.js";
import { renderPerformance } from "../ui/views/performance.js";
import { renderStock } from "../ui/views/stock.js";
import { renderTrades } from "../ui/views/trades.js";
import { renderWhatIf } from "../ui/views/whatif.js";
import { zoomToMonth } from "./actions.js";
import { $, lastHTML, patch } from "./dom.js";
import { hover } from "./hover.js";
import { committeeName, copyView, filtered, isNew, officialTitle, perfFor, selectDesk, selectExplore, selectFeedTickers, selectIdeas, selectLatest, selectLeaderboard, selectLocal, selectMap, selectNames, selectNewCount, selectNews, selectOverview, selectPair, selectStock, selectSummary, tradeList } from "./selectors.js";
import { data, following, prefs, watchlist } from "./state.js";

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
    <button type="button" class="icon-btn" data-css="width:28px;height:28px" data-action="dismiss-notice" aria-label="Dismiss notice">${icon("x", { size: 15 })}</button></div>
  </div>`);
}

const OWN_DATA = new Set(["local", "desk"]); // tabs that aren't about trades, so the trade filters are hidden
let tabShown = "";
function renderTabs(s, rows) {
  const tabs = [
    { id: "overview", label: "Overview", i: "grid" },
    { id: "latest", label: "Latest", i: "bell", fresh: s.loading ? 0 : selectNewCount(rows) },
    { id: "trades", label: "Trades", i: "list", count: s.loading ? null : rows.length },
    { id: "explore", label: "Explore", i: "map" },
    { id: "performance", label: "Performance", i: "trophy" },
    { id: "compare", label: "Compare", i: "versus" },
    { id: "whatif", label: "What if", i: "trend" },
    { id: "local", label: "State & local", i: "landmark" },
    { id: "desk", label: "Desk", i: "scale" }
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
  const sum = s.loading || OWN_DATA.has(s.tab) ? null : selectSummary(rows);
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
    patch($("view-compare"), renderCompare({ loading: s.loading, typed: s.compare, names: s.loading ? [] : selectNames(s.rowsVersion), ideas: s.loading ? [] : selectIdeas(s.rowsVersion), ...selectPair(s, rows) }));
  } else if (s.tab === "whatif") {
    const v = copyView(s, rows);
    const el = $("view-whatif");
    const changed = patch(el, renderWhatIf({ ...v, mode: s.chartMode, width: (el.clientWidth || 1000) - 38 }));
    const wrap = changed && $("valueChart");
    if (wrap) attachChartTips(wrap, (i) => v.timeline[i], valueTip);
  } else if (s.tab === "desk") {
    const el = $("view-desk"), w = el.clientWidth || 1000;
    patch(el, renderDesk({ desk: s.desk, ...selectDesk(s.desk), width: (window.innerWidth > 1100 ? (w - 16) * (2 / 3) : w) - 38 }));
  } else if (s.tab === "local") {
    patch($("view-local"), renderLocal({ status: s.localStatus, local: s.local, ...selectLocal(s) }));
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
export function render(s) {
  const { rows, counts } = s.loading ? { rows: [], counts: null } : filtered();
  const home = s.tab === "overview";
  $("hero").hidden = !home;
  $("altTitle").hidden = home;
  if (home) patch($("hero"), renderHero({ news: s.loading ? null : selectNews(s.rowsVersion), loading: s.loading, paused: s.strip === "paused", total: s.loading ? 0 : data.rows.length }));
  const view = { explore: "Explore", compare: "Compare", latest: "Latest", trades: "Trades", performance: "Performance", whatif: "What if you'd copied them?", local: "State and local officials", desk: "Desk simulator" }[s.tab];
  document.title = [s.member || s.stock || view, "Congressional Stock Tracker"].filter(Boolean).join(" · ");
  renderHeader(s);
  renderNotice(s);
  $("filterbar").hidden = OWN_DATA.has(s.tab);
  patch($("filterbar"), renderFilterbar({ filters: s.filters, anchor: data.anchor, counts, rosterReady: s.hasCommittees, committeeName }));
  renderTabs(s, rows);
  renderActiveView(s, rows);
  renderDrawer(s);
  hover?.refresh();
  // Play the entrance once per new view, not on every star click.
  const scene = JSON.stringify([s.tab, s.filters, s.rowsVersion, s.compare]);
  if (!s.loading && scene !== lastScene) { lastScene = scene; enter($(`view-${s.tab}`)); }
}
