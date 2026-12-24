// Turn each source's raw rows into one record shape. Pure; shared by the browser and
// the scheduled data job (scripts/build-data.mjs).
import { identifyAsset, optionTerms } from "./assets.js";
import { encodeFiling } from "./filings.js";
import { toISODate, daysBetween, sideOf } from "../lib/format.js";

/**
 * @typedef {Object} Trade
 * @property {string} date        ISO trade date
 * @property {string} filed       ISO disclosure date ("" if unknown)
 * @property {?number} delayDays  days from trade to disclosure
 * @property {string} member
 * @property {"House"|"Senate"|"Executive"|"N/A"} chamber
 * @property {string} ticker
 * @property {string} company
 * @property {string} option      contract if this was an option ("Put $45 expires Sep 20, 2024"), "" for shares
 * @property {string} type        lower-case transaction type ("buy", "sale (partial)", …)
 * @property {1|-1|0} side     buy, sell, other (derived from type)
 * @property {number} amount      USD, midpoint of the disclosed range
 * @property {string} partyDirect "D" | "R" | "I" | "N/A" (when the source says)
 * @property {string} filing     code for the official filing (see filings.js), "" if unknown
 * @property {string} added      ISO time this site first saw the trade, "" if before that was tracked
 * @property {string} sector      source sector slug, if any
 */

export function cleanName(name) {
  if (!name) return "";
  return String(name).replace(/\b(Hon\.|Rep\.|Sen\.|Dr\.|Mr\.|Mrs\.|Ms\.)\s*/gi, "").replace(/\s+/g, " ").trim();
}

/** @returns {Trade} */
export function makeTrade(f) {
  const date = toISODate(f.date);
  const filed = toISODate(f.filed);
  let delayDays = typeof f.delayDays === "number" ? f.delayDays : null;
  if (delayDays === null && date && filed) delayDays = daysBetween(date, filed);
  if (delayDays !== null && (delayDays < 0 || delayDays > 3650)) delayDays = null;
  const asset = identifyAsset(f.ticker, f.company, f.isOption);
  return {
    date,
    filed,
    delayDays,
    member: cleanName(f.member) || "Unknown",
    chamber: f.chamber === "House" || f.chamber === "Senate" || f.chamber === "Executive" ? f.chamber : "N/A",
    ticker: asset.ticker,
    company: asset.company,
    option: f.option || asset.option,
    type: String(f.type || "").toLowerCase().trim(),
    side: sideOf(String(f.type || "").toLowerCase()),
    amount: typeof f.amount === "number" && f.amount > 0 ? f.amount : 0,
    partyDirect: f.partyDirect === "D" || f.partyDirect === "R" || f.partyDirect === "I" ? f.partyDirect : "N/A",
    sector: f.sector || "",
    filing: f.filing || "",
    added: f.added || ""
  };
}

const isUsable = (t) => t.date && t.ticker !== "--";

function partyFromText(text) {
  const p = String(text || "").toLowerCase();
  if (p.includes("republican")) return "R";
  if (p.includes("democrat")) return "D";
  if (p.includes("independent")) return "I";
  return "N/A";
}

const NOT_LISTED = /bond|municipal|non-public|venture|private|hedge|ownership/;

/** Capitol Trades BFF rows. */
export function normalizeCapitolTrades(rows) {
  return rows.map((tx) => {
    const asset = tx.asset || {};
    const kind = String(asset.assetType || "").toLowerCase();
    const pol = tx.politician || {};
    const issuer = tx.issuer || {};
    let amount = 0;
    if (typeof tx.value === "number" && tx.value > 0) amount = tx.value;
    else if (typeof tx.sizeRangeLow === "number" && typeof tx.sizeRangeHigh === "number") amount = (tx.sizeRangeLow + tx.sizeRangeHigh) / 2;
    const chamberRaw = String(pol.chamber || tx.chamber || "").toLowerCase();
    return makeTrade({
      date: tx.txDate,
      filed: tx.filingDate || tx.pubDate,
      delayDays: typeof tx.reportingGap === "number" ? tx.reportingGap : null,
      member: `${pol.firstName || pol.nickname || ""} ${pol.lastName || ""}`,
      chamber: chamberRaw === "house" ? "House" : chamberRaw === "senate" ? "Senate" : "N/A",
      // Only shares may borrow the issuer's symbol: a Microsoft bond isn't MSFT.
      ticker: NOT_LISTED.test(kind) ? "" : asset.assetTicker || (!kind || kind === "stock" || kind === "stock-options" ? issuer.issuerTicker : ""),
      company: issuer.issuerName,
      option: kind === "stock-options" ? optionTerms(`${asset.instrument ?? ""} ${tx.comment ?? ""}`) : "",
      type: tx.txType,
      amount,
      partyDirect: partyFromText(pol.party),
      sector: issuer.sector,
      filing: encodeFiling(tx.filingURL)
    });
  }).filter(isUsable);
}
