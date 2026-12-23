// The historical archive: official House/Senate filings going back to 2012, stored
// column-packed because it holds tens of thousands of rows. Pure; shared by the
// browser (unpack) and scripts/build-archive.mjs (pack).
import { makeTrade } from "./normalize.js";

/** Pack Trade[] into dictionaries + small arrays (about 5x smaller than plain objects). */
export function packTrades(trades) {
  const dict = () => { const list = []; const at = new Map(); return { list, id: (k, v) => { if (!at.has(k)) { at.set(k, list.length); list.push(v); } return at.get(k); } }; };
  const members = dict(), types = dict(), tickers = dict();
  const rows = trades.map((t) => [
    t.date, t.filed,
    members.id(`${t.member}|${t.chamber}|${t.partyDirect}`, [t.member, t.chamber, t.partyDirect]),
    tickers.id(t.ticker, [t.ticker, t.company]),
    types.id(t.type, t.type),
    Math.round(t.amount)
  ]);
  return { members: members.list, tickers: tickers.list, types: types.list, rows };
}

export function unpackTrades(json) {
  if (!Array.isArray(json?.rows)) return [];
  return json.rows.map(([date, filed, m, k, ty, amount]) => {
    const [member, chamber, partyDirect] = json.members[m];
    const [ticker, company] = json.tickers[k];
    return makeTrade({ date, filed, member, chamber, partyDirect, ticker, company, type: json.types[ty], amount });
  }).filter((t) => t.date && t.ticker !== "--");
}

/** Row from the LuxAlgo market-trackers dataset (parsed from official filings). */
export function normalizeOfficial(x) {
  const { min, max } = x.amountRange ?? {};
  const party = String(x.member?.party || "");
  return makeTrade({
    date: x.transactedAt,
    filed: x.filedAt,
    member: x.member?.name,
    chamber: x.chamber === "senate" ? "Senate" : "House",
    ticker: x.ticker,
    // PDF text runs on past the asset name: "Alphabet Inc. (GOOGL) [ST] Filing status…"
    company: String(x.assetDescription || "").replace(/\0/g, "").split(/\s*\[[A-Z]{2}\]|\s+\((?:[A-Z.]{1,6}|NYSE|NASDAQ|OTC)[^)]*\)/)[0].slice(0, 80),
    type: x.side,
    amount: min && max ? (min + max) / 2 : min || 0,
    partyDirect: party.startsWith("Dem") ? "D" : party.startsWith("Rep") ? "R" : party ? "I" : "N/A"
  });
}

/**
 * Amended filings repeat (and sometimes correct) trades already reported: one 2015
 * purchase was filed as $25M-$50M, then amended to $15K-$50K. For each distinct trade
 * keep the filing that lists it most often (one filing can hold the same trade twice,
 * for two accounts), preferring the latest, but keep the ORIGINAL filing date so an
 * amendment doesn't make the trade look late.
 */
export function mergeAmendments(items) {
  const trades = new Map();
  for (const x of items) {
    const key = [x.chamber, x.member.name, x.ticker, x.transactedAt, x.side, x.owner, x.assetType].join("|");
    if (!trades.has(key)) trades.set(key, new Map());
    const docs = trades.get(key);
    if (!docs.has(x.docId)) docs.set(x.docId, []);
    docs.get(x.docId).push(x);
  }
  return [...trades.values()].flatMap((docs) => {
    const list = [...docs.values()].sort((a, b) => (a[0].filedAt < b[0].filedAt ? -1 : 1));
    const best = list.reduce((a, b) => (b.length >= a.length ? b : a));
    return best.map((x) => ({ ...x, filedAt: list[0][0].filedAt }));
  });
}

/**
 * Combine two sources that each miss some filings. For every member and filing month,
 * use whichever source lists more trades, so gaps are filled without double counting.
 */
export function fullerOf(a, b, memberKey) {
  const group = (rows) => {
    const map = new Map();
    for (const t of rows) {
      const k = `${memberKey(t)}|${t.filed.slice(0, 7)}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    }
    return map;
  };
  const A = group(a), B = group(b);
  return [...new Set([...A.keys(), ...B.keys()])].flatMap((k) => {
    const x = A.get(k) ?? [], y = B.get(k) ?? [];
    return y.length >= x.length ? y : x;
  });
}

/** Collapse a trade that was filed again on a later date (Trade rows, no document ids). */
export function dropRefiled(trades, memberKey) {
  const map = new Map();
  for (const t of trades) {
    const k = [memberKey(t), t.ticker, t.date, t.type, t.amount].join("|");
    if (!map.has(k)) map.set(k, new Map());
    const byDate = map.get(k);
    if (!byDate.has(t.filed)) byDate.set(t.filed, []);
    byDate.get(t.filed).push(t);
  }
  return [...map.values()].flatMap((byDate) => {
    const first = [...byDate.keys()].sort()[0];
    const best = [...byDate.values()].reduce((x, y) => (y.length > x.length ? y : x));
    return best.map((t) => makeTrade({ ...t, filed: first, delayDays: null }));
  });
}
