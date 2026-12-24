// Aggregations behind the Explore and Compare tabs, the headlines and search. Pure.
import { addDays } from "../lib/format.js";
import { median } from "./analytics.js";

/** Lay out weighted items as a squarified treemap in a w×h box. */
export function treemap(items, w, h) {
  const list = items.filter((d) => d.weight > 0).sort((a, b) => b.weight - a.weight);
  const total = list.reduce((s, d) => s + d.weight, 0);
  const out = [];
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total;
  let x = 0, y = 0, rw = w, rh = h, row = [], area = 0;
  const worst = (cells, sum, side) => {
    const max = cells[0].weight * scale, min = cells[cells.length - 1].weight * scale;
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  const flush = () => {
    const side = Math.min(rw, rh), thick = area / side;
    let at = 0;
    for (const d of row) {
      const len = (d.weight * scale) / thick;
      out.push(rw >= rh ? { item: d, x, y: y + at, w: thick, h: len } : { item: d, x: x + at, y, w: len, h: thick });
      at += len;
    }
    if (rw >= rh) { x += thick; rw -= thick; } else { y += thick; rh -= thick; }
    row = []; area = 0;
  };
  for (const d of list) {
    const side = Math.min(rw, rh), a = d.weight * scale;
    if (row.length && worst([...row, d], area + a, side) > worst(row, area, side)) flush();
    row.push(d); area += a;
  }
  if (row.length) flush();
  return out;
}

const bucket = (rows, keysOf) => {
  const map = new Map();
  for (const r of rows) {
    for (const key of keysOf(r)) {
      let g = map.get(key);
      if (!g) map.set(key, (g = { key, n: 0, buy: 0, sell: 0, volume: 0, members: new Set() }));
      g.n++; g.volume += r.amount; g.members.add(r.member);
      if (r.side === 1) g.buy += r.amount; else if (r.side === -1) g.sell += r.amount;
    }
  }
  return [...map.values()].sort((a, b) => b.volume - a.volume);
};

export const byState = (rows) => bucket(rows, (r) => (r.state ? [r.state] : []));
/** Each trade counts under its main industry only, so the totals add up. */
export const byIndustry = (rows) => bucket(rows, (r) => [r.areas[0] ?? "other"]);

/** Most traded stocks, grouped by main industry, for the market map. */
export function marketMap(rows, metric = "volume", limit = 70) {
  const stocks = new Map();
  for (const r of rows) {
    if (!r.side) continue;
    let s = stocks.get(r.ticker);
    if (!s) stocks.set(r.ticker, (s = { ticker: r.ticker, company: r.company, area: r.areas[0] ?? "other", buy: 0, sell: 0, n: 0, buys: 0 }));
    s.n++;
    if (r.side === 1) { s.buy += r.amount; s.buys++; } else s.sell += r.amount;
  }
  const top = [...stocks.values()].map((s) => {
    const byCount = metric === "count";
    const total = byCount ? s.n : s.buy + s.sell;
    return { ...s, weight: total, lean: total ? (byCount ? (2 * s.buys - s.n) / s.n : (s.buy - s.sell) / total) : 0 };
  }).sort((a, b) => b.weight - a.weight).slice(0, limit);
  const groups = new Map();
  for (const s of top) { if (!groups.has(s.area)) groups.set(s.area, []); groups.get(s.area).push(s); }
  return [...groups].map(([area, items]) => ({ area, items, weight: items.reduce((a, s) => a + s.weight, 0) })).sort((a, b) => b.weight - a.weight);
}

/** Members with the longest typical wait between trading and telling. */
export function slowest(rows, minTrades = 10, limit = 10) {
  const map = new Map();
  for (const r of rows) {
    if (typeof r.delayDays !== "number") continue;
    if (!map.has(r.member)) map.set(r.member, { member: r.member, party: r.party, delays: [], late: 0 });
    const m = map.get(r.member);
    m.delays.push(r.delayDays);
    if (r.late) m.late++;
  }
  return [...map.values()].filter((m) => m.delays.length >= minTrades)
    .map((m) => ({ member: m.member, party: m.party, n: m.delays.length, median: median(m.delays), lateShare: m.late / m.delays.length }))
    .sort((a, b) => b.median - a.median || b.lateShare - a.lateShare).slice(0, limit);
}

/** Stocks the most members of a party bought, net of those who sold. */
export function partyFavorites(rows, party, limit = 6) {
  const map = new Map();
  for (const r of rows) {
    if (r.party !== party || !r.side || r.option) continue;
    if (!map.has(r.ticker)) map.set(r.ticker, { ticker: r.ticker, company: r.company, buyers: new Set(), sellers: new Set(), bought: 0 });
    const s = map.get(r.ticker);
    (r.side === 1 ? s.buyers : s.sellers).add(r.member);
    if (r.side === 1) s.bought += r.amount;
  }
  return [...map.values()].map((s) => ({ ticker: s.ticker, company: s.company, buyers: s.buyers.size, sellers: s.sellers.size, bought: s.bought, net: s.buyers.size - s.sellers.size }))
    .filter((s) => s.net > 0).sort((a, b) => b.net - a.net || b.bought - a.bought).slice(0, limit);
}

/** What stands out in the last `days` of disclosures, plus a list for the moving strip. */
export function headlines(rows, days = 30) {
  let newest = "";
  for (const r of rows) if (r.filed > newest) newest = r.filed;
  if (!newest) return null;
  const from = addDays(newest, -days);
  const recent = rows.filter((r) => r.filed > from && r.side);
  if (!recent.length) return null;
  const most = (key) => {
    const map = new Map();
    for (const r of recent) { const k = key(r); if (k) { if (!map.has(k[0])) map.set(k[0], new Set()); map.get(k[0]).add(k[1]); } }
    return [...map].map(([k, set]) => ({ key: k, n: set.size })).sort((a, b) => b.n - a.n)[0] ?? null;
  };
  const max = (f) => recent.reduce((a, r) => (f(r) > f(a) ? r : a));
  const popular = most((r) => (r.side === 1 && !r.option ? [r.ticker, r.member] : null));
  return {
    newest, from,
    biggest: max((r) => r.amount),
    popular: popular && { ...popular, company: recent.find((r) => r.ticker === popular.key)?.company ?? "" },
    slow: max((r) => r.delayDays ?? 0),
    busiest: most((r) => [r.member, r.id]),
    strip: [...new Map(recent.map((r) => [`${r.member}|${r.ticker}|${r.side}`, r])).values()].sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : b.amount - a.amount))
      .filter((() => { const per = new Map(); return (r) => { const n = (per.get(r.member) ?? 0) + 1; per.set(r.member, n); return n <= 3; }; })()).slice(0, 24)
  };
}

