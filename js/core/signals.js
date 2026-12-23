// "Top buy signals": the stocks the most members of Congress are buying, and an honest
// test of whether that has been worth anything. One fixed rule, used both for today's list
// and for the test, which only ever sees what was public at the time.
//
//   score = members who only bought − members who only sold, over the last 90 days of
//           disclosures; ties go to the larger estimated amount bought. At least 2 buyers.
//
// The rule was chosen before looking at results. Don't tune it to make the test look better.
import { median } from "./analytics.js";
import { RULES } from "../config.js";
import { addDays, isoToMs, msToISO, DAY_MS } from "../lib/format.js";
import { monthOf } from "../data/prices.js";

const S = RULES.signals;
const FUND = /\b(ETFs?|ETN|funds?|iShares|SPDR|ProShares|WisdomTree|Direxion|Vanguard|index|treasury|bitcoin|ethereum)\b|Invesco (QQQ|.*\bTrust\b)/i;

/** Tickers that are funds or coins rather than companies. */
export function fundTickers(rows) {
  const n = new Map();
  for (const r of rows) {
    const c = n.get(r.ticker) ?? [0, 0];
    c[0]++;
    if (r.ticker.startsWith("$") || FUND.test(r.company)) c[1]++;
    n.set(r.ticker, c);
  }
  return new Set([...n].filter(([, [all, fund]]) => fund / all > 0.3).map(([t]) => t));
}

/** Every stock with enough buyers, strongest first, using only what was public by `asOf`. */
export function rankSignals(rows, asOf, funds, windowDays = S.windowDays) {
  const from = addDays(asOf, -windowDays);
  const oldest = addDays(from, -S.maxTradeAgeDays); // a years-late filing isn't a fresh signal
  const map = new Map();
  for (const r of rows) {
    if (!r.side || r.option || !r.filed || r.filed > asOf || r.filed <= from || r.date < oldest || funds.has(r.ticker)) continue;
    let g = map.get(r.ticker);
    if (!g) map.set(r.ticker, (g = { ticker: r.ticker, company: r.company, buys: new Map(), sells: new Map(), bought: 0, sold: 0 }));
    const side = r.side === 1 ? g.buys : g.sells;
    if (!side.has(r.member)) side.set(r.member, []);
    side.get(r.member).push(r);
    if (r.side === 1) g.bought += r.amount; else g.sold += r.amount;
  }
  const only = (a, b) => [...a.keys()].filter((m) => !b.has(m)).length;
  return [...map.values()]
    .filter((g) => g.buys.size >= S.minBuyers)
    .map((g) => ({ ...g, net: only(g.buys, g.sells) - only(g.sells, g.buys) }))
    .filter((g) => g.net > 0)
    .sort((a, b) => b.net - a.net || b.bought - a.bought || (a.ticker < b.ticker ? -1 : 1));
}

const monthEnd = (k) => msToISO(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 0));

/** Buy the top 5 at each month's end, hold `hold` months, compare with the S&P 500. */
export function testSignals(rows, { history, bench, funds, hold, fromMonth }) {
  const spy = [];
  bench.t.forEach((d, i) => { spy[monthOf(d)] = bench.c[i]; });
  const lastFull = monthOf(bench.t[bench.t.length - 1]) - 1;
  const months = [], picks = [];
  for (let k = fromMonth; k + hold <= lastFull; k++) {
    const edges = [];
    for (const g of rankSignals(rows, monthEnd(k), funds)) {
      const h = history[g.ticker];
      const a = h?.m[k - h.m0];
      if (!a) continue;
      const b = h.m[Math.min(k + hold - h.m0, h.m.length - 1)];
      edges.push(b / a - spy[k + hold] / spy[k]);
      if (edges.length === S.count) break;
    }
    if (!edges.length) continue;
    picks.push(...edges);
    months.push(edges.reduce((x, y) => x + y, 0) / edges.length);
  }
  const share = (list) => list.filter((e) => e > 0).length / list.length;
  return months.length ? {
    hold, months: months.length, picks: picks.length,
    monthsAhead: share(months), picksAhead: share(picks),
    average: months.reduce((x, y) => x + y, 0) / months.length, typicalPick: median(picks)
  } : null;
}

/** The file the site loads (data/signals.json). `rows` must be enriched. */
export function buildSignals(rows, { history, prices, today }) {
  const bench = prices[RULES.benchmark];
  const funds = fundTickers(rows);
  const round = (x) => +x.toFixed(4);
  const picks = [];
  for (const g of rankSignals(rows, today, funds)) {
    const h = history[g.ticker];
    if (!h) continue; // nothing to show or check without a price
    const all = [...g.buys.values()].flat();
    const first = all.reduce((a, r) => (r.filed < a ? r.filed : a), all[0].filed);
    const day = Math.floor(isoToMs(addDays(first, 1)) / DAY_MS);
    const i = h.t.findIndex((t) => t >= day);
    const price = h.c[h.c.length - 1];
    picks.push({
      ticker: g.ticker, company: g.company, net: g.net, bought: g.bought, price,
      firstDisclosed: first, since: i === -1 ? null : round(price / h.c[i] - 1),
      buyers: [...g.buys].map(([name, list]) => {
        const last = list.reduce((a, r) => (r.filed > a.filed ? r : a));
        return { name, party: last.party, amount: list.reduce((s, r) => s + r.amount, 0), filed: last.filed, filing: last.filing, late: list.some((r) => r.late), committees: [...new Set(list.flatMap((r) => r.overlap.map((o) => o.name)))] };
      }).sort((a, b) => b.amount - a.amount),
      sellers: [...g.sells.keys()]
    });
    if (picks.length === S.count) break;
  }
  const fromMonth = S.testFromYear * 12;
  const record = S.holdMonths.map((hold) => testSignals(rows, { history, bench, funds, hold, fromMonth })).filter(Boolean)
    .map((r) => ({ ...r, monthsAhead: round(r.monthsAhead), picksAhead: round(r.picksAhead), average: round(r.average), typicalPick: round(r.typicalPick) }));
  return { asOf: today, picks, record };
}
