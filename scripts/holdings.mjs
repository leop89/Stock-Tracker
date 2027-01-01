// What state and local officials own, from open data that invites reuse:
//   Washington State  data.wa.gov ehbc-shxw (Public Disclosure Commission, public domain)
//   San Francisco     data.sfgov.org mwqh-x2wn (Ethics Commission, PDDL)
// California's own portal asks automated visitors to stay out, so it isn't used.
//
// These are yearly statements of holdings in wide ranges, not trades.
//
// Privacy: the raw records hold home addresses, phone numbers and relatives' names, and some
// filers type a child's name into a description. Nothing a filer typed is ever published: a
// line counts only if it matches a stock the site knows, and is shown under that stock's own
// name. Staff and volunteer boards are left out; only officials with real authority are listed.
import { nameKey } from "./official.mjs";
import { toISODate } from "../js/lib/format.js";

const WASHINGTON = "https://data.wa.gov/resource/ehbc-shxw.json";
const SAN_FRANCISCO = "https://data.sfgov.org/resource/mwqh-x2wn.json";

/** Office as filed → [title, group]. Offices that aren't here are left out. */
export const WA_OFFICES = {
  GOVERNOR: ["Governor", "statewide"], "LIEUTENANT GOVERNOR": ["Lieutenant Governor", "statewide"], "ATTORNEY GENERAL": ["Attorney General", "statewide"],
  "SECRETARY OF STATE": ["Secretary of State", "statewide"], "STATE TREASURER": ["State Treasurer", "statewide"], "STATE AUDITOR": ["State Auditor", "statewide"],
  "INSURANCE COMMISSIONER": ["Insurance Commissioner", "statewide"], "PUBLIC LANDS COMMISSIONER": ["Commissioner of Public Lands", "statewide"],
  "SUPERINTENDENT OF PUBLIC INSTRUCTION": ["Superintendent of Public Instruction", "statewide"], "STATE AGENCY DIRECTOR": ["State agency director", "statewide"],
  "STATE SENATOR": ["State Senator", "legislature"], "STATE REPRESENTATIVE": ["State Representative", "legislature"],
  "STATE SUPREME COURT JUSTICE": ["Supreme Court Justice", "judge"], "APPEALS COURT JUDGE": ["Appeals Court Judge", "judge"], "SUPERIOR COURT JUDGE": ["Superior Court Judge", "judge"],
  "DISTRICT COURT JUDGE": ["District Court Judge", "judge"], "MUNICIPAL COURT JUDGE": ["Municipal Court Judge", "judge"],
  "COUNTY EXECUTIVE": ["County Executive", "county"], "COUNTY COMMISSIONER": ["County Commissioner", "county"], "COUNTY COUNCIL MEMBER": ["County Council", "county"],
  "COUNTY SHERIFF": ["Sheriff", "county"], "COUNTY PROSECUTOR": ["Prosecutor", "county"], "COUNTY ASSESSOR": ["Assessor", "county"], "COUNTY TREASURER": ["County Treasurer", "county"],
  "COUNTY AUDITOR": ["County Auditor", "county"], "COUNTY CLERK": ["County Clerk", "county"], "COUNTY ASSESSOR-TREASURER": ["Assessor-Treasurer", "county"],
  "PORT COMMISSIONER": ["Port Commissioner", "county"], "PUBLIC UTILITY COMMISSIONER": ["Public Utility Commissioner", "county"],
  MAYOR: ["Mayor", "city"], "CITY COUNCIL MEMBER": ["City Council", "city"], "CITY COUNCIL PRESIDENT": ["City Council President", "city"], "CITY ATTORNEY": ["City Attorney", "city"]
};
const SF_OFFICES = {
  // post as filed, and the department it must belong to
  Mayor: /mayor/i, Supervisor: /board of supervisors/i, "Assessor-Recorder": /assessor/i, "City Attorney": /city attorney/i, "District Attorney": /district attorney/i,
  "Public Defender": /public defender/i, Sheriff: /sheriff/i, Treasurer: /treasurer/i, "City Administrator": /city administrator/i, Controller: /controller/i,
  "Fire Chief": /fire/i, "Chief of Police": /police/i
};
/** Only the listed offices are asked for, so staff records are never downloaded. */
const SF_QUERY = Object.keys(SF_OFFICES).map((t) => `offices like '%${t} --- %'`).join(" OR ");
const GROUP_ORDER = ["statewide", "legislature", "judge", "county", "city"];

