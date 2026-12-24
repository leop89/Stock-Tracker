// Reads stock trades straight from the official House and Senate filings, to fill gaps in
// the main source and to keep the site going when that source is down.
//
//   House:  the Clerk's daily index (public_disc/financial-pdfs/2026FD.zip) lists every
//           filing; each electronic one is a PDF, read with `pdftotext -layout`.
//   Senate: the eFD search. Its first page asks visitors to confirm they understand the legal
//           limits on using these reports; the site's owner agreed to that for this job.
//
// Filings scanned from paper have no text, so they can't be read here.
// The parsers are pure and tested; only fetchHouse/fetchSenate touch the network.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipEntry } from "./house-index.mjs";
import { makeTrade } from "../js/data/normalize.js";
import { optionTerms } from "../js/data/assets.js";
import { toISODate } from "../js/lib/format.js";
import { displayName } from "../js/data/roster.js";

const HOUSE = "https://disclosures-clerk.house.gov/public_disc/";
const SENATE = "https://efdsearch.senate.gov";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Raise this when a reader improves, so reports it read before are read again. */
export const READER = 2;

/** @typedef {{code:string, id:string, member:string, chamber:"House"|"Senate", filed:string, scanned:boolean, year?:number}} Filing */

/* ---------- Amounts ---------- */
/** "$1,001 - $15,000" → 8000: ranges start a dollar above a round number, and the main source uses the round one. */
export function rangeMiddle(text) {
  const nums = (String(text).replace(/,/g, "").match(/\d+(\.\d+)?/g) ?? []).map(Number);
  if (!nums.length) return 0;
  if (nums.length === 1) return Math.round(nums[0]);
  return Math.round(((nums[0] % 10 === 1 ? nums[0] - 1 : nums[0]) + nums[1]) / 2);
}

