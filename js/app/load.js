// Loads the data files, and the big price history only when a screen needs it.
import { ENDPOINTS } from "../config.js";
import { enrich, latestDate } from "../core/analytics.js";
import { preparePeople } from "../core/holdings.js";
import { getDemoRoster, getDemoTrades } from "../data/demo.js";
import { loadHistory, loadPrices } from "../data/prices.js";
import { createRosterIndex } from "../data/roster.js";
import { loadData } from "../data/sources.js";
import { relativeTime } from "../lib/format.js";
import { fetchJSON } from "../lib/net.js";
import { toast } from "../ui/overlays.js";
import { perfCache, selectSearch } from "./selectors.js";
import { data, store } from "./state.js";

export async function load({ fresh = false, demo = false } = {}) {
  const run = (load.run = Symbol("load")); // a newer load supersedes this one
  load.fresh = fresh;
  store.set({ loading: true, error: "", priceStatus: "loading", historyStatus: demo ? "error" : "idle", localStatus: "idle" });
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
    (window.requestIdleCallback ?? setTimeout)(() => { if (load.run === run) selectSearch(store.get().rowsVersion); }); // ready before the first keystroke
  } catch {
    if (load.run === run) store.set({ priceStatus: "error" });
  }
}

/** Copy-day prices are a separate 1 MB download, so only fetch them when something needs them. */
export async function ensureHistory(s) {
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

/** State and local statements don't depend on the trades, so they load on their own. */
export async function ensureLocal(s) {
  if (s.tab !== "local" || s.localStatus !== "idle") return;
  const run = load.run;
  store.set({ localStatus: "loading" });
  try {
    const json = await fetchJSON(ENDPOINTS.holdings, { fresh: load.fresh });
    if (run !== load.run) return;
    data.local = { people: preparePeople(json), names: json.names, reviewed: json.reviewed.WA };
    store.set({ localStatus: "ready" });
  } catch {
    if (run === load.run) store.set({ localStatus: "error" });
  }
}
