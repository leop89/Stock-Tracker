// Everything the app remembers: saved preferences, loaded data and the store.
import { STORAGE, UI } from "../config.js";
import { decodeState } from "../core/filters.js";
import { createStore } from "../lib/store.js";

export const prefs = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } }
};

export const watchlist = new Set(prefs.get(STORAGE.watchlist, [])); // tickers
export const following = new Set(prefs.get(STORAGE.members, [])); // members
// What counts as new is fixed when the page opens, so it stays marked while you read.
export const lastSeen = prefs.get(STORAGE.lastSeen, "");
const savedTheme = (() => { try { return localStorage.getItem(STORAGE.theme) || "system"; } catch { return "system"; } })();

/** Loaded data, kept outside the store because it is large and changes rarely. */
export const data = {
  rows: [],            // enriched Row[]
  index: null,         // roster index
  officials: {},       // executive branch: {name: {title, agency, former}}
  prices: null,        // {TICKER: {t, c}} once loaded
  signals: null,       // today's top buy signals and their track record
  history: null,       // {TICKER: {t, c, m0, m}}, loaded when the What if tab first opens
  local: null,         // state and local officials: {people, names, reviewed}, loaded when that tab first opens
  earliest: "",
  anchor: ""
};

/** A fresh made-up market for the Desk tab, with nothing tried yet. */
export const newMarket = (market = 1 + Math.floor(Math.random() * 9999)) => ({ market, record: [], revealed: false });

export const initial = decodeState(location.hash);
export const store = createStore({
  ...initial,
  trades: { ...initial.trades, sort: { key: "date", dir: -1 } },
  topSort: { key: "volume", dir: -1 },
  lbSort: { key: "rank", dir: 1 },
  lbAll: false,
  whatif: { ...initial.whatif, rankSort: { key: "rank", dir: 1 }, pickSort: { key: "gain", dir: -1 }, rankAll: false, picksAll: false },
  local: { ...initial.local, sort: { key: "office", dir: 1 }, shown: UI.localPageSize, open: [] },
  desk: {
    ...newMarket(initial.desk.market), idea: { kind: "momentum", days: 5, fast: 10, slow: 50, side: 1 },
    gate: { equity: "100000", entry: "100", stop: "95", qty: "50", open: "2", pnl: "-300", kill: false }
  },
  localStatus: "idle", // idle | loading | ready | error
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
