// Deterministic sample data with FICTIONAL members, so every feature can be shown
// without attributing invented trades to real people. Generated from a seeded PRNG,
// anchored to "now" so date ranges, consensus windows and "new" badges behave.
import { makeTrade } from "./normalize.js";
import { msToISO, DAY_MS } from "../lib/format.js";

function mulberry32(seed) {
  return function next() {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// name, chamber, party, state, committees, trading style (tickers they favour)
/** @type {[string, string, string, string, string[], string[]][]} */
const MEMBERS = [
  ["Avery Holt", "Senate", "R", "TX", ["SSAS", "SSCM"], ["LMT", "RTX", "NOC", "GD", "XOM", "BA"]],
  ["Dana Whitaker", "Senate", "D", "VA", ["SLIN", "SSBK"], ["MSFT", "NVDA", "JPM", "GS", "CRWD"]],
  ["Marcus Bell", "Senate", "R", "FL", ["SSHR", "SSFI"], ["UNH", "PFE", "LLY", "ABBV", "AAPL"]],
  ["Priya Raman", "Senate", "D", "MN", ["SSAF", "SSEV"], ["ADM", "DE", "NEE", "TSN", "COST"]],
  ["Colin Brandt", "Senate", "R", "MT", ["SSEG", "SSAP"], ["CVX", "COP", "OXY", "EOG", "XOM"]],
  ["Elena Ortiz", "Senate", "I", "ME", ["SSVA", "SSGA"], ["AMZN", "GOOGL", "PANW", "V", "MA"]],
  ["Grant Mercer", "House", "R", "OH", ["HSAS", "HSHM"], ["LMT", "GD", "PLTR", "LHX", "HII"]],
  ["Hannah Cole", "House", "D", "CA", ["HSIF", "HSJU"], ["NVDA", "AAPL", "META", "GOOGL", "AMD", "AVGO"]],
  ["Isaac Moreno", "House", "R", "AZ", ["HSBA", "HSWM"], ["JPM", "BAC", "WFC", "SCHW", "BLK"]],
  ["Julia Park", "House", "D", "WA", ["HSSY", "HSIF"], ["MSFT", "AMZN", "TSLA", "NVDA", "CRM"]],
  ["Kevin Doyle", "House", "R", "GA", ["HSAG", "HSPW"], ["DE", "UNP", "CSX", "ADM", "DAL"]],
  ["Lena Fischer", "House", "D", "NY", ["HSBA", "HSFA"], ["GS", "MS", "V", "AAPL", "DIS"]],
  ["Miles Turner", "House", "R", "TN", ["HSED", "HSVR"], ["HCA", "UNH", "CVS", "JNJ", "MRK"]],
  ["Nora Quinn", "House", "D", "IL", ["HSPW", "HSSM"], ["UPS", "FDX", "BA", "GM", "F"]],
  ["Owen Hart", "House", "R", "NC", ["HSII", "HSBU"], ["XOM", "CVX", "SLB", "HAL", "KMI"]],
  ["Paula Reyes", "House", "D", "NM", ["HSAP", "HSED"], ["AAPL", "MSFT", "COST", "WMT", "KO"]],
  ["Quentin Shaw", "House", "R", "SC", ["HSZS", "HLIG"], ["NVDA", "TSM", "INTC", "AMD", "PLTR"]],
  ["Rosa Lindqvist", "House", "D", "OR", ["HSAG", "HSII"], ["NEE", "FSLR", "ENPH", "DE", "ADM"]],
  ["Samuel Price", "House", "R", "IN", ["HSWM", "HSHA"], ["BRK.B", "JPM", "AMZN", "AAPL", "UNH"]],
  ["Tessa Grant", "House", "D", "MI", ["HSIF", "HSVR"], ["GM", "F", "TSLA", "PFE", "MRNA"]]
];

const COMPANY = {
  LMT: "Lockheed Martin Corp", RTX: "RTX Corp", NOC: "Northrop Grumman Corp", GD: "General Dynamics Corp", XOM: "Exxon Mobil Corp",
  BA: "Boeing Co", MSFT: "Microsoft Corp", NVDA: "NVIDIA Corp", JPM: "JPMorgan Chase & Co", GS: "Goldman Sachs Group Inc",
  CRWD: "CrowdStrike Holdings Inc", UNH: "UnitedHealth Group Inc", PFE: "Pfizer Inc", LLY: "Eli Lilly & Co", ABBV: "AbbVie Inc",
  AAPL: "Apple Inc", ADM: "Archer-Daniels-Midland Co", DE: "Deere & Co", NEE: "NextEra Energy Inc", TSN: "Tyson Foods Inc",
  COST: "Costco Wholesale Corp", CVX: "Chevron Corp", COP: "ConocoPhillips", OXY: "Occidental Petroleum Corp", EOG: "EOG Resources Inc",
  AMZN: "Amazon.com Inc", GOOGL: "Alphabet Inc Class A", PANW: "Palo Alto Networks Inc", V: "Visa Inc", MA: "Mastercard Inc",
  PLTR: "Palantir Technologies Inc", LHX: "L3Harris Technologies Inc", HII: "Huntington Ingalls Industries", META: "Meta Platforms Inc",
  AMD: "Advanced Micro Devices Inc", AVGO: "Broadcom Inc", BAC: "Bank of America Corp", WFC: "Wells Fargo & Co",
  SCHW: "Charles Schwab Corp", BLK: "BlackRock Inc", TSLA: "Tesla Inc", CRM: "Salesforce Inc", UNP: "Union Pacific Corp",
  CSX: "CSX Corp", DAL: "Delta Air Lines Inc", MS: "Morgan Stanley", DIS: "Walt Disney Co", HCA: "HCA Healthcare Inc",
  CVS: "CVS Health Corp", JNJ: "Johnson & Johnson", MRK: "Merck & Co Inc", UPS: "United Parcel Service Inc", FDX: "FedEx Corp",
  GM: "General Motors Co", F: "Ford Motor Co", SLB: "Schlumberger NV", HAL: "Halliburton Co", KMI: "Kinder Morgan Inc",
  WMT: "Walmart Inc", KO: "Coca-Cola Co", TSM: "Taiwan Semiconductor Mfg", INTC: "Intel Corp", FSLR: "First Solar Inc",
  ENPH: "Enphase Energy Inc", "BRK.B": "Berkshire Hathaway Inc Class B", MRNA: "Moderna Inc"
};

const BUCKETS = [
  [0.58, 1_001, 15_000], [0.2, 15_001, 50_000], [0.09, 50_001, 100_000], [0.065, 100_001, 250_000],
  [0.035, 250_001, 500_000], [0.02, 500_001, 1_000_000], [0.01, 1_000_001, 5_000_000]
];

const COMMITTEE_NAMES = {
  SSAS: "Senate Armed Services", SSCM: "Senate Commerce, Science, and Transportation", SLIN: "Senate Intelligence",
  SSBK: "Senate Banking, Housing, and Urban Affairs", SSHR: "Senate Health, Education, Labor, and Pensions", SSFI: "Senate Finance",
  SSAF: "Senate Agriculture, Nutrition, and Forestry", SSEV: "Senate Environment and Public Works", SSEG: "Senate Energy and Natural Resources",
  SSAP: "Senate Appropriations", SSVA: "Senate Veterans' Affairs", SSGA: "Senate Homeland Security and Governmental Affairs",
  HSAS: "House Armed Services", HSHM: "House Homeland Security", HSIF: "House Energy and Commerce", HSJU: "House Judiciary",
  HSBA: "House Financial Services", HSWM: "House Ways and Means", HSSY: "House Science, Space, and Technology", HSAG: "House Agriculture",
  HSPW: "House Transportation and Infrastructure", HSFA: "House Foreign Affairs", HSED: "House Education and Workforce",
  HSVR: "House Veterans' Affairs", HSSM: "House Small Business", HSII: "House Natural Resources", HSBU: "House Budget",
  HSAP: "House Appropriations", HSZS: "House Select Committee on the CCP", HLIG: "House Intelligence", HSHA: "House Administration"
};

/** Roster in the same compact shape as data/roster.json. */
export function getDemoRoster() {
  const legs = MEMBERS.map(([name, c, p, s], i) => {
    const [f, ...rest] = name.split(" ");
    return { b: `DEMO${String(i + 1).padStart(2, "0")}`, f, n: "", l: rest.join(" "), o: name, c, p, s };
  });
  const comm = {};
  MEMBERS.forEach((m, i) => { comm[legs[i].b] = m[4]; });
  return { legs, comm, names: COMMITTEE_NAMES, demo: true };
}

export function getDemoTrades(now = Date.now(), count = 520) {
  const rand = mulberry32(20261223);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const allTickers = Object.keys(COMPANY);
  const anchor = now - 2 * DAY_MS;
  const span = 730 * DAY_MS;
  const trades = [];
  for (let i = 0; i < count; i++) {
    const m = MEMBERS[Math.floor(Math.pow(rand(), 1.35) * MEMBERS.length)]; // some members trade more
    const ticker = rand() < 0.5 ? pick(m[5]) : pick(allTickers);
    // Skew recent: more filings in the last year
    const t = anchor - Math.pow(rand(), 1.25) * span;
    let r = rand(); let bucket = BUCKETS[0];
    for (const b of BUCKETS) { if (r < b[0]) { bucket = b; break; } r -= b[0]; }
    const delay = rand() < 0.16 ? 46 + Math.floor(rand() * 70) : 6 + Math.floor(rand() * 38);
    const typeRoll = rand();
    const type = typeRoll < 0.56 ? "purchase" : typeRoll < 0.82 ? "sale (full)" : typeRoll < 0.97 ? "sale (partial)" : "exchange";
    const date = msToISO(t);
    trades.push(makeTrade({
      date,
      filed: msToISO(Math.min(t + delay * DAY_MS, now)),
      member: m[0], chamber: m[1], partyDirect: m[2],
      ticker, company: COMPANY[ticker], type,
      amount: (bucket[1] + bucket[2]) / 2
    }));
  }
  return trades.sort((a, b) => (a.date < b.date ? 1 : -1));
}
