// Filter model + pure filtering, and the URL encoding of UI state.
import { addDays } from "../lib/format.js";
import { STAKES } from "../config.js";
import { STATES } from "../data/states.js";
import { AREA_LABELS } from "../data/areas.js";

export const DEFAULT_FILTERS = Object.freeze({
  q: "",
  ticker: "",
  chamber: "all",   // all | house | senate | executive
  party: "all",     // all | D | R | I
  range: "all",     // all | 30d | 90d | 1y | ytd | custom
  from: "",
  to: "",
  watch: false,
  late: false,
  overlap: false,
  state: "",
  industry: "",
  committee: "",    // committee id, e.g. HSAS
  size: "0"         // smallest estimated amount, in dollars
});

/** Filters that live in the More filters menu. */
export const EXTRA_FILTERS = ["state", "industry", "committee", "size"];
export const SIZES = [["0", "Any size"], ["15000", "Over $15K"], ["50000", "Over $50K"], ["100000", "Over $100K"], ["250000", "Over $250K"], ["1000000", "Over $1M"]];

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
  const { party, ticker, watch, late, overlap, state, industry, committee } = filters;
  const size = +filters.size;
  const sits = new Map(); // committee lists are shared by all of a member's rows
  const chamber = { house: "House", senate: "Senate", executive: "Executive" }[filters.chamber];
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
    if (state && r.state !== state) continue;
    if (size && r.amount <= size) continue;
    if (industry && !(industry === "other" ? !r.areas.length : r.areas.includes(industry))) continue;
    if (committee) {
      let on = sits.get(r.committees);
      if (on === undefined) sits.set(r.committees, (on = r.committees.some((c) => c.id === committee)));
      if (!on) continue;
    }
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
export const TABS = ["overview", "latest", "trades", "explore", "performance", "compare", "whatif"];
const SIDES = ["all", "buy", "sell"];

/** Serialize the shareable parts of state to a hash string (no leading #). */
export function encodeState({ filters, tab, trades, member, stock = "", whatif = {}, compare = {} }) {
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
  if (compare.a) p.set("a", compare.a);
  if (compare.b) p.set("b", compare.b);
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
    chamber: pick("chamber", ["all", "house", "senate", "executive"], "all"),
    party: pick("party", ["all", "D", "R", "I"], "all"),
    range: pick("range", ["all", "30d", "90d", "1y", "3y", "ytd", "custom"], "all"),
    from: ISO.test(p.get("from") || "") ? p.get("from") : "",
    to: ISO.test(p.get("to") || "") ? p.get("to") : "",
    watch: p.get("watch") === "1",
    late: p.get("late") === "1",
    overlap: p.get("overlap") === "1",
    state: pick("state", Object.keys(STATES), ""),
    industry: pick("industry", [...Object.keys(AREA_LABELS), "other"], ""),
    committee: /^[A-Z]{4}$/.test(p.get("committee") || "") ? p.get("committee") : "",
    size: pick("size", SIZES.map(([v]) => v), "0")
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
    compare: { a: (p.get("a") || "").slice(0, 80), b: (p.get("b") || "").slice(0, 80) },
    member: (p.get("member") || "").slice(0, 80),
    stock: p.get("member") ? "" : cleanTicker(p.get("stock"))
  };
}
