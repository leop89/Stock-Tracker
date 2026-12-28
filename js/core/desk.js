// The Desk tab's simulator: made-up prices, simple rules, a judge and money limits.
// The same method as desk/*.py; tests/fixtures/desk.json holds Python's answers to check it against.

const DAYS = 2520;
export const BUILD_DAYS = 1764; // the first 70%, used to choose; the rest stays sealed
const COST = 0.0002;
export const YEAR = Math.sqrt(252);
export const PASS = 0.95;
export const HIDDEN_EDGE = 0.2;

export const FASTS = Array.from({ length: 20 }, (_, i) => 2 + 2 * i);
export const SLOWS = Array.from({ length: 40 }, (_, i) => 45 + 5 * i);
export const MENU = [
  ...Array.from({ length: 200 }, (_, i) => [`momentum_${i + 1}_1`, `momentum_${i + 1}_-1`]).flat(),
  ...FASTS.flatMap((f) => SLOWS.flatMap((s) => [`cross_${f}_${s}_1`, `cross_${f}_${s}_-1`]))
];
const KNOWN = new Set(MENU);
export const isRule = (name) => KNOWN.has(name);

/** Repeatable random numbers from 0 to 1. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether market `seed` secretly has a real pattern. About half do. */
export const hiddenEdge = (seed) => (random(seed * 7919 + 17)() < 0.5 ? 0 : HIDDEN_EDGE);

/** Made-up closing prices. With an edge, part of each day's move carries over to the next day. */
export function prices(seed, edge, days = DAYS) {
  const next = random(seed), out = new Float64Array(days);
  let move = 0, price = 100;
  for (let t = 0; t < days; t++) {
    const noise = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) * 0.012;
    move = noise + edge * move;
    price *= 1 + move;
    out[t] = price;
  }
  return out;
}

function averages(close, days) {
  const out = new Float64Array(close.length).fill(NaN);
  let sum = 0;
  for (let t = 0; t < close.length; t++) {
    sum += close[t] - (t >= days ? close[t - days] : 0);
    if (t >= days - 1) out[t] = sum / days;
  }
  return out;
}

/** What you'd hold each day: 1 hold, -1 short, 0 out. Decided on the day before, so it never peeks. */
export function positions(close, name) {
  if (!isRule(name)) throw new Error("not a rule on the menu");
  const [kind, a, b, c] = name.split("_");
  const side = +(kind === "momentum" ? b : c);
  const fast = kind === "cross" ? averages(close, +a) : close;
  const slow = kind === "cross" ? averages(close, +b) : null;
  const held = new Int8Array(close.length);
  for (let t = 0; t < close.length - 1; t++) {
    const gap = fast[t] - (slow ? slow[t] : t >= +a ? close[t - +a] : NaN);
    if (Math.abs(gap) > 1e-9 * close[t]) held[t + 1] = side * Math.sign(gap);
  }
  return held;
}

/** Daily gain or loss after trading costs. */
export function returns(close, name) {
  const held = positions(close, name), out = new Float64Array(close.length);
  for (let t = 1; t < close.length; t++) out[t] = held[t] * (close[t] / close[t - 1] - 1) - Math.abs(held[t] - held[t - 1]) * COST;
  return out;
}

const mean = (x) => { let s = 0; for (const v of x) s += v; return s / x.length; };
function spread(x, m = mean(x)) { let s = 0; for (const v of x) s += (v - m) ** 2; return Math.sqrt(s / x.length); }

/** Average gain divided by how bumpy it is, per day. */
export function sharpe(x) { const m = mean(x), sd = spread(x, m); return sd > 1e-12 ? m / sd : 0; }

