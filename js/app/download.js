// CSV exports and copying links.
import { sortRows } from "../core/analytics.js";
import { compareTable, mapTable, tradesTable } from "../core/exports.js";
import { holdingsTable } from "../core/holdings.js";
import { filingUrl } from "../data/filings.js";
import { DAY_MS, msToISO } from "../lib/format.js";
import { toast } from "../ui/overlays.js";
import { copyView, filtered, perfFor, selectLatest, selectLeaderboard, selectLocal, selectMap, selectOverview, selectPair, tradeList } from "./selectors.js";
import { data, store } from "./state.js";
import { syncURL } from "./url.js";

export function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCSV(filename, header, rows) {
  const esc = (v) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = `'${s}`; // spreadsheets run cells that start like formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  download(filename, csv, "text/csv;charset=utf-8");
}

const dayISO = (n) => msToISO(n * DAY_MS);

const saveTable = ({ name, header, rows }) => downloadCSV(name, header, rows);

export function exportView() {
  const s = store.get();
  if (s.tab === "local") {
    if (s.localStatus !== "ready") return;
    saveTable(holdingsTable(selectLocal(s).sorted, data.local.names));
    toast("CSV downloaded", "download");
    return;
  }
  if (s.tab === "desk") {
    downloadCSV(`desk-market-${s.desk.market}.csv`, ["Tries so far", "Rule", "Ideas searched", "Score", "Luck alone", "Confidence", "Sealed years", "Verdict"],
      s.desk.record.map((r) => [r.tries, r.name, r.searched, r.score.toFixed(3), r.bar.toFixed(3), r.confidence.toFixed(4), r.sealed?.toFixed(3) ?? "", r.passed ? "Paper trade" : "Reject"]));
    toast("CSV downloaded", "download");
    return;
  }
  if (s.loading) return;
  const { rows } = filtered();
  if (s.tab === "performance") {
    downloadCSV("congress-performance.csv", ["Rank", "Member", "Party", "Chamber", "Priced buys", "Stocks", "Median return", "Median S&P", "Median excess", "Beat rate"],
      sortRows(selectLeaderboard(rows, s.priceStatus).rows, s.lbSort).map((r) => [r.rank, r.member, r.party, r.chamber, r.n, r.stocks, r.ret.toFixed(4), r.bench.toFixed(4), r.excess.toFixed(4), r.beatRate.toFixed(3)]));
  } else if (s.tab === "whatif") {
    const v = copyView(s, rows);
    if (v.status !== "ready") return;
    if (v.who) downloadCSV("congress-copied-trades.csv", ["Member", "Ticker", "Asset", "Trade date", "Disclosed", "You buy", "You sell", "Stock return", "S&P return", `$${v.stake} became`, "Official filing"],
      v.picks.map((l) => [l.row.member, l.row.ticker, l.row.company, l.row.date, l.row.filed, dayISO(l.day), l.open ? "" : dayISO(l.end), l.ret.toFixed(4), l.bench.toFixed(4), (v.stake * (1 + l.ret)).toFixed(2), filingUrl(l.row.filing)]));
    else downloadCSV("congress-who-to-copy.csv", ["Rank", "Member", "Party", "Chamber", "Trades", "Stocks", "Your return", "S&P return", "Difference", "Best stock", "Difference without it"],
      v.ranked.map((r) => [r.rank, r.member, r.party, r.chamber, r.n, r.stocks, r.ret.toFixed(4), r.bench.toFixed(4), r.excess.toFixed(4), r.best, r.without.toFixed(4)]));
  } else if (s.tab === "trades") {
    saveTable(tradesTable(tradeList(s, rows), perfFor));
  } else if (s.tab === "latest") { // the filings shown so far
    saveTable(tradesTable(selectLatest(rows).slice(0, s.latest.shown).flatMap((g) => g.rows), perfFor, "congress-latest.csv"));
  } else if (s.tab === "explore") {
    saveTable(mapTable(selectMap(rows, s.mapMetric)));
  } else if (s.tab === "compare") {
    const { a, b, cmp } = selectPair(s, rows);
    if (!cmp) { toast("Pick two people to compare first", "alert"); return; }
    saveTable(compareTable(a, b, cmp));
  } else {
    downloadCSV("congress-top-tickers.csv", ["Rank", "Ticker", "Asset", "Members", "Buys", "Sells", "Buy volume", "Sell volume", "Net flow", "Last trade"],
      sortRows(selectOverview(rows).top, s.topSort).map((t) => [t.rank, t.ticker, t.company, t.memberCount, t.buys, t.sells, t.buyVol, t.sellVol, t.net, t.last]));
  }
  toast("CSV downloaded", "download");
}

export async function copyLink() {
  syncURL(store.get());
  try { await navigator.clipboard.writeText(location.href); toast("Link copied"); }
  catch { window.prompt("Copy this link:", location.href); }
}
