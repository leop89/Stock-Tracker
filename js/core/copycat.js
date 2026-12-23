// "What if I'd copied them?" Buy every disclosed purchase at the first close after it
// became public, and put the same money in the S&P 500 on the same day. Pure functions;
// no DOM, no network.
import { closeOnOrAfter } from "./analytics.js";
import { copyDate, monthOf, MIN_PRICE } from "../data/prices.js";
import { isoToMs, DAY_MS } from "../lib/format.js";
import { RULES } from "../config.js";

/** Index of the first session on/after iso, or -1 (none, or the series starts >10 days later). */
function sessionOnOrAfter(t, iso) {
  const day = Math.floor(isoToMs(iso) / DAY_MS);
  let lo = 0, hi = t.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (t[mid] >= day) hi = mid; else lo = mid + 1; }
  return lo < t.length && t[lo] - day <= 10 ? lo : -1;
}

/** Last benchmark close on/before a day number. */
function benchAt(bench, day) {
  let lo = 0, hi = bench.t.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bench.t[mid] > day) hi = mid; else lo = mid + 1; }
  return bench.c[Math.max(0, lo - 1)];
}

/** Disclosed sales by member and stock, in the order they became public. */
export function indexSales(rows) {
  const map = new Map();
  for (const r of rows) {
    if (r.side !== -1 || r.option || !r.filed) continue;
    const k = `${r.member}|${r.ticker}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  for (const list of map.values()) list.sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0));
  return map;
}

/**
 * One lot per member, stock and filing (a filing often lists the same purchase for several
 * accounts). With `sales`, a lot is sold at the first close after the member's next sale of
 * that stock is disclosed; the cash then sits idle, for the stock and the S&P alike.
 *
 * lot: { row, day, end, open, ret, bench, same }
 *   ret / bench   return of the stock / the S&P over exactly the same days
 *   same          return had you traded on the member's own dates, null if unknown
 */
export function copyLots(rows, { history, prices, sales = null }) {
  const bench = prices[RULES.benchmark];
  const today = bench.t[bench.t.length - 1];
  const seen = new Set();
  const out = { lots: [], undated: 0, unpriced: 0, tooNew: 0, alreadySold: 0 };
  for (const r of rows) {
    if (r.side !== 1 || r.option) continue;
    if (!r.filed) { out.undated++; continue; }
    const key = `${r.member}|${r.ticker}|${r.filed}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const later = sales?.get(`${r.member}|${r.ticker}`)?.filter((s) => s.date > r.date);
    if (later?.some((s) => s.filed <= r.filed)) { out.alreadySold++; continue; } // public only after they'd got out
    const sale = later?.[0];

    const from = copyDate(r.filed);
    if (Math.floor(isoToMs(from) / DAY_MS) > today) { out.tooNew++; continue; }
    const h = history[r.ticker];
    const i = h ? sessionOnOrAfter(h.t, from) : -1;
    if (i === -1 || h.c[i] < MIN_PRICE) { out.unpriced++; continue; }
    const x = sale ? sessionOnOrAfter(h.t, copyDate(sale.filed)) : -1;
    const j = x === -1 ? h.t.length - 1 : x;

    const own = prices[r.ticker];
    const p0 = own && closeOnOrAfter(own, r.date);
    const p1 = own && (x === -1 ? own.c[own.c.length - 1] : closeOnOrAfter(own, sale.date));
    out.lots.push({
      row: r, day: h.t[i], end: h.t[j], open: x === -1,
      price: h.c[i],
      ret: h.c[j] / h.c[i] - 1,
      benchPrice: benchAt(bench, h.t[i]),
      bench: benchAt(bench, h.t[j]) / benchAt(bench, h.t[i]) - 1,
      same: p0 >= MIN_PRICE && p1 ? p1 / p0 - 1 : null
    });
  }
  return out;
}

/** Totals for `stake` dollars in every lot. */
export function copyTotals(lots, stake) {
  const t = { n: lots.length, invested: lots.length * stake, value: 0, bench: 0, same: 0, wins: 0, best: null };
  const gains = new Map();
  for (const l of lots) {
    t.value += stake * (1 + l.ret);
    t.bench += stake * (1 + l.bench);
    t.same += stake * (1 + (l.same ?? l.ret));
    if (l.ret > l.bench) t.wins++;
    const g = gains.get(l.row.ticker) ?? { ticker: l.row.ticker, gain: 0, edge: 0, n: 0 };
    g.gain += stake * l.ret; g.edge += stake * (l.ret - l.bench); g.n++;
    gains.set(l.row.ticker, g);
  }
  t.stocks = gains.size;
  t.edge = t.value - t.bench;
  for (const g of gains.values()) if (!t.best || g.edge > t.best.edge) t.best = g;
  t.edgeWithoutBest = t.best ? t.edge - t.best.edge : 0;
  return t;
}

/** Month-by-month value of the copied trades, the S&P equivalent, and the money put in. */
export function copyTimeline(lots, { history, prices, stake }) {
  if (!lots.length) return [];
  const bench = prices[RULES.benchmark];
  let first = Infinity;
  for (const l of lots) if (l.day < first) first = l.day;
  const m0 = monthOf(first);
  const last = monthOf(bench.t[bench.t.length - 1]);
  const benchMonth = [];
  bench.t.forEach((day, i) => { const k = monthOf(day) - m0; if (k >= 0) benchMonth[k] = bench.c[i]; });
  const out = Array.from({ length: last - m0 + 1 }, (_, i) => {
    const m = m0 + i;
    return { ym: `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`, value: 0, bench: 0, invested: 0 };
  });
  for (const l of lots) {
    const h = history[l.row.ticker];
    const from = monthOf(l.day) - m0, end = monthOf(l.end) - m0;
    for (let k = from; k < out.length; k++) {
      const o = out[k];
      o.invested += stake;
      if (k >= end) { o.value += stake * (1 + l.ret); o.bench += stake * (1 + l.bench); }
      else {
        o.value += stake * (h.m[k + m0 - h.m0] / l.price);
        o.bench += stake * (benchMonth[k] / l.benchPrice);
      }
    }
  }
  return out;
}

/** Members ranked by how copying them did against the S&P 500, per dollar put in. */
export function copyRanking(lots, minPicks = RULES.leaderboardMinBuys, minStocks = RULES.leaderboardMinStocks) {
  const by = new Map();
  for (const l of lots) { const m = l.row.member; if (!by.has(m)) by.set(m, []); by.get(m).push(l); }
  const out = [];
  for (const [member, list] of by) {
    const t = copyTotals(list, 1);
    if (t.n < minPicks || t.stocks < minStocks) continue;
    out.push({
      member, party: list[0].row.party, chamber: list[0].row.chamber, n: t.n, stocks: t.stocks,
      ret: t.value / t.n - 1, bench: t.bench / t.n - 1, excess: t.edge / t.n, same: t.same / t.n - 1,
      best: t.best.ticker, without: t.edgeWithoutBest / (t.n - t.best.n || 1)
    });
  }
  return out.sort((a, b) => b.excess - a.excess).map((r, i) => ({ ...r, rank: i + 1 }));
}