/* ---------- House ---------- */
const ROW = /^\s*(?:(SP|DC|JT)\s+)?(\S.*?)\s+(P|S|E)(?: \((partial)\))?\s+(\d\d\/\d\d\/\d{4})\s+(\d\d\/\d\d\/\d{4})\s+(\$[\d,.]+|Over \$[\d,.]+|None)(?:\s*-)?(?:\s*(\$[\d,.]+))?\s*(?:\[?[xX]?\]?)?\s*$/;
const HEAD = /^\s*(ID\s+Owner\s+Asset|Type\s+Date|\$200\?|Gains >|Filing ID #)/;
const NOTE = /^\s*(F\s+S|S\s+O|D|C|L)\s*:\s*(.*)$/; // Filing Status, Subholding Of, Description, Comments, Location
const TYPE = { P: "buy", S: "sell", E: "exchange" };
/** Bonds, notes, private stakes and accounts: not listed stocks, even when a symbol is given. */
const NOT_STOCK = new Set(["GS", "CS", "PS", "HE", "HN", "AB", "BA", "IH", "OL", "RP", "VA", "WU", "FA", "5C", "5P", "5F", "DB", "PE", "PM", "RE", "TR"]);

/** @returns {{ticker:string, company:string, kind:string, option:string, type:string, date:string, amount:number, status:string}[]} */
export function parseHousePTR(text) {
  const rows = [];
  let row = null, note = "";
  for (const raw of text.replace(/\f/g, "\n").split("\n")) {
    const line = raw.replace(/\p{Cc}/gu, " "); // small capitals come through as control characters
    if (/^\s*\* For the complete list of asset type/.test(line)) break;
    if (!line.trim() || HEAD.test(line)) continue;
    const m = line.match(ROW);
    if (m) {
      row = { asset: m[2], type: TYPE[m[3]], date: m[5], low: m[7], high: m[8] ?? "", status: "", description: "" };
      rows.push(row); note = "";
      continue;
    }
    if (!row) continue;
    const n = line.match(NOTE);
    if (n) {
      note = n[1].replace(/\s+/g, "");
      if (note === "FS") row.status = n[2].trim();
      if (note === "D") row.description = n[2].trim();
    } else if (note === "D") row.description += ` ${line.trim()}`;
    else if (!note) {
      let rest = line.trim();
      if (!row.high) { const hi = rest.match(/\s*(\$[\d,]+(?:\.\d\d)?)$/); if (hi) { row.high = hi[1]; rest = rest.slice(0, hi.index).trim(); } }
      if (rest) row.asset += ` ${rest}`;
    }
  }
  return rows.map((r) => {
    const asset = r.asset.replace(/\s+/g, " ").trim();
    const kind = asset.match(/\[([A-Z0-9]{2})\]/)?.[1] ?? "";
    const symbols = [...asset.matchAll(/\(([A-Z][A-Z0-9./$-]{0,9})\)/g)];
    const last = symbols[symbols.length - 1];
    return {
      ticker: last?.[1] ?? "", company: (last ? asset.slice(0, last.index) : asset.replace(/\[..\]/, "")).trim(), kind,
      option: kind === "OP" ? optionTerms(r.description) : "", type: r.type, date: r.date,
      amount: rangeMiddle(`${r.low} ${r.high}`), status: r.status
    };
  });
}

/** Every trade report in the Clerk's yearly index. */
export function houseFilings(xml, year, roster) {
  const out = [];
  for (const [, body] of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const get = (t) => body.match(new RegExp(`<${t}>([^<]*)`))?.[1].trim() ?? "";
    if (get("FilingType") !== "P") continue;
    const id = get("DocID"), seat = get("StateDst");
    // A seat has one holder at a time, so state + district + surname finds the person whatever first name they filed under.
    // District lines move, so fall back to the state's only current member with that surname.
    const surname = (s) => s.toLowerCase().split(" ").pop();
    const same = roster?.legs.filter((l) => l.c === "House" && !l.x && l.s === seat.slice(0, 2) && surname(l.l) === surname(get("Last"))) ?? [];
    const leg = same.find((l) => l.d === +seat.slice(2)) ?? (same.length === 1 ? same[0] : null);
    out.push({ code: `${year}/${id}`, id, member: leg ? displayName(leg) : `${get("First")} ${get("Last")}`.replace(/\b(Mr|Mrs|Ms|Dr)\b\.?/g, "").replace(/\s+/g, " ").trim(), chamber: "House", filed: toISODate(get("FilingDate")), scanned: !/^2\d{7}$/.test(id), year });
  }
  return out;
}

/* ---------- Senate ---------- */
const plain = (s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;|&#160;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

export function parseSenatePTR(html) {
  const body = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, tr]) => {
    const [, date, , symbol, name, kind, type, amount] = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => plain(c[1]));
    if (!amount) return null;
    // With the ticker box left empty, the symbol is often in the name: "TPYP - Tortoise …", "Recruit Holdings ADR (RCRUY)"
    const before = name.match(/^([A-Z]{1,5}) ?- (?=\w)/), after = name.match(/\(([A-Z]{1,5}(?:\.[A-Z])?)\)/);
    const company = before && !(symbol && symbol !== "--") ? name.slice(before[0].length) : after ? name.slice(0, after.index).trim() : name;
    return {
      ticker: symbol && symbol !== "--" ? symbol.split(" ")[0] : before?.[1] ?? after?.[1] ?? "", company, kind,
      option: /option/i.test(kind) ? optionTerms(name) : "",
      type: /purchase/i.test(type) ? "buy" : /sale/i.test(type) ? "sell" : "exchange", date, amount: rangeMiddle(amount), status: ""
    };
  }).filter(Boolean);
}