/* ---------- Which stock is it? ---------- */
const SHORT_NAMES = {
  amazon: "AMZN", google: "GOOGL", alphabet: "GOOGL", facebook: "META", meta: "META", disney: "DIS", "walt disney": "DIS", costco: "COST", cisco: "CSCO", uber: "UBER", "jp morgan": "JPM",
  "jp morgan chase": "JPM", "jpmorgan": "JPM", chase: "JPM", exxon: "XOM", "exxon mobil": "XOM", "exxonmobil": "XOM", "berkshire hathaway": "BRK.B", "coca cola": "KO", pepsi: "PEP", "at t": "T", att: "T",
  verizon: "VZ", comcast: "CMCSA", "home depot": "HD", "goldman sachs": "GS", "advanced micro devices": "AMD", amd: "AMD", salesforce: "CRM", palantir: "PLTR", qualcomm: "QCOM", caterpillar: "CAT",
  "johnson johnson": "JNJ", "procter gamble": "PG", "bank america": "BAC", "general electric": "GE", ibm: "IBM", merck: "MRK", "united health": "UNH", unitedhealth: "UNH", "eli lilly": "LLY", mastercard: "MA", airbnb: "ABNB", spotify: "SPOT", shopify: "SHOP", square: "XYZ", twitter: ""
};
const NOT_TICKERS = new Set(["NA", "N.A", "NONE", "UNKN", "UNK", "CASH", "IRA", "FUND", "ETF", "STOCK", "VARIOUS", "TBD", "LLC", "INC", "BOND"]);

/**
 * @param {{ticker:string, company:string, option:string}[]} known every trade on the site
 * @returns {{resolve:(ticker:string, name:string)=>string, names:Map<string,string>}}
 */
export function stockMatcher(known) {
  const names = new Map(), byName = new Map();
  for (const t of known) {
    if (t.option || !t.company || names.has(t.ticker)) continue;
    names.set(t.ticker, t.company);
    const k = nameKey(t.company);
    if (k.length < 3) continue;
    if (!byName.has(k)) byName.set(k, new Set());
    byName.get(k).add(t.ticker);
  }
  const fromName = (name) => {
    const k = nameKey(name);
    const short = SHORT_NAMES[k];
    if (short !== undefined) return names.has(short) ? short : "";
    const found = byName.get(k);
    return found?.size === 1 ? [...found][0] : "";
  };
  const firstWords = (s) => nameKey(s).split(" ").filter((w) => w.length > 2).map((w) => w.slice(0, 4));
  return {
    names,
    resolve(ticker, name) {
      const typedSymbol = String(ticker ?? "").toUpperCase().trim().replace(/[/-]/, ".");
      const symbol = { BRKB: "BRK.B", BRKA: "BRK.A", GOOGLE: "GOOGL", LAM: "LRCX" }[typedSymbol] ?? typedSymbol;
      if (names.has(symbol) && !NOT_TICKERS.has(symbol)) {
        // "CASH" is both a bank's symbol and what people write for cash, so the name must fit too.
        const typed = firstWords(name ?? ""), real = firstWords(names.get(symbol));
        const saysSymbol = new RegExp(`\\b${symbol.replace(/\W/g, "\\$&")}\\b`).test(String(name ?? "").toUpperCase());
        if (!typed.length || saysSymbol || typed.some((w) => real.includes(w))) return symbol;
      }
      return fromName(name ?? "");
    }
  };
}

