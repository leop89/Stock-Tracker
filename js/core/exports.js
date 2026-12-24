// CSV tables for the Trades, Latest, Explore and Compare tabs. Pure: each returns {name, header, rows}.
import { sideLabel } from "../lib/format.js";
import { areaLabel } from "../data/areas.js";
import { filingUrl } from "../data/filings.js";

export function tradesTable(rows, perfFor, name = "congress-trades.csv") {
  return {
    name,
    header: ["Trade date", "Disclosed", "Days to disclose", "Late", "Member", "Party", "Chamber", "Ticker", "Asset", "Option contract", "Type", "Amount (midpoint)", "Size z", "Committee overlap", "Return since trade", "S&P since trade", "Official filing"],
    rows: rows.map((r) => { const p = perfFor(r); return [r.date, r.filed, r.delayDays ?? "", r.late ? "yes" : "", r.member, r.party, r.chamber, r.ticker, r.company, r.option, sideLabel(r.type), r.amount, r.z.toFixed(2), r.overlap.map((o) => o.name).join("; "), p ? p.ret.toFixed(4) : "", p ? p.bench.toFixed(4) : "", filingUrl(r.filing)]; })
  };
}

/** The market map: one line per stock on it. */
export function mapTable(groups) {
  return {
    name: "congress-market-map.csv",
    header: ["Industry", "Ticker", "Asset", "Trades", "Buys", "Sells", "Buy volume", "Sell volume"],
    rows: groups.flatMap((g) => g.items.map((s) => [areaLabel(g.area), s.ticker, s.company, s.n, s.buys, s.n - s.buys, s.buy, s.sell]))
  };
}

/** Everything on the Compare tab, with a column for each member. */
export function compareTable(a, b, cmp) {
  const num = (x, digits) => (typeof x === "number" ? x.toFixed(digits) : "");
  const both = (label, f) => ["Summary", label, f(a), f(b)];
  return {
    name: "congress-compare.csv",
    header: ["Section", "Item", a.name, b.name],
    rows: [
      both("Trades", (x) => x.s.count), both("Est. volume", (x) => x.s.volume), both("Buys", (x) => x.s.buys), both("Sells", (x) => x.s.sells),
      ["Summary", "Different stocks", cmp.stocksA, cmp.stocksB],
      both("Typical buy vs S&P 500", (x) => num(x.edge, 4)), both("Typical days to disclose", (x) => x.s.medianDelay ?? ""),
      both("Disclosed late (share)", (x) => num(x.s.lateShare, 3)), both("Committee overlap", (x) => x.s.overlap),
      ...cmp.years.map((y) => ["Volume by year", y.key, y.a, y.b]),
      ...cmp.areas.map((x) => ["Volume by industry", areaLabel(x.key), x.a, x.b]),
      ...cmp.shared.flatMap((s) => [["Shared stock: buys", s.ticker, s.a.buys, s.b.buys], ["Shared stock: sells", s.ticker, s.a.sells, s.b.sells]])
    ]
  };
}
