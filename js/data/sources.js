// Data loading with graceful degradation. Order of preference:
//   1. Same-origin snapshot (data/*.json), refreshed daily by a GitHub Action
//   2. Live Capitol Trades API (direct, then CORS proxies)
//   3. Archived House/Senate Stock Watcher snapshots (Wayback Machine)
//   4. Last good copy in localStorage
//   5. Fictional sample data
import { ENDPOINTS, STORAGE, TTL } from "../config.js";
import { fetchJSON, fetchViaProxies } from "../lib/net.js";
import { makeTrade, normalizeCapitolTrades, normalizeHouse, normalizeSenate, unwrapRows } from "./normalize.js";
import { compactRoster } from "./roster.js";
import { unpackTrades } from "./archive.js";
import { getDemoTrades } from "./demo.js";

/** @typedef {{kind:"snapshot"|"live"|"archive"|"cache"|"demo", label:string, detail:string, asOf:?number}} Source */

const storage = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota or privacy mode */ } }
};

async function loadSnapshot(signal) {
  const [json, archive] = await Promise.all([
    fetchJSON(ENDPOINTS.snapshotTrades, { timeout: 30_000, signal }),
    fetchJSON(ENDPOINTS.snapshotArchive, { timeout: 30_000, signal }).catch(() => null)
  ]);
  const recent = (json?.rows ?? []).map(makeTrade).filter((t) => t.date && t.ticker !== "--");
  if (!recent.length) throw new Error("Snapshot is empty");
  const rows = recent.concat(unpackTrades(archive));
  const asOf = Date.parse(json.generatedAt) || null;
  return { rows, source: { kind: "snapshot", label: "Daily snapshot", detail: archive ? "Capitol Trades for recent filings, plus the official-filings archive" : "Capitol Trades only (the archive didn't load)", asOf } };
}

async function loadCapitolTrades(signal, onProgress) {
  const pageSize = 100;
  let all = [];
  for (let page = 1; page <= 10; page++) {
    onProgress?.(`Fetching live filings (page ${page})…`);
    const json = await fetchViaProxies(`${ENDPOINTS.capitolTrades}?page=${page}&pageSize=${pageSize}`, { signal });
    const rows = json?.data ?? [];
    if (!rows.length) break;
    all = all.concat(rows);
    const total = json?.meta?.paging?.totalPages;
    if (total && page >= total) break;
  }
  const rows = normalizeCapitolTrades(all);
  if (!rows.length) throw new Error("Capitol Trades returned no usable rows");
  return { rows, source: { kind: "live", label: "Live", detail: "Capitol Trades API, fetched just now", asOf: Date.now() } };
}

async function loadArchive(signal, onProgress) {
  onProgress?.("Fetching archived House & Senate filings…");
  const [house, senate] = await Promise.all([
    fetchViaProxies(ENDPOINTS.waybackHouse, { signal }).catch(() => null),
    fetchViaProxies(ENDPOINTS.waybackSenate, { signal }).catch(() => null)
  ]);
  const rows = [...normalizeHouse(unwrapRows(house)), ...normalizeSenate(unwrapRows(senate))];
  if (!rows.length) throw new Error("Archive returned no usable rows");
  return { rows, source: { kind: "archive", label: "Archive", detail: "House & Senate Stock Watcher, Wayback Machine copy (2023–24, not live)", asOf: null } };
}

/**
 * @param {{force?:boolean, signal?:AbortSignal, onProgress?:(msg:string)=>void}} opts
 * @returns {Promise<{rows:import("./normalize.js").Trade[], source:Source}>}
 */
export async function loadTrades({ force = false, signal, onProgress } = {}) {
  const tiers = force
    ? [() => loadCapitolTrades(signal, onProgress), () => loadSnapshot(signal)]
    : [() => loadSnapshot(signal), () => loadCapitolTrades(signal, onProgress)];
  tiers.push(() => loadArchive(signal, onProgress));

  for (const tier of tiers) {
    try {
      const result = await tier();
      if (result.source.kind === "live" || result.source.kind === "archive") {
        storage.set(STORAGE.trades, { ts: Date.now(), source: result.source, rows: result.rows });
      }
      return result;
    } catch (err) {
      if (signal?.aborted) throw err;
      console.info("[data] tier failed:", err?.message ?? err);
    }
  }

  const cached = storage.get(STORAGE.trades);
  if (cached?.rows?.length) {
    return {
      rows: cached.rows.map(makeTrade),
      source: { kind: "cache", label: "Cached", detail: `Saved copy of ${cached.source?.detail ?? "earlier data"}`, asOf: cached.ts }
    };
  }
  return {
    rows: getDemoTrades(),
    source: { kind: "demo", label: "Sample data", detail: "Live sources are unreachable, so these are fictional members and trades", asOf: null }
  };
}

export function isTradesCacheFresh() {
  const cached = storage.get(STORAGE.trades);
  return !!cached && Date.now() - cached.ts < TTL.tradesCache;
}

/** Roster: snapshot → cached → upstream (three files, compacted). Resolves null on failure. */
export async function loadRoster({ signal } = {}) {
  try {
    const snap = await fetchJSON(ENDPOINTS.snapshotRoster, { timeout: 10_000, signal });
    if (snap?.legs?.length) return snap;
  } catch { /* fall through */ }

  const cached = storage.get(STORAGE.roster);
  if (cached?.data?.legs?.length && Date.now() - cached.ts < TTL.roster) return cached.data;

  const fetchFile = async (name) => {
    let lastErr;
    for (const base of ENDPOINTS.rosterBases) {
      try { return await fetchJSON(base + name, { timeout: 20_000, signal }); } catch (e) { lastErr = e; }
    }
    throw lastErr;
  };
  try {
    const [legislators, committees, membership] = await Promise.all([
      fetchFile("legislators-current.json"),
      fetchFile("committees-current.json"),
      fetchFile("committee-membership-current.json")
    ]);
    const roster = compactRoster(legislators, committees, membership);
    storage.set(STORAGE.roster, { ts: Date.now(), data: roster });
    return roster;
  } catch (err) {
    console.info("[roster] unavailable:", err?.message ?? err);
    return cached?.data ?? null;
  }
}
