// Prices. The daily job writes one bundle (data/prices.json): for each ticker, the
// adjusted close on every trade date plus the last month, as {t, c} where t is a UTC
// day number (days since 1970-01-01). A ticker missing from it has no usable price.
import { ENDPOINTS, RULES } from "../config.js";
import { fetchJSON } from "../lib/net.js";
import { isoToMs, DAY_MS } from "../lib/format.js";

/** Closes below this are corrupt quotes (Yahoo has some at $0.0000006), not prices. */
export const MIN_PRICE = 0.01;

export const yahooSymbol = (ticker) => String(ticker || "").replace(/\./g, "-");
export const yahooUrl = (ticker) => ENDPOINTS.yahooPage + encodeURIComponent(yahooSymbol(ticker));

/** Resolves to {TICKER: {t, c}}; rejects if the bundle is missing or has no benchmark. */
export async function loadPrices({ fresh = false } = {}) {
  const json = await fetchJSON(ENDPOINTS.prices, { fresh, timeout: 45_000 });
  if (!json?.tickers?.[RULES.benchmark]) throw new Error("Price data is incomplete");
  return json.tickers;
}

/** Latest price, one-month change and the closes behind it, for the hover card. */
export function recentQuote(hist) {
  if (!hist?.c?.length) return null;
  const closes = hist.c.slice(-22);
  return { price: closes[closes.length - 1], changePct: closes[closes.length - 1] / closes[0] - 1, closes };
}

/** Yahoo chart JSON → {t, c} with UTC day numbers. Exported for tests and the data job. */
export function parseYahooChart(json) {
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) return null;
  const ind = r.indicators ?? {};
  const closes = ind.adjclose?.[0]?.adjclose ?? ind.quote?.[0]?.close ?? [];
  const t = [];
  const c = [];
  r.timestamp.forEach((ts, i) => {
    const v = closes[i];
    if (typeof v === "number" && Number.isFinite(v) && v >= MIN_PRICE) { t.push(Math.floor(ts / 86400)); c.push(v); }
  });
  return c.length >= 2 ? { t, c, meta: r.meta } : null;
}

/** Keep only the closes trades need: first session on/after each date, plus the last month. */
export function thinHistory(hist, dates, tail = 22) {
  const keep = new Set();
  for (const iso of dates) {
    const day = Math.floor(isoToMs(iso) / DAY_MS);
    const i = hist.t.findIndex((t) => t >= day);
    if (i !== -1) keep.add(i);
  }
  for (let i = Math.max(0, hist.t.length - tail); i < hist.t.length; i++) keep.add(i);
  const idx = [...keep].sort((a, b) => a - b);
  return { t: idx.map((i) => hist.t[i]), c: idx.map((i) => +hist.c[i].toPrecision(6)) };
}
