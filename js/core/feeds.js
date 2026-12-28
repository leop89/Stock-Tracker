// Disclosures (trades grouped by filing) and the Atom feeds built from them. Pure:
// the Latest tab and the daily job share this, so feed links always match real files.
import { fmtDate, fmtMoney, plural, sideLabel, addDays } from "../lib/format.js";
import { filingUrl } from "../data/filings.js";
import { normName } from "../data/roster.js";

/** Tickers get a feed if anyone disclosed a trade in them within this many days. */
const TICKER_FEED_DAYS = 730;
const ENTRY_TRADES = 12;

/** The day a trade became visible here: its filing date, or when we first saw it if later. */
const visibleOn = (t) => (t.added && t.added.slice(0, 10) > t.filed ? t.added.slice(0, 10) : t.filed);

/** Group trades into disclosures, newest first. */
export function groupDisclosures(rows, limit = Infinity) {
  const map = new Map();
  for (const t of rows) {
    if (!t.filed) continue;
    const key = `${t.member}|${t.filed}|${t.filing}`;
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, member: t.member, party: t.party, chamber: t.chamber, filed: t.filed, filing: t.filing, on: "", added: "", rows: [], buys: 0, sells: 0, volume: 0, late: 0, overlap: 0 }));
    g.rows.push(t);
    g.volume += t.amount;
    if (t.side === 1) g.buys++; else if (t.side === -1) g.sells++;
    if (t.late) g.late++;
    if (t.overlap?.length) g.overlap++;
    if (t.added > g.added) g.added = t.added;
    const on = visibleOn(t);
    if (on > g.on) g.on = on;
  }
  const list = [...map.values()].sort((a, b) => (a.on !== b.on ? (a.on < b.on ? 1 : -1) : a.added !== b.added ? (a.added < b.added ? 1 : -1) : b.volume - a.volume)).slice(0, limit);
  for (const g of list) g.rows.sort((a, b) => b.amount - a.amount || (a.ticker < b.ticker ? -1 : 1));
  return list;
}

/* ---------- Feed addresses ---------- */
export const memberSlug = (name) => normName(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const memberFeed = (name) => `feeds/member/${memberSlug(name)}.xml`;
// Windows can't hold a file called CON.xml or PRN.xml, so a PC couldn't download the project with one in it.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;
export const tickerFeed = (ticker) => `feeds/ticker/${ticker.replace(/[^A-Z0-9.-]/gi, "").replace(WINDOWS_RESERVED, "$1-stock")}.xml`;
export const ALL_FEED = "feeds/all.xml";

export function feedTickers(rows) {
  let newest = "";
  for (const t of rows) if (t.filed > newest) newest = t.filed;
  const from = newest ? addDays(newest, -TICKER_FEED_DAYS) : "";
  const out = new Set();
  for (const t of rows) if (t.filed >= from) out.add(t.ticker);
  return out;
}

/* ---------- Atom ---------- */
const xml = (s) => String(s ?? "").replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const optionWord = (t) => `${/^(Call|Put)/.test(t.option) ? `${t.option.split(" ")[0].toLowerCase()} ` : ""}options`;

export function disclosureTitle(g) {
  if (g.rows.length === 1) {
    const [t] = g.rows;
    const verb = { 1: "bought", "-1": "sold" }[t.side] ?? "traded";
    return `${g.member} ${verb} ${t.ticker}${t.option ? ` ${optionWord(t)}` : ""} (about ${fmtMoney(t.amount)})`;
  }
  return `${g.member} disclosed ${plural(g.rows.length, "trade")}: ${plural(g.buys, "buy")}, ${plural(g.sells, "sell")}`;
}

/**
 * Nothing here depends on the current time, so a feed file only changes when there is
 * something new in it (feed readers and the git history both rely on that).
 */
export function atomFeed({ title, path, site, groups }) {
  const stamp = (g) => g.added || `${g.filed}T12:00:00.000Z`;
  const entries = groups.map((g) => {
    const lines = g.rows.slice(0, ENTRY_TRADES).map((t) => `<li>${xml(sideLabel(t.type))} <b>${xml(t.ticker)}</b> ${xml(t.company)}${t.option ? ` (${xml(t.option)})` : ""}: about ${fmtMoney(t.amount)}, traded ${fmtDate(t.date)}${t.late ? ` (disclosed late, after ${t.delayDays} days)` : ""}</li>`);
    if (g.rows.length > ENTRY_TRADES) lines.push(`<li>and ${g.rows.length - ENTRY_TRADES} more</li>`);
    const official = filingUrl(g.filing);
    const page = `${site}#tab=latest&member=${encodeURIComponent(g.member)}`;
    const body = `<p>Disclosed ${fmtDate(g.filed)}.${official ? ` <a href="${xml(official)}">Official filing</a>.` : ""}</p><ul>${lines.join("")}</ul>`;
    return `<entry><id>${xml(`${site}${path}#${memberSlug(g.member)}-${g.filed}-${g.filing || "unlinked"}`)}</id><title>${xml(disclosureTitle(g))}</title><updated>${stamp(g)}</updated><link href="${xml(page)}"/><content type="html">${xml(body)}</content></entry>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><id>${xml(site + path)}</id><title>${xml(title)}</title><updated>${groups.length ? groups.map(stamp).reduce((a, b) => (b > a ? b : a)) : "2012-01-01T00:00:00Z"}</updated><author><name>Congressional Stock Tracker</name></author><link rel="self" href="${xml(site + path)}"/><link href="${xml(site)}"/>
${entries.join("\n")}
</feed>
`;
}

/** Every feed file as Map(path → xml). */
export function buildFeeds(rows, site) {
  const out = new Map([[ALL_FEED, atomFeed({ title: "New stock trades by politicians", path: ALL_FEED, site, groups: groupDisclosures(rows, 50) })]]);
  const members = new Map(), tickers = new Map();
  const wanted = feedTickers(rows);
  const push = (map, k, t) => { if (!map.has(k)) map.set(k, []); map.get(k).push(t); };
  for (const t of rows) { push(members, t.member, t); if (wanted.has(t.ticker)) push(tickers, t.ticker, t); }
  for (const [name, list] of members) { const path = memberFeed(name); out.set(path, atomFeed({ title: `${name}: stock trades`, path, site, groups: groupDisclosures(list, 20) })); }
  for (const [t, list] of tickers) { const path = tickerFeed(t); out.set(path, atomFeed({ title: `${t}: disclosed trades`, path, site, groups: groupDisclosures(list, 20) })); }
  return out;
}

/** Subscription list a feed reader can import in one go. */
export function opml(feeds) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<opml version="2.0"><head><title>Congressional Stock Tracker watchlist</title></head><body>${feeds.map((f) => `<outline type="rss" text="${xml(f.title)}" xmlUrl="${xml(f.url)}"/>`).join("")}</body></opml>\n`;
}
