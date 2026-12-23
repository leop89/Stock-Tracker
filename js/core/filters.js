// Filter model + pure filtering, and the URL encoding of UI state.
import { addDays } from "../lib/format.js";
import { STAKES } from "../config.js";

export const DEFAULT_FILTERS = Object.freeze({
  q: "",
  ticker: "",
  chamber: "all",   // all | house | senate
  party: "all",     // all | D | R | I
  range: "all",     // all | 30d | 90d | 1y | ytd | custom
  from: "",
  to: "",
  watch: false,
  late: false,
  overlap: false
});

export const RANGE_PRESETS = [
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "1y", label: "Last 12 months", days: 365 },
  { id: "3y", label: "Last 3 years", days: 1096 },
  { id: "ytd", label: "Year to date" },
  { id: "all", label: "All time" }
];

/**
 * Presets are relative to the latest filing in the data, not today, so they still
 * mean something on archived or stale data.
 */
export function resolveRange(filters, anchorISO) {
  if (filters.range === "custom") return { from: filters.from, to: filters.to };
  if (!anchorISO || filters.range === "all") return { from: "", to: "" };
  if (filters.range === "ytd") return { from: `${anchorISO.slice(0, 4)}-01-01`, to: anchorISO };
  const preset = RANGE_PRESETS.find((p) => p.id === filters.range);
  return preset?.days ? { from: addDays(anchorISO, -preset.days + 1), to: anchorISO } : { from: "", to: "" };
}

/**
 * One pass over the data: the rows that match, plus how many each toggle would match
 * given every other filter (for the counts on the toggle chips).
 */
export function applyFilters(rows, filters, { anchor = "", watchlist = new Set(), following = new Set() } = {}) {
  const { from, to } = resolveRange(filters, anchor);
  const { party, ticker, watch, late, overlap } = filters;
  const chamber = { house: "House", senate: "Senate" }[filters.chamber];
  const q = filters.q.trim().toLowerCase();
  const seen = new Map(); // names and companies repeat, so test each distinct string once
  const has = (text) => { let hit = seen.get(text); if (hit === undefined) seen.set(text, (hit = text.toLowerCase().includes(q))); return hit; };
  const out = [];
  const counts = { watch: 0, late: 0, overlap: 0 };
  for (const r of rows) {
    if (chamber && r.chamber !== chamber) continue;
    if (party !== "all" && r.party !== party) continue;
    if (from && r.date < from) continue;
    if (to && r.date > to) continue;
    if (ticker && r.ticker !== ticker) continue;
    if (q && !has(r.ticker) && !has(r.member) && !has(r.company)) continue;
    const isWatched = watchlist.has(r.ticker) || following.has(r.member), isOverlap = r.overlap.length > 0;
    if (isWatched) counts.watch++;
    if (r.late) counts.late++;
    if (isOverlap) counts.overlap++;
    if ((!watch || isWatched) && (!late || r.late) && (!overlap || isOverlap)) out.push(r);
  }
  return { rows: out, counts };
}

export function activeFilterCount(f) {
  let n = 0;
  for (const k of Object.keys(DEFAULT_FILTERS)) {
    if (k === "from" || k === "to") continue;
    if (f[k] !== DEFAULT_FILTERS[k]) n++;
  }
  return n;
}

/* ---------- URL state ---------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const TABS = ["overview", "latest", "trades", "performance", "whatif"];
const SIDES = ["all", "buy", "sell"];

/** Serialize the shareable parts of state to a hash string (no leading #). */
export function encodeState({ filters, tab, trades, member, stock = "", whatif = {} }) {
  const p = new URLSearchParams();
  if (tab !== "overview") p.set("tab", tab);
  for (const [k, def] of Object.entries(DEFAULT_FILTERS)) {
    const v = filters[k];
    if (v === def) continue;
    if ((k === "from" || k === "to") && filters.range !== "custom") continue;
    p.set(k, typeof v === "boolean" ? "1" : v);
  }
  if (trades.side !== "all") p.set("side", trades.side);
  if (trades.outliers) p.set("outliers", "1");
  if (trades.page > 1) p.set("page", String(trades.page));
  if (whatif.who) p.set("who", whatif.who);
  if (whatif.stake && whatif.stake !== 1000) p.set("stake", String(whatif.stake));
  if (whatif.exit) p.set("exit", "1");
  if (member) p.set("member", member);
  if (stock) p.set("stock", stock);
  return p.toString();
}

const cleanTicker = (t) => (t || "").toUpperCase().replace(/[^A-Z0-9.$\-]/g, "").slice(0, 10);

/** Parse a hash string into a validated state patch. Unknown or bad values fall back to defaults. */
export function decodeState(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const pick = (k, allowed, def) => (allowed.includes(p.get(k)) ? p.get(k) : def);
  const filters = {
    ...DEFAULT_FILTERS,
    q: (p.get("q") || "").slice(0, 80),
    ticker: cleanTicker(p.get("ticker")),
    chamber: pick("chamber", ["all", "house", "senate"], "all"),
    party: pick("party", ["all", "D", "R", "I"], "all"),
    range: pick("range", ["all", "30d", "90d", "1y", "3y", "ytd", "custom"], "all"),
    from: ISO.test(p.get("from") || "") ? p.get("from") : "",
    to: ISO.test(p.get("to") || "") ? p.get("to") : "",
    watch: p.get("watch") === "1",
    late: p.get("late") === "1",
    overlap: p.get("overlap") === "1"
  };
  // Backward compatibility with v1 links (#from=…&to=… without range)
  if ((filters.from || filters.to) && filters.range === "all") filters.range = "custom";
  const legacyType = p.get("type");
  return {
    filters,
    tab: pick("tab", TABS, "overview"),
    trades: {
      side: pick("side", SIDES, SIDES.includes(legacyType) ? legacyType : "all"),
      outliers: p.get("outliers") === "1",
      page: Math.max(1, parseInt(p.get("page"), 10) || 1)
    },
    whatif: {
      who: (p.get("who") || "").slice(0, 80),
      stake: STAKES.includes(+p.get("stake")) ? +p.get("stake") : 1000,
      exit: p.get("exit") === "1"
    },
    member: (p.get("member") || "").slice(0, 80),
    stock: p.get("member") ? "" : cleanTicker(p.get("stock"))
  };
}
