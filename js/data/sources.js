// Loads the snapshots the daily job publishes. There is deliberately no live fallback:
// Capitol Trades and Yahoo block browser requests, and the free CORS proxies that used
// to work around that now reject them too.
import { ENDPOINTS } from "../config.js";
import { fetchJSON } from "../lib/net.js";
import { unpackTrades } from "./archive.js";

/** @typedef {{kind:"snapshot"|"demo", label:string, detail:string, asOf:?number}} Source */

/**
 * @param {{fresh?:boolean}} opts fresh: bypass the browser's cache
 * @returns {Promise<{trades:import("./normalize.js").Trade[], roster:?object, source:Source}>}
 */
export async function loadData({ fresh = false } = {}) {
  const [recent, archive, roster] = await Promise.all([
    fetchJSON(ENDPOINTS.trades, { fresh }),
    fetchJSON(ENDPOINTS.archive, { fresh }).catch(() => null),
    fetchJSON(ENDPOINTS.roster, { fresh }).catch(() => null)
  ]);
  const newer = unpackTrades(recent);
  if (!newer.length) throw new Error("The trade data is empty");
  const older = unpackTrades(archive);
  // Archive rows don't always carry a sector; borrow it from recent trades in the same stock.
  const sectors = new Map(newer.filter((t) => t.sector).map((t) => [t.ticker, t.sector]));
  for (const t of older) if (!t.sector) t.sector = sectors.get(t.ticker) ?? "";
  return {
    trades: newer.concat(older),
    roster,
    source: {
      kind: "snapshot",
      label: "Updated daily",
      detail: archive ? "Capitol Trades for recent trades, plus an archive back to 2012" : "Recent trades only: the archive didn't load",
      asOf: Date.parse(recent.generatedAt) || null
    }
  };
}
