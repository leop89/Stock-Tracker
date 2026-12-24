// Links to official filings, stored as short codes to keep the data files small:
//   "2026/20038026"  House PTR PDF       "f2026/…"  House annual-report PDF
//   "s<uuid>" / "p<uuid>"  Senate electronic / scanned-paper filing
//   "o<id>/<file>" / "a<id>/<file>"  executive branch trade report / annual report PDF at OGE
//   "https://…"  anything else on house.gov or senate.gov
// Everything else is dropped, so the site can only ever link to a government page.
const HOUSE = "https://disclosures-clerk.house.gov/public_disc/";
const OGE = "https://extapps2.oge.gov/201/Presiden.nsf/PAS+Index/";
const OGE_FILE = /^[\w.,()%+\- ]+\.pdf$/i;
const SENATE = "https://efdsearch.senate.gov/search/view/";

export function encodeFiling(url, { annual = false } = {}) {
  const u = String(url || "").trim().replace(/^http:/, "https:");
  let m = u.match(/^https:\/\/disclosures-clerk\.house\.gov\/public_disc\/(ptr|financial)-pdfs\/(\d{4}\/\d+)\.pdf$/i);
  if (m) return (m[1].toLowerCase() === "ptr" ? "" : "f") + m[2];
  m = u.match(/^https:\/\/efdsearch\.senate\.gov\/search\/view\/(ptr|paper)\/([0-9a-f-]{36})\/?$/i);
  if (m) return (m[1].toLowerCase() === "ptr" ? "s" : "p") + m[2].toLowerCase();
  m = u.match(/^https:\/\/extapps2\.oge\.gov\/201\/Presiden\.nsf\/PAS(?:\+|%20)Index\/([0-9A-F]{32})\/(?:\$|%24)FILE\/([^/]+)$/i);
  if (m) return OGE_FILE.test(m[2]) ? `${annual ? "a" : "o"}${m[1].toUpperCase()}/${m[2].replace(/ /g, "%20")}` : "";
  return /^https:\/\/([a-z0-9-]+\.)*(house|senate)\.gov\/[^\s"'<>]*$/i.test(u) ? u : "";
}

export function filingUrl(code) {
  if (!code) return "";
  if (code.startsWith("https://")) return encodeFiling(code) ? code : "";
  if (/^\d{4}\/\d+$/.test(code)) return `${HOUSE}ptr-pdfs/${code}.pdf`;
  if (/^f\d{4}\/\d+$/.test(code)) return `${HOUSE}financial-pdfs/${code.slice(1)}.pdf`;
  if (/^[sp][0-9a-f-]{36}$/.test(code)) return `${SENATE}${code[0] === "s" ? "ptr" : "paper"}/${code.slice(1)}/`;
  const oge = code.match(/^[oa]([0-9A-F]{32})\/([^/]+)$/);
  if (oge && OGE_FILE.test(oge[2])) return `${OGE}${oge[1]}/$FILE/${oge[2]}`;
  return "";
}

/** Executive annual reports list a whole year's trades, including kinds that never needed a prompt report. */
export const isAnnual = (code) => code[0] === "a";
