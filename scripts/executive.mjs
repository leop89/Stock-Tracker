// Executive branch trades: the president, the cabinet and other senior officials.
//
// They file with the Office of Government Ethics (OGE Form 278-T, and the transactions part
// of the annual 278e), mostly as scanned PDFs. Open Cabinet (MIT licence, Trevor Brown) reads
// those PDFs, cross-checks each row and publishes the result, so this converts its files.
// A trade is used only if its row passed those checks and its name maps to exactly one symbol.
import { makeTrade } from "../js/data/normalize.js";
import { encodeFiling } from "../js/data/filings.js";
import { toISODate } from "../js/lib/format.js";
import { rangeMiddle } from "./official.mjs";

export const REPO = "https://raw.githubusercontent.com/tbrown034/open-cabinet/main/";
export const FILES = { trades: "public/data/full-dataset.json", symbols: "data/meta/asset-resolution.json" };
export const officialFile = (slug) => `data/officials/${slug}.json`; // has the filing dates

const KNOWN_AS = {
  "Kennedy, Robert F": "Robert F. Kennedy Jr.", "Turner, Eric Scott": "Scott Turner", "Wright, Christopher": "Chris Wright",
  "Burgum, Douglas J": "Doug Burgum", "Clayton, Walter J": "Jay Clayton", "Miran, Stephen I": "Stephen Miran"
};

/** "Trump, Donald J." → "Donald Trump" */
export function personName(name) {
  if (KNOWN_AS[name]) return KNOWN_AS[name];
  const [last, first = ""] = name.split(",").map((s) => s.trim());
  return `${first.split(/\s+/).filter((w) => !/^[A-Z]\.?$/.test(w)).join(" ")} ${last}`.trim();
}

const GOOD = new Set(["checked", "human_verified", "two_models_agree"]);
const KINDS = new Set(["common_stock", "etf", "mutual_fund", "preferred", "option"]);
const TYPES = { Purchase: "buy", Sale: "sell", "Sale (Partial)": "sell", Exchange: "exchange" };

/**
 * @param {object} data      full-dataset.json
 * @param {object} symbols   asset-resolution.json
 * @param {Map<string,string>} filedOn  PDF address → the day OGE posted it
 */
export function executiveTrades(data, symbols, filedOn) {
  const people = {}, trades = [];
  const skipped = { unchecked: 0, unlisted: 0, unnamed: 0, undated: 0, early: 0 };
  for (const o of data.officials) {
    const member = personName(o.name);
    const list = [];
    for (const t of o.transactions) {
      const found = symbols.rows[t.recordId];
      if (!GOOD.has(t.verificationState) || !TYPES[t.type]) { skipped.unchecked++; continue; }
      if (t.historical || t.periodicStatus === "pre-service" || t.periodicStatus === "unresolved") { skipped.early++; continue; }
      if (!KINDS.has(t.instrumentType)) { skipped.unlisted++; continue; }
      const ticker = t.resolvedTicker || (found?.tier === "T1" && found.resolvedTicker) || t.ticker || "";
      if (!ticker) { skipped.unnamed++; continue; }
      const filed = filedOn.get(t.sourceUrl);
      const trade = makeTrade({
        date: t.date, filed, member, chamber: "Executive", ticker, company: t.description, isOption: t.instrumentType === "option", type: TYPES[t.type],
        amount: rangeMiddle(t.amount), partyDirect: o.party ?? "", filing: encodeFiling(t.sourceUrl, { annual: !!t.sourceKind })
      });
      if (!trade.date || !trade.filed || trade.date > trade.filed || trade.ticker === "--" || !trade.filing) { skipped.undated++; continue; }
      list.push(trade);
    }
    if (!list.length) continue;
    people[member] = { title: o.title, agency: o.agency, ...(o.formerOfficial || o.departedDate ? { former: 1 } : {}) };
    trades.push(...list);
  }
  trades.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { people, trades, skipped };
}
