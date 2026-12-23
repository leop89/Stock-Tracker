// Turn each source's raw rows into one record shape. Pure; shared by the browser and
// the scheduled data job (scripts/build-data.mjs).
import { encodeFiling } from "./filings.js";
import { toISODate, daysBetween, sideOf } from "../lib/format.js";

/**
 * @typedef {Object} Trade
 * @property {string} date        ISO trade date
 * @property {string} filed       ISO disclosure date ("" if unknown)
 * @property {?number} delayDays  days from trade to disclosure
 * @property {string} member
 * @property {"House"|"Senate"|"N/A"} chamber
 * @property {string} ticker
 * @property {string} company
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

// Same company, new symbol: keep its history together (and priceable).
const RENAMED = { FB: "META", SQ: "XYZ", ANTM: "ELV", BLL: "BALL", UTX: "RTX", CTL: "LUMN", WLTW: "WTW", PKI: "RVTY", ABC: "COR" };

function cleanTicker(t) {
  const s = String(t ?? "").split(":")[0].toUpperCase().trim().replace("/", "."); // BRK/B → BRK.B
  return s && s !== "--" && s !== "N.A" ? RENAMED[s] ?? s : "--";
}

/** @returns {Trade} */
export function makeTrade(f) {
  const date = toISODate(f.date);
  const filed = toISODate(f.filed);
  let delayDays = typeof f.delayDays === "number" ? f.delayDays : null;
  if (delayDays === null && date && filed) delayDays = daysBetween(date, filed);
  if (delayDays !== null && (delayDays < 0 || delayDays > 3650)) delayDays = null;
  return {
    date,
    filed,
    delayDays,
    member: cleanName(f.member) || "Unknown",
    chamber: f.chamber === "House" || f.chamber === "Senate" ? f.chamber : "N/A",
    ticker: cleanTicker(f.ticker),
    company: String(f.company || "").trim(),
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

/** Capitol Trades BFF rows. */
export function normalizeCapitolTrades(rows) {
  return rows.map((tx) => {
    const asset = tx.asset || {};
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
      ticker: asset.assetTicker || issuer.issuerTicker,
      company: issuer.issuerName,
      type: tx.txType,
      amount,
      partyDirect: partyFromText(pol.party),
      sector: issuer.sector,
      filing: encodeFiling(tx.filingURL)
    });
  }).filter(isUsable);
}
