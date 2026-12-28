// What buttons and menus do. Markup names an action with data-action; this maps names to code.
import { SITE_URL, STORAGE, UI } from "../config.js";
import { ALL_FEED, memberFeed, opml, tickerFeed } from "../core/feeds.js";
import { MENU } from "../core/desk.js";
import { DEFAULT_FILTERS, encodeState } from "../core/filters.js";
import { LEVELS, PLACES } from "../core/holdings.js";
import { areaLabel } from "../data/areas.js";
import { stateName } from "../data/states.js";
import { fmtInt, fmtMonth, msToISO } from "../lib/format.js";
import { closeMenu, openMenu, refreshMenu } from "../ui/menu.js";
import { toast } from "../ui/overlays.js";
import { dateMenu, extraMenu, moreMenu, partyMenu, rangeLabel, shortcutsMenu, sourceMenu } from "../ui/views/filterbar.js";
import { alertsMenu } from "../ui/views/latest.js";
import { $ } from "./dom.js";
import { copyLink, download, exportView } from "./download.js";
import { hover } from "./hover.js";
import { load } from "./load.js";
import { committeeName, judgeIdeas, selectCommittees, selectFeedTickers, selectSearch } from "./selectors.js";
import { data, following, newMarket, prefs, store, watchlist } from "./state.js";
import { closePanel } from "./url.js";

const media = matchMedia("(prefers-color-scheme: light)");
function applyTheme(theme) {
  const resolved = theme === "system" ? (media.matches ? "light" : "dark") : theme;
  document.documentElement.dataset.theme = resolved;
}
media.addEventListener?.("change", () => applyTheme(store.get().theme));

export const setFilters = (patchF) => store.set((s) => ({ filters: { ...s.filters, ...patchF }, trades: { ...s.trades, page: 1 }, latest: { shown: UI.latestPageSize, open: [] } }));
const toggleSort = (current, key, defaultDir = -1) => (current.key === key ? { key, dir: -current.dir } : { key, dir: ["member", "ticker", "company", "chamber", "rank", "name", "office"].includes(key) ? 1 : defaultDir });

export const setLocal = (p) => store.set((s) => ({ local: { ...s.local, shown: UI.localPageSize, open: [], ...p } }));
export const setDesk = (p) => store.set((s) => ({ desk: { ...s.desk, ...p } }));
/** Change part of the idea being built, keeping it on the menu. */
export const setIdea = (p) => store.set((s) => {
  const idea = { ...s.desk.idea, ...p };
  idea.days = Math.min(200, Math.max(1, Math.round(+idea.days) || s.desk.idea.days));
  return { desk: { ...s.desk, idea } };
});
const ideaName = ({ kind, days, fast, slow, side }) => (kind === "momentum" ? `momentum_${days}_${side}` : `cross_${fast}_${slow}_${side}`);
function testIdeas(names) {
  const d = store.get().desk;
  if (d.revealed) return;
  if (names.length === 1 && d.record.some((r) => r.searched === 1 && r.name === names[0])) { toast("That idea is already on the record", "info"); return; }
  setDesk({ record: [...d.record, judgeIdeas(d, names)] });
}
export const setWhatIf = (p) => store.set((s) => ({ whatif: { ...s.whatif, ...p } }));

const watchlistFeeds = () => {
  const has = selectFeedTickers(store.get().rowsVersion);
  return [
    ...[...following].map((m) => ({ title: `${m}: stock trades`, url: SITE_URL + memberFeed(m) })),
    ...[...watchlist].filter((t) => has.has(t)).map((t) => ({ title: `${t}: disclosed trades`, url: SITE_URL + tickerFeed(t) }))
  ];
};

/** Chart months are clickable: show just that month, then select it again to go back to the earlier dates. */
let beforeZoom = null;
export function zoomToMonth(d) {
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
  if (s.tab === "local" && !s.member && !s.stock) return [s.local.held && `Who owns ${s.local.held}`, s.local.find && `“${s.local.find}”`, PLACES[s.local.place], LEVELS[s.local.level]].filter(Boolean).join(", ") || "State & local";
  const parts = [s.member || s.stock, s.tab === "compare" && s.compare.a && s.compare.b ? `${s.compare.a} vs ${s.compare.b}` : "", s.tab === "whatif" && s.whatif.who ? `Copying ${s.whatif.who}` : "", f.q && `“${f.q}”`, f.ticker, { house: "House", senate: "Senate", executive: "Executive" }[f.chamber], { D: "Democrats", R: "Republicans", I: "Independents" }[f.party],
    f.state && stateName(f.state), f.industry && areaLabel(f.industry), f.committee && committeeName(f.committee), f.size !== "0" && `$${fmtInt(+f.size)}+`, f.watch && "Watchlist", f.late && "Late", f.overlap && "Overlap", f.range !== "all" && rangeLabel(f, data.anchor)].filter(Boolean);
  return parts.join(", ") || { latest: "Latest", trades: "Trades", explore: "Explore", performance: "Performance", compare: "Compare", whatif: "What if", local: "State & local", desk: `Desk, market ${s.desk.market}` }[s.tab] || "";
}

const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];
/** Set one or both sides. Picking someone already on the other side swaps the two. */
export const setCompare = (p) => store.set((s) => {
  const next = { ...s.compare, ...p };
  if (next.a && next.a === next.b) { if ("a" in p) next.b = s.compare.a === next.a ? "" : s.compare.a; else next.a = s.compare.b === next.b ? "" : s.compare.b; }
  return { tab: "compare", member: "", stock: "", compare: next };
});
/** The full name for something typed into a member box; tells the visitor when it's unclear. */
export function memberFrom(text, names) {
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

export const actions = {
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
  "set-place": (el) => setLocal({ place: el.dataset.value }),
  "set-held": (el) => setLocal({ held: store.get().local.held === el.dataset.value ? "" : el.dataset.value }),
  "reset-local": () => setLocal({ place: "all", level: "all", held: "", find: "" }),
  "sort-local": (el) => setLocal({ sort: toggleSort(store.get().local.sort, el.dataset.key) }),
  "more-officials": () => { const { shown, open } = store.get().local; setLocal({ shown: shown + UI.localPageSize, open }); },
  "toggle-official": (el) => { const { shown, open } = store.get().local, k = el.dataset.key; setLocal({ shown, open: open.includes(k) ? open.filter((x) => x !== k) : [...open, k] }); },
  "retry-local": () => store.set({ localStatus: "idle" }),
  "desk-test": () => testIdeas([ideaName(store.get().desk.idea)]),
  "desk-random": () => {
    const name = pickRandom(MENU), [kind, a, b, c] = name.split("_");
    setIdea(kind === "momentum" ? { kind, days: +a, side: +b } : { kind, fast: +a, slow: +b, side: +c });
    testIdeas([name]);
  },
  "desk-all": () => { if (store.get().desk.record.some((r) => r.searched > 1)) toast("All 2,000 are already on the record", "info"); else testIdeas(MENU); },
  "desk-reveal": () => setDesk({ revealed: true }),
  "desk-new": () => setDesk(newMarket()),
  "desk-kill": () => { const { gate } = store.get().desk; setDesk({ gate: { ...gate, kill: !gate.kill } }); },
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
