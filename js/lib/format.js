// Pure formatting + date helpers. No DOM access, so they run under node --test.

export const DAY_MS = 86_400_000;

const pad2 = (n) => String(n).padStart(2, "0");

/** Normalize "2024-03-05", "2024-03-05T12:00Z", "03/05/2024" → "2024-03-05" ("" if unparseable). */
export function toISODate(value) {
  if (!value) return "";
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${pad2(+m[1])}-${pad2(+m[2])}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export const isoToMs = (iso) => (iso ? Date.parse(`${iso}T00:00:00Z`) : NaN);

export function msToISO(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function addDays(iso, days) { return msToISO(isoToMs(iso) + days * DAY_MS); }

export function daysBetween(fromIso, toIso) {
  const a = isoToMs(fromIso);
  const b = isoToMs(toIso);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / DAY_MS);
}

/** "$1,001 - $15,000" → 8000.5 (midpoint), "$50,000" → 50000. */
export function parseAmount(value) {
  if (!value) return 0;
  if (typeof value === "number") return value;
  const nums = String(value).replace(/,/g, "").match(/\d+(\.\d+)?/g);
  if (!nums) return 0;
  return nums.length === 1 ? parseFloat(nums[0]) : (parseFloat(nums[0]) + parseFloat(nums[1])) / 2;
}

export function fmtMoney(amount, { precise = false } = {}) {
  if (!amount || Number.isNaN(amount)) return "$0";
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "−" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 1e7 || !precise ? 1 : 2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

/** Exact dollars up to a million ("$12,345"), then "$1.23M". sign: also mark gains with +. */
export function fmtUSD(x, { sign = false } = {}) {
  const abs = Math.abs(x);
  const s = x <= -0.5 ? "−" : sign && x >= 0.5 ? "+" : "";
  if (abs >= 999_999.5) return `${s}$${abs >= 1e9 ? `${(abs / 1e9).toFixed(2)}B` : `${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : abs >= 1e7 ? 1 : 2)}M`}`;
  return `${s}$${Math.round(abs).toLocaleString("en-US")}`;
}

export function fmtPct(x, digits = 1) {
  if (typeof x !== "number" || Number.isNaN(x)) return "—";
  const s = Math.abs(x * 100).toFixed(digits);
  return `${+s === 0 ? "" : x > 0 ? "+" : "−"}${s}%`;
}

export function fmtPts(x) {
  if (typeof x !== "number" || Number.isNaN(x)) return "—";
  return `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} pts`;
}

export const fmtInt = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : "—");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(iso, { year = true } = {}) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${MONTHS[+m - 1]} ${+d}${year ? `, ${y}` : ""}`;
}

export function fmtMonth(ym, { short = false } = {}) {
  const [y, m] = ym.split("-");
  return short ? `${MONTHS[+m - 1]} ’${y.slice(2)}` : `${MONTHS[+m - 1]} ${y}`;
}

export function relativeTime(ms, now = Date.now()) {
  const diff = Math.round((now - ms) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  const days = Math.floor(diff / 86400);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export const signClass = (x) => (typeof x !== "number" || Number.isNaN(x) ? "is-muted" : x >= 0 ? "is-pos" : "is-neg");

export const isBuy = (type) => !!type && (type.includes("buy") || type.includes("purchase"));
export const isSell = (type) => !!type && (type.includes("sell") || type.includes("sale"));

export function sideLabel(type) {
  if (!type) return "Other";
  if (isBuy(type)) return "Buy";
  if (isSell(type)) return "Sell";
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export const plural = (n, word, pluralWord = `${word}s`) => `${fmtInt(n)} ${n === 1 ? word : pluralWord}`;

/** 1 buy, -1 sell, 0 other. Rows carry this so hot loops never re-parse the type. */
export const sideOf = (type) => (isBuy(type) ? 1 : isSell(type) ? -1 : 0);
