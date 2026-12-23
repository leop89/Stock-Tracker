// Work out what was actually traded. Filings describe the same thing many ways, and
// options must never be mistaken for shares: buying a put is a bet AGAINST the stock.

// Same company, new symbol: keep its history together (and priceable).
const RENAMED = { FB: "META", SQ: "XYZ", ANTM: "ELV", BLL: "BALL", UTX: "RTX", CTL: "LUMN", WLTW: "WTW", PKI: "RVTY", ABC: "COR", "BROADCOM INC.": "AVGO" };
// Symbols that other companies have since taken over (LB is LandBridge now, HCP was HashiCorp),
// so these only apply when the company's name fits too.
const RENAMED_IF = {
  MMC: ["MRSH", /marsh/i], FLT: ["CPAY", /fleetcor|corpay/i], PEAK: ["DOC", /healthpeak/i], HCP: ["DOC", /^hcp|healthpeak/i],
  BK: ["BNY", /new york mellon|\bbny\b/i], NCR: ["VYX", /\bncr\b/i], HRS: ["LHX", /harris/i], JEC: ["J", /jacobs/i],
  SYMC: ["GEN", /symantec/i], NLOK: ["GEN", /norton/i], KORS: ["CPRI", /kors/i], COH: ["TPR", /coach/i], PCLN: ["BKNG", /priceline/i],
  DWDP: ["DD", /dowdupont/i], TMK: ["GL", /torchmark/i], RE: ["EG", /everest/i], CDAY: ["DAY", /ceridian/i], ADS: ["BFH", /alliance data/i],
  MYL: ["VTRS", /mylan|viatris/i], COG: ["CTRA", /cabot/i], FI: ["FISV", /fiserv/i], CBG: ["CBRE", /cbre/i], HCN: ["WELL", /welltower|health care reit/i],
  GPS: ["GAP", /\bgap\b/i], HTA: ["HR", /healthcare trust/i], CTRP: ["TCOM", /ctrip/i], CHK: ["EXE", /chesapeake/i], LB: ["BBWI", /l brands|bath/i]
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function describeOption(kind, strike, m, d, y) {
  const date = +m >= 1 && +m <= 12 ? `${MONTHS[+m - 1]} ${+d}, ${String(y).length === 2 ? `20${y}` : y}` : "";
  return [kind, strike ? `$${+strike}` : "", date ? `expires ${date}` : ""].filter(Boolean).join(" ");
}

/** "MSFT US 01.17.25 C165" and "SPY160219P00180000" → {ticker, option}. */
function optionSymbol(s) {
  let m = s.match(/^(\S+) US (\d\d)\.(\d\d)\.(\d{2,4}) ([CP])([\d.]+)$/);
  if (m) return { ticker: m[1], option: describeOption(m[5] === "C" ? "Call" : "Put", m[6], m[2], m[3], m[4]) };
  m = s.match(/^([A-Z]{1,5})(\d\d)(\d\d)(\d\d)([CP])(\d{8})$/);
  return m ? { ticker: m[1], option: describeOption(m[5] === "C" ? "Call" : "Put", m[6] / 1000, m[3], m[4], m[2]) } : null;
}

/** Contract terms from free text: "CALL … Strike price $340; Expires 2/19/2027". */
export const optionTerms = (text) => optionInName(String(text), true);

/** Option details written into an asset name, "" if it isn't an option. */
function optionInName(name, isOption) {
  const says = /\bOption Type:|\b(call|put)s?\b[^a-z]*\boptions?\b|\boptions?\b[^a-z]*\b(call|put)s?\b|\b(call|put)s?\b.*\b(strike|expir)|\bstock options?\b|\b(call|put) \d/i.test(name);
  if (!says && !isOption) return "";
  const kind = name.match(/\b(call|put)s?\b/i)?.[1].toLowerCase();
  const strike = (name.match(/strike[^$]{0,20}\$\s?([\d,]*\d(?:\.\d+)?)/i) ?? name.match(/\$\s?([\d,]*\d(?:\.\d+)?)/))?.[1].replace(/,/g, "");
  const date = name.match(/(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/) ?? [];
  return describeOption(kind === "call" ? "Call" : kind === "put" ? "Put" : "Option", kind && strike, date[1], date[2], date[3]);
}

function cleanTicker(raw, company) {
  let s = raw.replace("/", ".").replace(/^([A-Z]+)-([A-Z])$/, "$1.$2"); // BRK/B, BRK-B → BRK.B
  s = s.replace(/^([A-Z]+)-USD$/, "$$$1"); // coins are $BTC, so they can't be mistaken for the fund called BTC
  s = RENAMED[s] ?? s;
  s = s.split(/\s+/).find((x) => /^[A-Z0-9$][A-Z0-9.$-]*$/.test(x)) ?? ""; // "JNJ KVUE" (a spin-off) → JNJ; "-- RTX" → RTX
  // Data-vendor IDs for notes and private stakes (8376923Z) aren't stocks. Nor is RILA:
  // it's a Prudential annuity that happens to share a real fund's symbol.
  if (!s || s === "N.A" || s === "NONE" || s === "RILA" || /^\d{4,}[A-Z]$/.test(s)) return "--";
  const [to, name] = RENAMED_IF[s] ?? [];
  return to && name.test(company) ? to : RENAMED[s] ?? s;
}

const KEEP = new Set("ETF ETN LLC LP LLP PLC ADR ADS NV SA AG SE AB USA US UK REIT SPDR CBOE II III IV VI NASDAQ NYSE IBM KLA CME CSX AMD ASML MPLX DFA CSPC OGE UGI RTX TJX".split(" "));
const LOWER = new Set(["of", "and", "the", "for", "in", "de"]);
const SHORT = new Set(["CO", "INC", "LTD", "INS", "GRP", "INTL", "TR", "CORP", "FD", "BD", "NEW"]);

/** Readable company name: no share-class boilerplate, and no SHOUTING. */
export function tidyCompany(name) {
  let s = String(name || "").replace(/\s*\bOption Type:.*$/i, "").replace(/[\s,\-–(]*\b(\d+ )?(call|put)s?\b.*(option|opts|strike|expir|\$).*$/i, "").replace(/\s+/g, " ").trim();
  s = s.replace(/[\s,\-–]*(Class [A-Z] )?\b(Common (Stock|Shares?|Units?)|Capital (Stock|Shares?)|Ordinary Shares?)\b.*$/i, "").replace(/[\s,\-–]+$/, "") || s;
  if (/[a-z]/.test(s) || !/[A-Z]{4}/.test(s)) return s;
  return s.split(" ").map((w, i) => {
    const bare = w.replace(/[^A-Z]/g, "");
    if (KEEP.has(bare) || /[/.\d&]/.test(w.replace(/\.$/, ""))) return w;
    if (i && LOWER.has(w.toLowerCase())) return w.toLowerCase();
    if (!SHORT.has(bare) && (bare.length <= 2 || !/[AEIOUY]/.test(bare))) return w;
    return w.toLowerCase().replace(/(^|[-(])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  }).join(" ");
}

/** @returns {{ticker:string, company:string, option:string}} ticker "--" if it isn't a stock */
export function identifyAsset(ticker, company, isOption = false) {
  const raw = String(ticker ?? "").split(":")[0].toUpperCase().trim();
  const symbol = optionSymbol(raw);
  const name = String(company || "");
  return {
    ticker: cleanTicker(symbol?.ticker ?? raw, name),
    company: tidyCompany(name),
    option: symbol?.option ?? optionInName(name, isOption)
  };
}
