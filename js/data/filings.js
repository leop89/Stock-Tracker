// Links to official filings, stored as short codes to keep the data files small:
//   "2026/20038026"  House PTR PDF       "f2026/…"  House annual-report PDF
//   "s<uuid>" / "p<uuid>"  Senate electronic / scanned-paper filing
//   "https://…"  anything else on house.gov or senate.gov
// Everything else is dropped, so the site can only ever link to a government page.
const HOUSE = "https://disclosures-clerk.house.gov/public_disc/";
const SENATE = "https://efdsearch.senate.gov/search/view/";

export function encodeFiling(url) {
  const u = String(url || "").trim().replace(/^http:/, "https:");
  let m = u.match(/^https:\/\/disclosures-clerk\.house\.gov\/public_disc\/(ptr|financial)-pdfs\/(\d{4}\/\d+)\.pdf$/i);
  if (m) return (m[1].toLowerCase() === "ptr" ? "" : "f") + m[2];
  m = u.match(/^https:\/\/efdsearch\.senate\.gov\/search\/view\/(ptr|paper)\/([0-9a-f-]{36})\/?$/i);
  if (m) return (m[1].toLowerCase() === "ptr" ? "s" : "p") + m[2].toLowerCase();
  return /^https:\/\/([a-z0-9-]+\.)*(house|senate)\.gov\/[^\s"'<>]*$/i.test(u) ? u : "";
}

export function filingUrl(code) {
  if (!code) return "";
  if (code.startsWith("https://")) return encodeFiling(code) ? code : "";
  if (/^\d{4}\/\d+$/.test(code)) return `${HOUSE}ptr-pdfs/${code}.pdf`;
  if (/^f\d{4}\/\d+$/.test(code)) return `${HOUSE}financial-pdfs/${code.slice(1)}.pdf`;
  if (/^[sp][0-9a-f-]{36}$/.test(code)) return `${SENATE}${code[0] === "s" ? "ptr" : "paper"}/${code.slice(1)}/`;
  return "";
}
