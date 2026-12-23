// Price history: same-origin bundle first (data/prices.json, written by the
// scheduled job), then Yahoo Finance via CORS proxies. Histories are {t:number[], c:number[]}
// where t is a UTC day number (days since 1970-01-01) and c the adjusted close.
import { ENDPOINTS, RULES, UI } from "../config.js";
import { fetchJSON, fetchViaProxies, createLimiter } from "../lib/net.js";
import { isoToMs, DAY_MS } from "../lib/format.js";

const limit = createLimiter(UI.priceConcurrency);
const histories = new Map(); // ticker → {fromDay, promise}
const recents = new Map();

export const yahooSymbol = (ticker) => String(ticker || "").replace(/\./g, "-");
export const yahooUrl = (ticker) => ENDPOINTS.yahooPage + encodeURIComponent(yahooSymbol(ticker));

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
    if (typeof v === "number" && Number.isFinite(v)) { t.push(Math.floor(ts / 86400)); c.push(v); }
  });
  return c.length >= 2 ? { t, c, meta: r.meta } : null;
}

// The daily job writes one bundle: for each ticker, the close on every trade date plus
// the last month. When it loads it is the whole truth: a ticker missing from it has no
// price, and we never wait on slow public proxies.
let bundlePromise = null;
function priceBundle() {
  bundlePromise ??= fetchJSON(ENDPOINTS.snapshotPrices, { timeout: 45_000 })
    .then((j) => (j?.tickers?.[RULES.benchmark] ? j.tickers : null))
    .catch(() => null);
  return bundlePromise;
}
const fromBundle = (bundle, ticker) => (bundle[ticker] ? { t: bundle[ticker].t, c: bundle[ticker].c } : null);
export const hasPriceBundle = async () => !!(await priceBundle());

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

async function fromYahoo(ticker, fromDay) {
  const period1 = Math.max(0, (fromDay - 10) * 86400);
  const period2 = Math.floor(Date.now() / 1000);
  const url = `${ENDPOINTS.yahooChart}${encodeURIComponent(yahooSymbol(ticker))}?period1=${period1}&period2=${period2}&interval=1d&events=div%2Csplit`;
  const parsed = parseYahooChart(await fetchViaProxies(url));
  if (!parsed) throw new Error("no history");
  return parsed;
}

/** Resolve daily history covering fromISO → today, or null if unavailable. Cached per ticker. */
export function getHistory(ticker, fromISO) {
  const fromDay = Math.floor((isoToMs(fromISO) || Date.now() - 5 * 365 * DAY_MS) / DAY_MS);
  const hit = histories.get(ticker);
  if (hit && hit.fromDay <= fromDay) return hit.promise;
  const promise = priceBundle().then((bundle) => (bundle
    ? fromBundle(bundle, ticker)
    : limit(() => fromYahoo(ticker, fromDay).catch(() => null))));
  histories.set(ticker, { fromDay, promise });
  return promise;
}

export const getBenchmark = (fromISO) => getHistory(RULES.benchmark, fromISO);

/** Last ~30 sessions + latest price for the hover card. */
export function getRecent(ticker) {
  if (recents.has(ticker)) return recents.get(ticker);
  const promise = (async () => {
    const bundle = await priceBundle();
    if (bundle) {
      const closes = fromBundle(bundle, ticker)?.c.slice(-22);
      return closes ? { price: closes[closes.length - 1], changePct: closes[closes.length - 1] / closes[0] - 1, closes, live: false } : null;
    }
    try {
      const url = `${ENDPOINTS.yahooChart}${encodeURIComponent(yahooSymbol(ticker))}?range=1mo&interval=1d`;
      const parsed = parseYahooChart(await fetchViaProxies(url));
      const price = parsed.meta?.regularMarketPrice ?? parsed.c[parsed.c.length - 1];
      const prev = parsed.meta?.chartPreviousClose ?? parsed.c[0];
      return { price, changePct: prev ? price / prev - 1 : null, closes: parsed.c, live: true };
    } catch { return null; }
  })();
  recents.set(ticker, promise);
  return promise;
}