/* ---------- Shared ---------- */
/** Several accounts can hold the same stock: add their ranges up. high 0 = no upper limit. */
function addUp(lines) {
  const out = new Map();
  for (const { ticker, low, high, sold = "" } of lines) {
    const k = `${ticker}|${sold}`, h = out.get(k);
    if (!h) out.set(k, { ticker, low, high, sold });
    else { h.low += low; h.high = h.high && high ? h.high + high : 0; }
  }
  return [...out.values()].sort((a, b) => (a.sold ? 1 : 0) - (b.sold ? 1 : 0) || b.low - a.low || b.high - a.high || (a.ticker < b.ticker ? -1 : 1))
    .map((h) => [h.ticker, h.low, h.high, ...(h.sold ? [h.sold] : [])]);
}
const day = (s) => toISODate(s);
const capitals = (s) => s.toLowerCase().replace(/(^|[\s/(.'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
/** "APPEALS, COURT OF DIV III" → "Court of Appeals, Division III"; "YAKIMA CO DIST CT" → "Yakima County District Court" */
const tidyBody = (s) => capitals(String(s ?? "").replace(/\b(CITY|TOWN) OF\b/g, "").replace(/\s*-\s*(ELEC|APPT)\b.*$/i, "").replace(/[*]/g, "").replace(/\s+\d+\s*$/, ""))
  .replace(/^Appeals, Court Of Div (\w+)$/, (_, n) => `Court of Appeals, Division ${n.toUpperCase()}`)
  .replace(/\bCo\b/g, "County").replace(/\bDist Ct\b/, "District Court").replace(/\bPud\b/, "PUD").replace(/\bOf\b/g, "of").replace(/\s+/g, " ").replace(/[\s,-]+$/, "").trim();
/** "DENNIS L. HECK" → "Dennis L. Heck"; "DUERR DAVINA W" (surname first) → "Davina W Duerr" */
const tidyName = (s) => {
  const name = String(s).replace(/\s+/g, " ").trim();
  if (/[a-z]/.test(name)) return name;
  const w = capitals(name).split(" ");
  return (w.length > 2 && /^[A-Z]$/.test(w[w.length - 1]) ? [...w.slice(1), w[0]] : w).join(" ").replace(/\bMc([a-z])/g, (_, c) => `Mc${c.toUpperCase()}`);
};

/* ---------- Washington ---------- */
const waRange = (v) => { const [a, b] = String(v).split("-"); return { low: +a || 0, high: b ? +b + 1 : 0 }; }; // "0-29999" → 0 to 30,000; "1000000-" has no top

/** Rows of the state's dataset → the latest statement of each official in office. */
export function washingtonPeople(rows, resolve) {
  const latest = new Map();
  for (const r of rows) { const p = latest.get(r.person_id); if (!p || r.period_end > p.period_end) latest.set(r.person_id, r); }
  const people = [], stats = { officials: 0, lines: 0, matched: 0 };
  for (const r of latest.values()) {
    let accounts, offices;
    try { accounts = JSON.parse(r.json).statement?.accounts?.data ?? []; offices = JSON.parse(r.offices || "[]"); } catch { continue; }
    const today = new Date().toISOString().slice(0, 10);
    const held = offices.filter((o) => WA_OFFICES[o.office] && (!o.end_date || o.end_date > today))
      .sort((a, b) => GROUP_ORDER.indexOf(WA_OFFICES[a.office][1]) - GROUP_ORDER.indexOf(WA_OFFICES[b.office][1]));
    if (!held.length) continue;
    stats.officials++;
    const lines = [];
    let listed = 0;
    for (const a of accounts) {
      if (a.category !== "stocks") continue;
      for (const s of a.assets ?? []) {
        stats.lines++; listed++;
        const ticker = resolve(s.ticker, s.name);
        if (ticker) { stats.matched++; lines.push({ ticker, ...waRange(s.value) }); }
      }
    }
    if (!lines.length) continue;
    const [title, group] = WA_OFFICES[held[0].office];
    const body = ["statewide", "legislature"].includes(group) ? "" : tidyBody(held[0].jurisdiction);
    people.push({ name: tidyName(r.name), title, body, group, place: "WA", asOf: [day(r.period_end), day(r.receipt_date)].sort()[0], other: listed - lines.length, filed: day(r.receipt_date), url: /^https:\/\/my\.pdc\.wa\.gov\//.test(r.url?.url ?? "") ? r.url.url : "", holdings: addUp(lines) });
  }
  return { people, stats };
}

/* ---------- San Francisco ---------- */
const SF_TOP = { 2000: 10_000, 10000: 100_000, 100000: 1_000_000, 1000000: 0 };

function sfOffice(row) {
  for (const o of String(row.offices ?? "").split(/;|\n|\|/)) {
    const [post = "", body = ""] = o.split(" --- ");
    if (SF_OFFICES[post.trim()]?.test(body.split("~").pop())) return post.trim();
  }
  return "";
}

/**
 * The latest December 31 that everyone should have filed for. Statements are due in April, so until
 * May the year before last is still the newest complete one, even if a few people file early.
 */
export function lastDue(today) {
  return `${today.getUTCFullYear() - (today.getUTCMonth() >= 4 ? 1 : 2)}-12-31`;
}

/** Rows of the city's Schedule A-1 dataset → each listed official's latest yearly statement. */
export function sanFranciscoPeople(rows, resolve, today = new Date()) {
  const byFiler = Map.groupBy(rows, (r) => r.filerid);
  // Someone who left office files a last statement partway through a year and no yearly one after.
  const lastYearly = rows.map((r) => day(r.periodend)).filter((d) => d.endsWith("-12-31") && d <= lastDue(today)).sort().pop() ?? "";
  const people = [], stats = { officials: 0, lines: 0, matched: 0 };
  for (const list of byFiler.values()) {
    const newest = list.reduce((a, r) => (r.periodend > a.periodend || (r.periodend === a.periodend && r.filingdate > a.filingdate) ? r : a));
    const title = sfOffice(newest);
    if (!title || day(newest.periodend) < lastYearly) continue;
    stats.officials++;
    const lines = [], statement = list.filter((x) => x.filingid === newest.filingid);
    for (const r of statement) {
      stats.lines++;
      const ticker = resolve("", r.nameofbusinessentity);
      if (!ticker) continue;
      stats.matched++;
      lines.push({ ticker, low: +r.fairmarketvalue || 0, high: SF_TOP[+r.fairmarketvalue] ?? 0, sold: r.datedisposed ? day(r.datedisposed) : "" });
    }
    if (!lines.length) continue;
    const [last, first = ""] = newest.filername.split(",").map((s) => s.trim());
    people.push({ name: `${first} ${last}`.trim(), title, body: "San Francisco", group: "city", place: "SF", asOf: [day(newest.periodend), day(newest.filingdate)].sort()[0], other: statement.length - lines.length, filed: day(newest.filingdate), url: "", holdings: addUp(lines) });
  }
  return { people, stats };
}

/* ---------- Network ---------- */
async function pages(base, query, userAgent) {
  const out = [];
  for (let offset = 0; offset < 200_000; offset += 2000) {
    const url = `${base}?${new URLSearchParams({ ...query, $order: ":id", $limit: "2000", $offset: String(offset) })}`;
    const res = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(base).hostname}: ${(await res.text()).slice(0, 300)}`);
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < 2000) return out;
  }
  throw new Error("too many rows");
}

/** @returns {Promise<object>} the contents of data/holdings.json */
export async function buildHoldings({ known, userAgent, log }) {
  const { resolve, names } = stockMatcher(known);
  const since = `${+lastDue(new Date()).slice(0, 4) - 1}-12-31`; // the last two yearly statements
  const [wa, sf] = await Promise.all([
    pages(WASHINGTON, { $select: "person_id,name,receipt_date,period_end,json,url,offices", $where: `period_end >= '${since}' AND json IS NOT NULL` }, userAgent).then((r) => washingtonPeople(r, resolve)),
    pages(SAN_FRANCISCO, { $select: "filerid,filingid,filername,filingdate,offices,periodend,fairmarketvalue,nameofbusinessentity,datedisposed", $where: `periodend >= '${since}' AND natureofinvestment != 'Partnership' AND (${SF_QUERY})` }, userAgent).then((r) => sanFranciscoPeople(r, resolve))
  ]);
  log(`  Washington ${JSON.stringify(wa.stats)}, San Francisco ${JSON.stringify(sf.stats)}`);
  const people = [...wa.people, ...sf.people].sort((a, b) => (a.name < b.name ? -1 : 1));
  const used = new Set(people.flatMap((p) => p.holdings.map(([t]) => t)));
  return { generatedAt: new Date().toISOString(), reviewed: { WA: wa.stats.officials }, names: Object.fromEntries([...used].sort().map((t) => [t, names.get(t)])), people };
}
