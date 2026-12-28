// Column-packed trade files (data/archive.json and data/trades.json), plus the merge
// rules used to build them. Pure; shared by the browser and the data job.
import { makeTrade } from "./normalize.js";
import { encodeFiling } from "./filings.js";
import { isoToMs, sideOf, DAY_MS } from "../lib/format.js";

/** 2 added filing links and first-seen times; 3-4 tell options and bonds apart from shares;
 * 5 has House filing dates before 2020 from the Clerk's index;
 * 6 follows renamed symbols and drops trades reported in more than one filing. */
export const PACK_FORMAT = 6;

/** Pack Trade[] into dictionaries + small arrays: about 5x smaller than plain objects. */
export function packTrades(trades) {
  const dict = () => { const list = []; const at = new Map(); return { list, id: (k, v) => { if (!at.has(k)) { at.set(k, list.length); list.push(v); } return at.get(k); } }; };
  const members = dict(), types = dict(), tickers = dict(), filings = dict(), seen = dict();
  const some = (d, v) => (v ? d.id(v, v) : -1);
  const rows = trades.map((t) => [
    t.date, t.filed,
    members.id(`${t.member}|${t.chamber}|${t.partyDirect}`, [t.member, t.chamber, t.partyDirect]),
    tickers.id(`${t.ticker}|${t.option}`, [t.ticker, t.company, t.sector, ...(t.option ? [t.option] : [])]),
    types.id(t.type, t.type),
    Math.round(t.amount),
    some(filings, t.filing),
    ...(t.added ? [some(seen, t.added)] : [])
  ]);
  return { format: PACK_FORMAT, members: members.list, tickers: tickers.list, types: types.list, filings: filings.list, seen: seen.list, rows };
}

/**
 * Inverse of packTrades. Values were normalized before packing, so this skips
 * makeTrade: re-cleaning 65,000 rows was a third of page-load time.
 */
export function unpackTrades(json) {
  if (!Array.isArray(json?.rows)) return [];
  const { members, tickers, types, filings = [], seen = [] } = json;
  const sides = types.map(sideOf);
  const days = new Map(); // the same few thousand dates repeat constantly
  const dayOf = (iso) => { let d = days.get(iso); if (d === undefined) days.set(iso, (d = isoToMs(iso) / DAY_MS)); return d; };
  return json.rows.map(([date, filed, m, k, y, amount, f, a]) => {
    const delay = date && filed ? dayOf(filed) - dayOf(date) : -1;
    return {
      date, filed, delayDays: delay >= 0 && delay <= 3650 ? delay : null,
      member: members[m][0], chamber: members[m][1], partyDirect: members[m][2],
      ticker: tickers[k][0], company: tickers[k][1], sector: tickers[k][2] || "", option: tickers[k][3] || "",
      type: types[y], side: sides[y], amount,
      filing: filings[f] ?? "", added: seen[a] ?? ""
    };
  });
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
    isOption: x.assetType === "option",
    company: String(x.assetDescription || "").replace(/\0/g, "").split(/\s*\[[A-Z]{2}\]|\s+\((?:[A-Z.]{1,6}|NYSE|NASDAQ|OTC)[^)]*\)/)[0].slice(0, 80),
    type: x.side,
    filing: encodeFiling(x.provenance?.sourceUrl),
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
    const first = list.find((d) => d[0].filedAt)?.[0].filedAt ?? "";
    return best.map((x) => ({ ...x, filedAt: first }));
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

/**
 * When both sources have the same filing, use the one that lists more of it. The main source
 * leaves out trades over three years old, even when they were only just disclosed.
 */
export function fullerFilings(main, direct) {
  const count = (rows) => { const m = new Map(); for (const t of rows) if (t.filing) m.set(t.filing, (m.get(t.filing) ?? 0) + 1); return m; };
  const a = count(main), b = count(direct);
  const useDirect = (f) => (b.get(f) ?? 0) > (a.get(f) ?? 0);
  return { main: main.filter((t) => !useDirect(t.filing)), direct: direct.filter((t) => useDirect(t.filing)) };
}

/**
 * A trade reported again in a later or twin filing (an amendment, usually) counts once:
 * keep the filing that lists it most often, and the first date it was disclosed.
 */
export function dropRefiled(trades, memberKey) {
  const map = new Map();
  for (const t of trades) {
    const k = [memberKey(t), t.ticker, t.option, t.date, t.type, t.amount].join("|");
    if (!map.has(k)) map.set(k, new Map());
    const docs = map.get(k), doc = `${t.filed}|${t.filing}`;
    if (!docs.has(doc)) docs.set(doc, []);
    docs.get(doc).push(t);
  }
  return [...map.values()].flatMap((docs) => {
    if (docs.size === 1) return [...docs.values()][0];
    const list = [...docs.values()].sort((a, b) => (a[0].filed < b[0].filed ? -1 : 1));
    const first = list.find((d) => d[0].filed)?.[0].filed ?? "";
    const best = list.reduce((x, y) => (y.length > x.length ? y : x));
    return best.map((t) => makeTrade({ ...t, filed: first, delayDays: null }));
  });
}

/** Recent trades that an older filing already disclosed (a late amendment, usually), minus those. */
export function dropDisclosedBefore(recent, archive, memberKey) {
  const key = (t) => [memberKey(t), t.ticker, t.option, t.date, t.side, Math.round(t.amount)].join("|");
  const members = new Set(recent.map(memberKey)), before = new Set();
  for (const t of archive) if (members.has(memberKey(t))) before.add(key(t));
  return recent.filter((t) => !before.has(key(t)));
}

/**
 * Stamp each trade with when this site first saw it: carried over from the previous run,
 * or `now` for trades that weren't there. Without a previous run nothing is "new".
 */
export function stampAdded(rows, previous, now) {
  if (!previous?.length) return rows;
  const key = (t) => [t.member, t.ticker, t.date, t.type, Math.round(t.amount), t.filed].join("|");
  const known = new Map();
  for (const p of previous) {
    const t = makeTrade(p); // an older file may predate today's clean-up rules
    const k = key(t);
    if (!known.has(k)) known.set(k, []);
    known.get(k).push(t.added);
  }
  for (const t of rows) { const list = known.get(key(t)); t.added = list?.length ? list.pop() : now; }
  return rows;
}