/** One member's half of a comparison. */
function half(rows) {
  const stocks = new Map(), years = new Map(), areas = new Map();
  for (const r of rows) {
    const s = stocks.get(r.ticker) ?? { ticker: r.ticker, company: r.company, buys: 0, sells: 0, volume: 0 };
    if (r.side === 1) s.buys++; else if (r.side === -1) s.sells++;
    s.volume += r.amount;
    stocks.set(r.ticker, s);
    const y = r.date.slice(0, 4);
    years.set(y, (years.get(y) ?? 0) + r.amount);
    const a = r.areas[0] ?? "other";
    areas.set(a, (areas.get(a) ?? 0) + r.amount);
  }
  return { stocks, years, areas };
}

export function compareMembers(rowsA, rowsB) {
  const a = half(rowsA), b = half(rowsB);
  const keys = (k) => [...new Set([...a[k].keys(), ...b[k].keys()])];
  return {
    stocksA: a.stocks.size, stocksB: b.stocks.size,
    shared: [...a.stocks.values()].filter((s) => b.stocks.has(s.ticker))
      .map((s) => ({ ticker: s.ticker, company: s.company, a: s, b: b.stocks.get(s.ticker) }))
      .sort((x, y) => Math.min(y.a.volume, y.b.volume) - Math.min(x.a.volume, x.b.volume)),
    years: keys("years").sort().reverse().map((y) => ({ key: y, a: a.years.get(y) ?? 0, b: b.years.get(y) ?? 0 })),
    areas: keys("areas").map((k) => ({ key: k, a: a.areas.get(k) ?? 0, b: b.areas.get(k) ?? 0 })).sort((x, y) => y.a + y.b - x.a - x.b)
  };
}

/** Everything search can jump to. Build once per data load. */
export function searchIndex(rows, { states, industries }) {
  const members = new Map(), stocks = new Map();
  for (const r of rows) {
    const m = members.get(r.member);
    if (m) m.n++; else members.set(r.member, { kind: "member", id: r.member, label: r.member, party: r.party, state: r.state, chamber: r.chamber, n: 1 });
    const s = stocks.get(r.ticker);
    if (s) { s.n++; if (!s.company) s.company = r.company; } else stocks.set(r.ticker, { kind: "stock", id: r.ticker, label: r.ticker, company: r.company, n: 1 });
  }
  const here = new Set(rows.map((r) => r.state));
  return {
    member: [...members.values()], stock: [...stocks.values()],
    state: Object.entries(states).filter(([id]) => here.has(id)).map(([id, [label]]) => ({ kind: "state", id, label, n: 0 })),
    industry: Object.entries(industries).map(([id, label]) => ({ kind: "industry", id, label, n: 0 }))
  };
}

const LIMITS = { member: 5, stock: 6, state: 2, industry: 2 };

/** Best matches: exact, then word starts, then anywhere; busier ones first. */
export function suggest(index, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = (s) => s.toLowerCase().split(/[\s.\-]+/);
  const score = (x) => {
    const label = x.label.toLowerCase();
    if (label === q || x.id.toLowerCase() === q) return 4;
    if (label.startsWith(q)) return 3;
    if (words(label).some((w) => w.startsWith(q))) return 2;
    const company = (x.company ?? "").toLowerCase();
    if (company.startsWith(q)) return 2.5;
    if (words(company).some((w) => w.startsWith(q))) return 1.5;
    return q.length > 2 && (label.includes(q) || company.includes(q)) ? 1 : 0;
  };
  const groups = Object.entries(LIMITS).map(([kind, limit]) => index[kind]
    .map((x) => ({ x, s: score(x) })).filter((m) => m.s > 0)
    .sort((a, b) => b.s - a.s || b.x.n - a.x.n).slice(0, limit));
  return groups.filter((g) => g.length).sort((a, b) => b[0].s - a[0].s).flat().map((m) => m.x);
}
