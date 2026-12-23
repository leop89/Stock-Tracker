// Everything the stock page shows for one ticker. Pure.
import { isoToMs, msToISO, DAY_MS } from "../lib/format.js";
import { monthOf } from "../data/prices.js";

const dayOf = (iso) => Math.floor(isoToMs(iso) / DAY_MS);
const monthEnd = (k) => Math.floor(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 0) / DAY_MS);

/**
 * Price line and trade markers. The line joins every close we have: month ends, the days
 * members traded, and the last month.
 * @returns {{points:{day:number,price:number}[], months:object[]}|null}
 */
export function stockTimeline(rows, { history, daily }, fromISO = "") {
  if (!history || !daily?.t?.length) return null;
  const last = daily.t[daily.t.length - 1];
  const byDay = new Map();
  history.m.forEach((price, i) => { const day = monthEnd(history.m0 + i); if (price && day < last) byDay.set(day, price); });
  daily.t.forEach((day, i) => byDay.set(day, daily.c[i]));
  const from = fromISO ? dayOf(fromISO) : -Infinity;
  const points = [...byDay].filter(([day]) => day >= from).sort((a, b) => a[0] - b[0]).map(([day, price]) => ({ day, price }));
  if (points.length < 2) return null;

  const months = new Map();
  for (const p of points) { // the last close of each month
    const k = monthOf(p.day);
    months.set(k, { ym: msToISO(p.day * DAY_MS).slice(0, 7), day: p.day, price: p.price, buys: [], sells: [], buyAt: null, sellAt: null });
  }
  for (const r of rows) {
    if (!r.side || r.option) continue;
    const day = dayOf(r.date);
    const m = months.get(monthOf(day));
    if (m && day >= points[0].day) (r.side === 1 ? m.buys : m.sells).push(r);
  }
  /** Mark a month's trades at the middle trade, on the line. */
  const mark = (list) => {
    if (!list.length) return null;
    const day = list.map((r) => dayOf(r.date)).sort((a, b) => a - b)[list.length >> 1];
    const p = points.find((x) => x.day >= day) ?? points[points.length - 1];
    return { day: p.day, price: p.price, n: list.length };
  };
  const out = [...months.values()];
  for (const m of out) { m.buyAt = mark(m.buys); m.sellAt = mark(m.sells); }
  return { points, months: out };
}

/** Who trades it, most active first. */
export function stockMembers(rows) {
  const map = new Map();
  for (const r of rows) {
    let m = map.get(r.member);
    if (!m) map.set(r.member, (m = { member: r.member, party: r.party, chamber: r.chamber, buys: 0, sells: 0, bought: 0, sold: 0, last: "" }));
    if (r.side === 1) { m.buys++; m.bought += r.amount; } else if (r.side === -1) { m.sells++; m.sold += r.amount; }
    if (r.date > m.last) m.last = r.date;
  }
  return [...map.values()].sort((a, b) => b.bought + b.sold - a.bought - a.sold);
}