/** Chance that a standard normal value is below z (West's version of Hart's method). */
export function normalCDF(z) {
  const x = Math.abs(z);
  if (x > 37) return z > 0 ? 1 : 0;
  const e = Math.exp(-x * x / 2);
  let p;
  if (x < 7.07106781186547) {
    const top = [0.0352624965998911, 0.700383064443688, 6.37396220353165, 33.912866078383, 112.079291497871, 221.213596169931, 220.206867912376];
    const low = [0.0883883476483184, 1.75566716318264, 16.064177579207, 86.7807322029461, 296.564248779674, 637.333633378831, 793.826512519948, 440.413735824752];
    p = e * top.reduce((s, k) => s * x + k, 0) / low.reduce((s, k) => s * x + k, 0);
  } else {
    p = e / (x + 1 / (x + 2 / (x + 3 / (x + 4 / (x + 0.65))))) / 2.506628274631;
  }
  return z > 0 ? 1 - p : p;
}
/** The z with that chance below it: halve the search range until it is exact. */
export function normalInverse(p) {
  let low = -10, high = 10;
  for (let i = 0; i < 70; i++) { const mid = (low + high) / 2; if (normalCDF(mid) < p) low = mid; else high = mid; }
  return (low + high) / 2;
}

/** The best daily Sharpe that pure luck should produce after this many tries. */
export function luckBar(tries, days) {
  const n = Math.max(tries, 2), g = 0.5772156649015329;
  return ((1 - g) * normalInverse(1 - 1 / n) + g * normalInverse(1 - 1 / (n * Math.E))) / Math.sqrt(days);
}

/** Chance that the true Sharpe is above the bar. Nothing to judge is never a pass. */
export function confidence(x, bar) {
  const m = mean(x), sd = spread(x, m);
  if (!(sd > 1e-12)) return 0;
  const score = m / sd;
  let skew = 0, kurt = 0;
  for (const v of x) { const z = (v - m) / sd; skew += z ** 3; kurt += z ** 4; }
  const room = 1 - (skew / x.length) * score + ((kurt / x.length - 1) / 4) * score * score;
  return room > 0 ? normalCDF((score - bar) * Math.sqrt(x.length - 1) / Math.sqrt(room)) : 0;
}

/**
 * The referee. `names` are tested together, as one search, after `before` earlier tries.
 * Only an idea that beats luck gets its one look at the sealed days.
 */
export function review(close, names, before) {
  let best = names[0], score = -Infinity, gains = new Float64Array(0);
  for (const name of names) {
    const x = returns(close, name), s = sharpe(x.subarray(0, BUILD_DAYS));
    if (s > score) { best = name; score = s; gains = x; }
  }
  const tries = before + names.length, bar = luckBar(tries, BUILD_DAYS);
  const sure = confidence(gains.subarray(0, BUILD_DAYS), bar), opened = sure > PASS;
  const sealed = opened ? sharpe(gains.subarray(BUILD_DAYS)) * YEAR : null;
  return { name: best, searched: names.length, tries, score: score * YEAR, bar: bar * YEAR, confidence: sure, sealed, passed: opened && sealed > 0 && sealed >= score * YEAR / 2 };
}

/** What $10,000 would have become, every `step` days up to `days`. */
export function growth(close, name, days, step = 7) {
  const x = returns(close, name), out = [];
  let value = 10000;
  for (let t = 0; t < days; t++) { value *= 1 + x[t]; if (t % step === 0 || t === days - 1) out.push({ t, value }); }
  return out;
}

export const LIMITS = Object.freeze({ risk: 0.005, cap: 0.1, open: 5, dayStop: 0.02 });

/** The money rules, in the same order as gate.py. Returns the reason an order is blocked, or "". */
export function gate({ qty, entry, stop, equity, open, pnl, kill }) {
  if (kill) return "the KILL switch is on";
  if (![qty, entry, stop, equity, open, pnl].every(Number.isFinite)) return "a number is missing or broken";
  if (equity <= 0) return "the account is empty";
  if (pnl <= -LIMITS.dayStop * equity) return "the daily loss limit was hit";
  if (open < 0 || open >= LIMITS.open) return "too many open positions";
  if (!(stop > 0 && stop < entry)) return "the stop must be below the entry price";
  const most = biggest({ entry, stop, equity });
  if (!Number.isInteger(qty) || qty <= 0 || qty > most) return `size not allowed: the most is ${most} ${most === 1 ? "share" : "shares"}`;
  return "";
}
export const biggest = ({ entry, stop, equity }) => Math.floor(Math.min(equity * LIMITS.risk / (entry - stop), equity * LIMITS.cap / entry));