/** Rows of the eFD search → filings. */
export function senateFilings(rows) {
  return rows.map(([first, last, , link, filed]) => {
    const m = link.match(/href="\/search\/view\/(ptr|paper)\/([0-9a-f-]{36})\//);
    return m && { code: (m[1] === "ptr" ? "s" : "p") + m[2], id: m[2], member: `${first} ${last}`.replace(/\s+/g, " ").trim(), chamber: "Senate", filed: toISODate(filed), scanned: m[1] === "paper" };
  }).filter(Boolean);
}

/* ---------- Shared shape ---------- */
const BOILERPLATE = /\b(the|new|common|ordinary|registered|stock|shares?|(un)?sponsored|adrs?|ads|american depositary (receipts?|shares?)|class [a-z]|incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|lp|nv|sa|ag|se|spa|asa|ab)\b/g;
export const nameKey = (s) => s.toLowerCase().replace(/&amp;|&/g, " and ").replace(/[.']/g, "").replace(/[^a-z0-9]+/g, " ").replace(BOILERPLATE, " ").replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();

/**
 * Look a company up by name among stocks the site already has. Only an exact match, once words
 * like "Inc" and "ADR" are set aside, that leads to a single symbol counts.
 */
export function symbolFinder(known) {
  const byName = new Map();
  for (const t of known) {
    const k = t.option ? "" : nameKey(t.company);
    if (k.length < 4) continue;
    if (!byName.has(k)) byName.set(k, new Set());
    byName.get(k).add(t.ticker);
  }
  return (name) => { const found = byName.get(nameKey(name)); return found?.size === 1 ? [...found][0] : ""; };
}

/** Parsed rows → the site's Trade records; anything that isn't a listed stock, fund, coin or option is dropped. */
export function toTrades(filing, parsed, findSymbol = null) {
  return parsed
    .map((r) => (r.ticker || !findSymbol || r.kind !== "Stock" ? r : { ...r, ticker: findSymbol(r.company) }))
    .filter((r) => r.ticker && !NOT_STOCK.has(r.kind) && !/bond|municipal|non-public|government/i.test(r.kind) && !/^deleted/i.test(r.status))
    .map((r) => {
      const coin = r.kind === "CT" || /crypto/i.test(r.kind);
      return makeTrade({ ...r, ticker: coin ? `${r.ticker.replace(/-USD$/, "")}-USD` : r.ticker, isOption: r.kind === "OP" || /option/i.test(r.kind), filed: filing.filed, member: filing.member, chamber: filing.chamber, filing: filing.code });
    })
    .filter((t) => t.date && t.ticker !== "--" && t.date <= t.filed && t.date >= "2012-01-01");
}

/* ---------- Network ---------- */
export function officialSource({ userAgent, roster, findSymbol = null, gapMs = 400, senateGapMs = 2000 }) {
  const jar = new Map();
  async function get(url, options = {}) {
    await sleep(url.startsWith(SENATE) ? Math.max(gapMs, senateGapMs) : gapMs); // the Senate site refuses visitors who hurry
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(60_000), ...options, headers: { "User-Agent": userAgent, ...(url.startsWith(SENATE) && jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...options.headers } });
    if (url.startsWith(SENATE)) for (const c of res.headers.getSetCookie()) { const [k, ...v] = c.split(";")[0].split("="); jar.set(k, v.join("=")); }
    return res;
  }

  async function listHouse(since) {
    const out = [];
    for (let y = +since.slice(0, 4); y <= new Date().getUTCFullYear(); y++) {
      const res = await get(`${HOUSE}financial-pdfs/${y}FD.zip`);
      if (res.status === 404) continue; // January, before the first filing of the year
      if (!res.ok) throw new Error(`House index: HTTP ${res.status}`);
      const xml = unzipEntry(Buffer.from(await res.arrayBuffer()), ".xml");
      if (!xml) throw new Error("House index: unreadable zip");
      out.push(...houseFilings(xml.toString("utf8"), y, roster));
    }
    if (!out.length) throw new Error("House index: no trade reports");
    return out.filter((f) => f.filed >= since);
  }

  async function listSenate(since) {
    const page = await (await get(`${SENATE}/search/home/`)).text();
    const token = page.match(/name="csrfmiddlewaretoken" value="([^"]+)"/)?.[1];
    if (!token) throw new Error("Senate search: start page changed");
    const form = { "Content-Type": "application/x-www-form-urlencoded" };
    await get(`${SENATE}/search/home/`, { method: "POST", headers: { ...form, Referer: `${SENATE}/search/home/` }, body: new URLSearchParams({ csrfmiddlewaretoken: token, prohibition_agreement: "1" }) });
    const [y, m, d] = since.split("-");
    const rows = [];
    for (let start = 0; start < 5000; start += 100) {
      const res = await get(`${SENATE}/search/report/data/`, {
        method: "POST", headers: { ...form, Referer: `${SENATE}/search/`, "X-CSRFToken": jar.get("csrftoken") ?? "" },
        body: new URLSearchParams({ start: String(start), length: "100", report_types: "[11]", filer_types: "[]", submitted_start_date: `${m}/${d}/${y} 00:00:00`, submitted_end_date: "", candidate_state: "", senator_state: "", office_id: "", first_name: "", last_name: "" })
      });
      if (!res.ok) throw new Error(`Senate search: HTTP ${res.status}`);
      const json = await res.json();
      rows.push(...json.data);
      if (json.data.length < 100) break;
    }
    if (!rows.length) throw new Error("Senate search: no trade reports");
    return senateFilings(rows);
  }

  /** Trades in one filing, or null if it was scanned from paper. */
  async function read(filing) {
    if (filing.scanned) return null;
    if (filing.chamber === "Senate") {
      const res = await get(`${SENATE}/search/view/ptr/${filing.id}/`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return toTrades(filing, parseSenatePTR(await res.text()), findSymbol);
    }
    const res = await get(`${HOUSE}ptr-pdfs/${filing.year}/${filing.id}.pdf`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const file = join(tmpdir(), `ptr-${filing.id}.pdf`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
    try {
      const { stdout } = await promisify(execFile)("pdftotext", ["-layout", file, "-"], { maxBuffer: 1e8 });
      return stdout.trim() ? toTrades(filing, parseHousePTR(stdout)) : null;
    } finally { await rm(file, { force: true }); }
  }
  return { listHouse, listSenate, read };
}
