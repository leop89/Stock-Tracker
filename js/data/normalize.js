// Turn each source's raw rows into one record shape. Pure; shared by the browser and
// the scheduled data job (scripts/build-data.mjs).
import { toISODate, daysBetween, parseAmount } from "../lib/format.js";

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
 * @property {number} amount      USD, midpoint of the disclosed range
 * @property {string} partyDirect "D" | "R" | "I" | "N/A" (when the source says)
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
    amount: typeof f.amount === "number" && f.amount > 0 ? f.amount : 0,
    partyDirect: f.partyDirect === "D" || f.partyDirect === "R" || f.partyDirect === "I" ? f.partyDirect : "N/A",
    sector: f.sector || ""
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
      sector: issuer.sector
    });
  }).filter(isUsable);
}

/** House Stock Watcher rows. */
export function normalizeHouse(rows) {
  return rows.map((tx) => makeTrade({
    date: tx.transaction_date,
    filed: tx.disclosure_date,
    member: tx.representative,
    chamber: "House",
    ticker: tx.ticker,
    company: tx.asset_description,
    type: tx.type,
    amount: parseAmount(tx.amount)
  })).filter(isUsable);
}

/** Senate Stock Watcher rows. */
export function normalizeSenate(rows) {
  return rows.map((tx) => makeTrade({
    date: tx.transaction_date,
    filed: tx.disclosure_date,
    member: tx.senator,
    chamber: "Senate",
    ticker: tx.ticker,
    company: tx.asset_description,
    type: tx.type,
    amount: parseAmount(tx.amount)
  })).filter(isUsable);
}

/** Accept arrays or {data:[...]} wrappers. */
export const unwrapRows = (json) => (Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []);
