import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { html, raw, escapeHTML } from "../js/lib/html.js";
import { toISODate, parseAmount, fmtMoney, fmtPct, daysBetween, isBuy, isSell } from "../js/lib/format.js";
import { makeTrade, normalizeCapitolTrades, cleanName } from "../js/data/normalize.js";
import { createRosterIndex, compactRoster } from "../js/data/roster.js";
import { tradeAreas } from "../js/data/areas.js";
import { getDemoTrades, getDemoRoster } from "../js/data/demo.js";
import { parseYahooChart } from "../js/data/prices.js";
import {
  enrich, summarize, topTickers, monthly, byParty, closeOnOrAfter,
  tradePerformance, buildLeaderboard, sortRows, latestDate
} from "../js/core/analytics.js";
import { applyFilters, resolveRange, encodeState, decodeState, DEFAULT_FILTERS, activeFilterCount } from "../js/core/filters.js";
import { sanFranciscoPeople, stockMatcher, washingtonPeople } from "../scripts/holdings.mjs";
import { holdingsTable, mostHeld, preparePeople, selectPeople, sortPeople } from "../js/core/holdings.js";

describe("html templating", () => {
  test("escapes interpolations by default", () => {
    const evil = `<img src=x onerror="alert(1)">`;
    assert.equal(String(html`<td>${evil}</td>`), "<td>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</td>");
  });
  test("trusts nested templates and raw(), joins arrays, drops null/false", () => {
    const items = ["a", "<b>"].map((x) => html`<li>${x}</li>`);
    assert.equal(String(html`<ul>${items}${null}${false}${raw("<hr>")}</ul>`), "<ul><li>a</li><li>&lt;b&gt;</li><hr></ul>");
  });
  test("escapeHTML handles quotes for attributes", () => {
    assert.equal(escapeHTML(`"x' y`), "&quot;x&#39; y");
  });
});

describe("format", () => {
  test("toISODate accepts several formats", () => {
    assert.equal(toISODate("2024-03-05"), "2024-03-05");
    assert.equal(toISODate("2024-03-05T22:10:00Z"), "2024-03-05");
    assert.equal(toISODate("3/5/2024"), "2024-03-05");
    assert.equal(toISODate("not a date"), "");
    assert.equal(toISODate(""), "");
  });
  test("parseAmount takes range midpoints", () => {
    assert.equal(parseAmount("$1,001 - $15,000"), 8000.5);
    assert.equal(parseAmount("$50,000"), 50000);
    assert.equal(parseAmount(""), 0);
    assert.equal(parseAmount(1234), 1234);
  });
  test("money and percent formatting", () => {
    assert.equal(fmtMoney(3_000_000), "$3.0M");
    assert.equal(fmtMoney(8000.5), "$8K");
    assert.equal(fmtMoney(0), "$0");
    assert.equal(fmtPct(0.123), "+12.3%");
    assert.equal(fmtPct(-0.05), "−5.0%");
    assert.equal(fmtPct(NaN), "—");
  });
  test("buy/sell detection", () => {
    assert.ok(isBuy("purchase")); assert.ok(isSell("sale (partial)")); assert.ok(!isBuy("exchange"));
  });
  test("daysBetween", () => { assert.equal(daysBetween("2024-01-01", "2024-02-15"), 45); });
});

describe("normalize", () => {
  test("makeTrade computes the filing delay and rejects nonsense", () => {
    const t = makeTrade({ date: "2024-01-01", filed: "01/20/2024", member: "Hon. Jane Doe", chamber: "House", ticker: "aapl", type: "Purchase", amount: 100 });
    assert.equal(t.delayDays, 19);
    assert.equal(t.member, "Jane Doe");
    assert.equal(t.ticker, "AAPL");
    assert.equal(t.type, "purchase");
    assert.equal(makeTrade({ date: "2024-02-01", filed: "2024-01-01" }).delayDays, null);
  });
  test("Capitol Trades rows map party, chamber and ticker exchange suffix", () => {
    const [t] = normalizeCapitolTrades([{
      txDate: "2025-01-02", filingDate: "2025-01-30", reportingGap: 28, txType: "buy", value: 32500,
      politician: { firstName: "Pat", lastName: "Lee", party: "democrat", chamber: "senate" },
      asset: { assetTicker: "NVDA:US" }, issuer: { issuerName: "NVIDIA", sector: "information-technology" }
    }]);
    assert.deepEqual([t.partyDirect, t.chamber, t.ticker, t.delayDays, t.amount], ["D", "Senate", "NVDA", 28, 32500]);
  });
  test("share-class tickers use dots", () => { assert.equal(makeTrade({ ticker: "BRK/B:US" }).ticker, "BRK.B"); assert.equal(makeTrade({ ticker: "N/A" }).ticker, "--"); });
  test("cleanName strips honorifics", () => { assert.equal(cleanName("Hon. Dr. Mark Green"), "Mark Green"); });
});

describe("roster matching", () => {
  const roster = compactRoster(
    [
      { id: { bioguide: "M1" }, name: { first: "Rich", last: "McCormick", official_full: "Richard McCormick" }, terms: [{ type: "rep", party: "Republican", state: "GA" }] },
      { id: { bioguide: "M2" }, name: { first: "Dave", last: "McCormick", official_full: "David McCormick" }, terms: [{ type: "sen", party: "Republican", state: "PA" }] },
      { id: { bioguide: "W1" }, name: { first: "Debbie", last: "Wasserman Schultz" }, terms: [{ type: "rep", party: "Democrat", state: "FL" }] },
      { id: { bioguide: "T1" }, name: { first: "Tommy", last: "Tuberville" }, terms: [{ type: "sen", party: "Republican", state: "AL" }] },
      { id: { bioguide: "K1" }, name: { first: "Mark", last: "Kelly" }, terms: [{ type: "sen", party: "Democrat", state: "AZ" }] },
      { id: { bioguide: "K2" }, name: { first: "Mike", last: "Kelly" }, terms: [{ type: "rep", party: "Republican", state: "PA" }] },
      { id: { bioguide: "K3" }, name: { first: "Robin", last: "Kelly" }, terms: [{ type: "rep", party: "Democrat", state: "IL" }] }
    ],
    [{ thomas_id: "SSAS", name: "Senate Committee on Armed Services" }],
    { SSAS: [{ bioguide: "T1" }], SSAS01: [{ bioguide: "M2" }] }
  );
  const idx = createRosterIndex(roster);

  test("uses chamber to separate namesakes", () => {
    assert.equal(idx.find("Dave McCormick", "Senate").b, "M2");
    assert.equal(idx.find("Richard McCormick", "House").b, "M1");
  });
  test("multi-word surnames and middle initials", () => {
    assert.equal(idx.find("Hon. Debbie Wasserman Schultz", "House").b, "W1");
    assert.equal(idx.find("Thomas H Tuberville", "Senate").b, "T1"); // unique in chamber despite Thomas≠Tommy
  });
  test("first name breaks ties within a chamber; ambiguity returns null", () => {
    assert.equal(idx.find("Mike Kelly", "House").b, "K2");
    assert.equal(idx.find("Kelly", "House"), null);
  });
  test("committees skip subcommittees and shorten names", () => {
    assert.deepEqual(idx.committees(idx.find("Tommy Tuberville", "Senate")).map((c) => c.name), ["Senate Armed Services"]);
    assert.deepEqual(idx.committees(idx.find("Dave McCormick", "Senate")), []);
  });
});

describe("analytics", () => {
  const rows = enrich(getDemoTrades(Date.parse("2026-12-01T00:00:00Z")), { index: createRosterIndex(getDemoRoster()) });
  const anchor = latestDate(rows);

  test("demo data is deterministic and anchored", () => {
    const again = getDemoTrades(Date.parse("2026-12-01T00:00:00Z"));
    assert.deepEqual(again.slice(0, 5), rows.slice(0, 5).map(({ id, party, late, overlap, z, areas, state, committees, ...t }) => t));
    assert.ok(anchor <= "2026-12-01" && anchor >= "2026-11-01");
  });
  test("enrich flags late filings, party and committee overlap", () => {
    assert.ok(rows.every((r) => ["D", "R", "I"].includes(r.party)));
    assert.ok(rows.some((r) => r.late) && rows.every((r) => r.late === (r.delayDays > 45)));
    const holt = rows.find((r) => r.member === "Avery Holt" && r.ticker === "LMT");
    assert.ok(holt.overlap.some((o) => o.name === "Senate Armed Services"));
  });
  test("z-score is on log size: bigger trades score higher", () => {
    const small = rows.find((r) => r.amount < 10_000);
    const big = rows.find((r) => r.amount > 1_000_000);
    assert.ok(big.z > 2 && small.z < 0);
  });
  test("summarize counts add up", () => {
    const s = summarize(rows);
    assert.equal(s.count, rows.length);
    assert.ok(s.buys + s.sells <= s.count);
    assert.equal(s.late, rows.filter((r) => r.late).length);
    const d = rows.map((r) => r.delayDays).sort((a, b) => a - b);
    assert.equal(s.medianDelay, d[d.length >> 1]);
  });
  test("topTickers is sorted by volume and ranked", () => {
    const top = topTickers(rows, 10);
    assert.equal(top.length, 10);
    for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].volume >= top[i].volume);
    assert.equal(top[0].rank, 1);
  });
  test("monthly buckets cover the window and sum to in-window volume", () => {
    const m = monthly(rows, anchor, 12);
    assert.equal(m.length, 12);
    assert.equal(m[11].ym, anchor.slice(0, 7));
    const inWindow = rows.filter((r) => r.date.slice(0, 7) >= m[0].ym && isBuy(r.type)).reduce((s, r) => s + r.amount, 0);
    assert.ok(Math.abs(m.reduce((s, x) => s + x.buy, 0) - inWindow) < 1e-6);
  });
  test("byParty", () => assert.ok(byParty(rows).length >= 2));
  test("sortRows puts nulls last in both directions", () => {
    const data = [{ v: 2 }, { v: null }, { v: 5 }];
    assert.deepEqual(sortRows(data, { key: "v", dir: 1 }).map((r) => r.v), [2, 5, null]);
    assert.deepEqual(sortRows(data, { key: "v", dir: -1 }).map((r) => r.v), [5, 2, null]);
  });
});

describe("performance", () => {
  const day = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
  const hist = { t: [day("2024-01-02"), day("2024-01-03"), day("2024-06-03")], c: [100, 102, 150] };
  const bench = { t: hist.t, c: [400, 404, 440] };

  test("closeOnOrAfter picks the next session and rejects gaps", () => {
    assert.equal(closeOnOrAfter(hist, "2024-01-01"), 100); // holiday → next session
    assert.equal(closeOnOrAfter(hist, "2024-01-03"), 102);
    assert.equal(closeOnOrAfter(hist, "2023-11-01"), null); // series starts > 10 days later
    assert.equal(closeOnOrAfter(hist, "2024-07-01"), null);
  });
  test("tradePerformance: buys vs sells edge", () => {
    const buy = tradePerformance({ date: "2024-01-02", side: 1 }, hist, bench);
    assert.ok(Math.abs(buy.ret - 0.5) < 1e-9 && Math.abs(buy.bench - 0.1) < 1e-9 && Math.abs(buy.edge - 0.4) < 1e-9);
    const sell = tradePerformance({ date: "2024-01-02", side: -1 }, hist, bench);
    assert.ok(Math.abs(sell.edge + 0.4) < 1e-9);
  });
  test("leaderboard ranks by the typical buy, so one huge winner can't carry it", () => {
    const e = (member, edges) => edges.map((edge) => ({ row: { member, party: "D", chamber: "House" }, perf: { ret: 0.1 + edge, bench: 0.1, edge } }));
    const lb = buildLeaderboard([...e("Steady", [0.1, 0.2, -0.1]), ...e("Lucky", [180, -0.2, -0.3]), ...e("Few", [0.5])], 3, 1);
    assert.equal(buildLeaderboard(e("One stock", [1, 1, 1]), 3, 2).length, 0);
    assert.deepEqual(lb.map((r) => [r.member, r.rank]), [["Steady", 1], ["Lucky", 2]]);
    assert.ok(Math.abs(lb[0].beatRate - 2 / 3) < 1e-9);
  });
  test("corrupt quotes are ignored, not turned into million-percent returns", () => {
    const bad = { t: hist.t, c: [6e-7, 6e-7, 21] };
    assert.equal(tradePerformance({ date: "2024-01-02", side: 1 }, bad, bench), null);
  });
  test("parseYahooChart prefers adjusted closes and skips nulls", () => {
    const parsed = parseYahooChart({ chart: { result: [{ timestamp: [86400, 172800, 259200], indicators: { quote: [{ close: [1, 2, 3] }], adjclose: [{ adjclose: [0.9, null, 2.9] }] } }] } });
    assert.deepEqual(parsed.t, [1, 3]);
    assert.deepEqual(parsed.c, [0.9, 2.9]);
  });
});

describe("filters + URL state", () => {
  const rows = enrich(getDemoTrades(Date.parse("2026-12-01T00:00:00Z")), { index: createRosterIndex(getDemoRoster()) });
  const anchor = latestDate(rows);

  test("ranges are anchored to the latest filing", () => {
    const { from, to } = resolveRange({ ...DEFAULT_FILTERS, range: "30d" }, "2024-03-31");
    assert.deepEqual([from, to], ["2024-03-02", "2024-03-31"]);
    assert.deepEqual(resolveRange({ ...DEFAULT_FILTERS, range: "ytd" }, "2024-03-31"), { from: "2024-01-01", to: "2024-03-31" });
  });
  test("applyFilters combines conditions", () => {
    const f = { ...DEFAULT_FILTERS, chamber: "senate", late: true };
    const { rows: out, counts } = applyFilters(rows, f, { anchor });
    assert.equal(counts.late, out.length);
    assert.equal(counts.overlap, applyFilters(rows, { ...f, late: false, overlap: true }, { anchor }).rows.length);
    assert.ok(out.length > 0 && out.every((r) => r.chamber === "Senate" && r.late));
    assert.equal(applyFilters(rows, { ...DEFAULT_FILTERS, ticker: "LMT" }, { anchor }).rows.every((r) => r.ticker === "LMT"), true);
    const wl = applyFilters(rows, { ...DEFAULT_FILTERS, watch: true }, { anchor, watchlist: new Set(["AAPL"]) }).rows;
    assert.ok(wl.every((r) => r.ticker === "AAPL"));
  });
  test("state round-trips through the URL hash", () => {
    const state = {
      tab: "trades", member: "Avery Holt", stock: "",
      filters: { ...DEFAULT_FILTERS, q: "lmt", chamber: "senate", range: "custom", from: "2025-01-01", to: "2025-06-30", late: true },
      trades: { side: "buy", outliers: true, page: 3 },
      whatif: { who: "Avery Holt", stake: 100, exit: true },
      compare: { a: "Avery Holt", b: "Jo Lin" },
      local: { place: "SF", level: "city", held: "AAPL", find: "fire chief" },
      desk: {}
    };
    const decoded = decodeState(encodeState(state));
    assert.deepEqual(decoded, state);
    assert.equal(encodeState({ tab: "overview", member: "", filters: DEFAULT_FILTERS, trades: { side: "all", outliers: false, page: 1 } }), "");
  });
  test("decodeState rejects junk and upgrades v1 links", () => {
    const d = decodeState("#tab=<script>&chamber=moon&from=2024-01-01&type=sell&ticker=<x>");
    assert.equal(d.tab, "overview");
    assert.equal(d.filters.chamber, "all");
    assert.equal(d.filters.range, "custom");
    assert.equal(d.trades.side, "sell");
    assert.equal(d.filters.ticker, "X");
  });
  test("activeFilterCount ignores defaults", () => {
    assert.equal(activeFilterCount(DEFAULT_FILTERS), 0);
    assert.equal(activeFilterCount({ ...DEFAULT_FILTERS, late: true, range: "90d" }), 2);
  });
});

describe("areas", () => {
  test("ticker map, sector fallback, keyword fallback", () => {
    assert.ok(tradeAreas({ ticker: "LMT", company: "" }).includes("defense"));
    assert.deepEqual(tradeAreas({ ticker: "ZZZZ", sector: "health-care", company: "" }), ["health"]);
    assert.deepEqual(tradeAreas({ ticker: "ZZZZ", company: "Acme Therapeutics Inc" }), ["health"]);
  });
});

import { packTrades, unpackTrades, normalizeOfficial, mergeAmendments, fullerOf, dropRefiled } from "../js/data/archive.js";
import { thinHistory } from "../js/data/prices.js";

describe("archive", () => {
  const raw = (docId, over = {}) => ({ docId, chamber: "house", member: { name: "Hon. Jane Doe", party: "Democrat" }, filedAt: "2024-02-01", transactedAt: "2024-01-10", ticker: "GOOGL", assetDescription: "Alphabet Inc. - Class A Common Stock (GOOGL) [ST] F\0\0 S: New", side: "buy", amountRange: { min: 1001, max: 15000 }, ...over });
  test("official rows normalize, and pack/unpack round-trips", () => {
    const t = normalizeOfficial(raw("1"));
    assert.deepEqual([t.member, t.company, t.partyDirect, t.delayDays], ["Jane Doe", "Alphabet Inc.", "D", 22]);
    assert.deepEqual(unpackTrades(JSON.parse(JSON.stringify(packTrades([t])))), [{ ...t, amount: Math.round(t.amount) }]);
  });
  test("amendments correct the amount but keep the original filing date; repeats inside one filing survive", () => {
    const typo = raw("1", { amountRange: { min: 25000001, max: 50000000 } });
    const [t, ...rest] = mergeAmendments([raw("2", { filedAt: "2025-05-01", amountRange: { min: 15001, max: 50000 } }), typo]);
    assert.deepEqual([t.amountRange.min, t.filedAt, rest.length], [15001, "2024-02-01", 0]);
    assert.equal(mergeAmendments([raw("1"), raw("1"), raw("2")]).length, 2);
  });
  test("each member-month comes from the fuller source; refiled trades collapse", () => {
    const t = (member, filed, ticker = "AAPL") => makeTrade({ member, filed, date: "2024-01-05", ticker, type: "buy", amount: 8000, chamber: "House" });
    const key = (x) => x.member;
    const out = fullerOf([t("A", "2024-02-01"), t("A", "2024-02-02", "MSFT"), t("B", "2024-02-01")], [t("A", "2024-02-01"), t("B", "2024-02-01"), t("B", "2024-02-01", "MSFT"), t("C", "2024-03-01")], key);
    assert.deepEqual(["A", "B", "C"].map((m) => out.filter((x) => x.member === m).length), [2, 2, 1]);
    const once = dropRefiled([t("A", "2024-02-01"), t("A", "2024-05-01")], key);
    assert.deepEqual(once.map((x) => [x.filed, x.delayDays]), [["2024-02-01", 27]]);
  });
  test("renamed tickers merge", () => { assert.equal(normalizeOfficial(raw("1", { ticker: "FB" })).ticker, "META"); });
});

describe("assets", () => {
  test("options are told apart from shares", () => {
    const id = (t, c, o) => { const a = identifyAsset(t, c, o); return [a.ticker, a.company, a.option]; };
    assert.deepEqual(id("MSFT US 01.17.25 C165", "Microsoft Corp"), ["MSFT", "Microsoft Corp", "Call $165 expires Jan 17, 2025"]);
    assert.deepEqual(id("SPY160219P00180000", "SPY Feb 2016 put 180.000")[2], "Put $180 expires Feb 19, 2016");
    assert.deepEqual(id("ARKK", "Ark Innovation ETF Option Type: Put Strike price: $45.00 Expires: 09/20/2024"), ["ARKK", "Ark Innovation ETF", "Put $45 expires Sep 20, 2024"]);
    assert.deepEqual(id("MSFT", "Microsoft Corporation - Call Options $145 strike Expire 09/16/2022"), ["MSFT", "Microsoft Corporation", "Call $145 expires Sep 16, 2022"]);
    assert.equal(id("INTC", "Intel Corporation", true)[2], "Option");
    for (const c of ["OPTION CARE HEALTH INC", "Global X NASDAQ-100 Covered Call ETF", "YIELDMAX SMCI OPTION INCOME STRATEGY ETF"]) assert.equal(id("X", c)[2], "", c);
  });
  test("tickers and names are tidied; things that aren't stocks are dropped", () => {
    assert.deepEqual(["BRK/B", "BRK-B", "FB", "-- RTX", "JNJ KVUE", "BTC-USD", "RILA", "8376923Z", "--"].map((t) => identifyAsset(t, "").ticker), ["BRK.B", "BRK.B", "META", "RTX", "JNJ", "$BTC", "--", "--", "--"]);
    assert.deepEqual(["GE VERNOVA INC", "CORE & MAIN INC", "MPLX LP", "iShares Trust", "Exxon Mobil Corporation Common Stock"].map(tidyCompany), ["GE Vernova Inc", "Core & Main Inc", "MPLX LP", "iShares Trust", "Exxon Mobil Corporation"]);
  });
  test("Capitol Trades: options keep their terms, bonds aren't stock", () => {
    const row = (asset, comment) => ({ txDate: "2026-12-01", filingDate: "2026-12-10", txType: "buy", value: 8000, asset, comment, issuer: { issuerName: "Microsoft Corp", issuerTicker: "MSFT:US" }, politician: { firstName: "Jane", lastName: "Doe", chamber: "house" } });
    const [o, s, ...rest] = normalizeCapitolTrades([row({ assetType: "stock-options", assetTicker: "MSFT:US", instrument: "CALL" }, "Managed account. Call options; Strike price $340; Expires 2/19/2027"), row({ assetType: "stock" }), row({ assetType: "corporate-bond" }), row({ assetType: "preferred-shares" })]);
    assert.deepEqual([o.ticker, o.option, s.ticker, s.option, rest.length], ["MSFT", "Call $340 expires Feb 19, 2027", "MSFT", "", 0]);
  });
  test("an option is never scored as if it were the stock", () => {
    const h = { t: [19724, 19800], c: [100, 200] };
    const t = { date: "2024-01-02", side: 1 };
    assert.ok(tradePerformance(t, h, h));
    assert.equal(tradePerformance({ ...t, option: "Put $45" }, h, h), null);
  });
});

describe("price bundle", () => {
  const h = { t: Array.from({ length: 100 }, (_, i) => 19000 + i), c: Array.from({ length: 100 }, (_, i) => 100 + i) };
  test("thinned history gives the same entry and exit prices", () => {
    const iso = new Date(19010 * 86400000).toISOString().slice(0, 10);
    const thin = thinHistory(h, [iso]);
    assert.equal(thin.t.length, 23);
    assert.equal(closeOnOrAfter(thin, iso), closeOnOrAfter(h, iso));
  });
  test("a stock that stopped trading is compared with the benchmark on its last day", () => {
    const dead = { t: h.t.slice(0, 50), c: h.c.slice(0, 50) };
    const iso = new Date(19000 * 86400000).toISOString().slice(0, 10);
    assert.ok(Math.abs(tradePerformance({ date: iso, side: 1 }, dead, h).edge) < 1e-9);
  });
});

describe("former members", () => {
  const leg = (b, first, last, end, type = "rep") => ({ id: { bioguide: b }, name: { first, last }, terms: [{ type, party: "Republican", state: "AL", end }] });
  const idx = createRosterIndex(compactRoster([leg("C1", "Mike", "Rogers", "2027-01-03")], [], {}, [leg("H1", "Mike", "Rogers", "2015-01-03"), leg("H2", "Old", "Timer", "1990-01-03"), leg("H3", "David", "Perdue", "2021-01-03", "sen")]));
  test("matched and flagged, current wins ties, pre-2012 members dropped", () => {
    assert.equal(idx.find("David A Perdue , Jr", "Senate").x, 1);
    assert.equal(idx.find("Mike Rogers", "House").b, "C1");
    assert.equal(idx.find("Old Timer", "House"), null);
  });
});

describe("index.html", () => {
  test("the CSP allows exactly the inline theme script, and every module is preloaded", async () => {
    const { readFile } = await import("node:fs/promises");
    const { createHash } = await import("node:crypto");
    const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => createHash("sha256").update(m[1]).digest("base64"));
    assert.equal(inline.length, 1);
    assert.ok(page.includes(`'sha256-${inline[0]}'`), `update the CSP hash to sha256-${inline[0]}`);
    const seen = new Set();
    const walk = async (url) => {
      if (seen.has(url.href)) return;
      seen.add(url.href);
      for (const m of (await readFile(url, "utf8")).matchAll(/from "(\.[^"]+)"/g)) await walk(new URL(m[1], url));
    };
    const root = new URL("../", import.meta.url);
    await walk(new URL("js/main.js", root));
    for (const href of seen) assert.ok(page.includes(`modulepreload" href="${href.slice(root.href.length)}"`), `preload ${href}`);
  });
});

import { encodeFiling, filingUrl } from "../js/data/filings.js";
import { stampAdded } from "../js/data/archive.js";
import { groupDisclosures, buildFeeds, memberFeed, tickerFeed, feedTickers, opml } from "../js/core/feeds.js";

import { identifyAsset, tidyCompany } from "../js/data/assets.js";

import { copyHistory, copyDate } from "../js/data/prices.js";

import { indexSales, copyLots, copyTotals, copyTimeline, copyRanking } from "../js/core/copycat.js";
import { isImplausible } from "../js/data/prices.js";

import { deflateRawSync } from "node:zlib";
import { unzipEntry, parseHouseIndex } from "../scripts/house-index.mjs";

test("House Clerk index: filing dates are read from the zipped XML", () => {
  const xml = "<FinancialDisclosure><Member><Last>Doe</Last><FilingType>P</FilingType><FilingDate>1/20/2016</FilingDate><DocID>20004503</DocID></Member><Member><FilingDate></FilingDate><DocID>1</DocID></Member></FinancialDisclosure>";
  const entry = (name, text, offset) => {
    const data = deflateRawSync(Buffer.from(text)), n = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    return { local: Buffer.concat([local, n, data]), central: Buffer.concat([central, n]) };
  };
  const a = entry("2016FD.txt", "ignored", 0), b = entry("2016FD.xml", xml, a.local.length);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(2, 10); end.writeUInt32LE(a.local.length + b.local.length, 16);
  const zip = Buffer.concat([a.local, b.local, a.central, b.central, end]);
  assert.deepEqual([...parseHouseIndex(unzipEntry(zip, ".xml").toString())], [["20004503", "2016-01-20"]]);
  assert.equal(unzipEntry(Buffer.from("not a zip, just some text here"), ".xml"), null);
});

import { rankSignals, testSignals, fundTickers, buildSignals } from "../js/core/signals.js";

describe("buy signals", () => {
  const mk = (member, ticker, o = {}) => ({ member, party: "D", chamber: "House", ticker, company: `${ticker} Inc`, side: 1, option: "", date: "2024-02-10", filed: "2024-02-20", amount: 8000, filing: "", late: false, overlap: [], ...o });
  const list = (rows, asOf = "2024-02-29") => rankSignals(rows, asOf, fundTickers(rows)).map((g) => [g.ticker, +g.score.toFixed(3)]);
  test("ranks by votes, where trading more stocks weakens a vote, then by dollars", () => {
    // A trades 4 stocks (½ a vote each), B trades 1, C and D trade 1.
    const rows = [mk("A", "X"), mk("B", "X"), mk("A", "Y"), mk("C", "Y", { amount: 1e6 }), mk("A", "ONE"), mk("A", "ONE"), mk("A", "SOLD"), mk("D", "SOLD", { side: -1 })];
    assert.deepEqual(list(rows), [["Y", 1.5], ["X", 1.5]]); // ONE has one buyer; SOLD sold by a stronger vote
    // Counting heads, BUSY would win: three busy members. Two focused ones outvote them.
    const busy = ["P", "Q", "R"].flatMap((m) => ["BUSY", ...Array.from({ length: 24 }, (_, i) => `${m}${i}`)].map((t) => mk(m, t)));
    assert.deepEqual(list([...busy, mk("S", "FOCUS"), mk("T", "FOCUS")]).map((x) => x[0]), ["FOCUS", "BUSY"]);
  });
  test("ignores options, funds, stale trades and anything not yet public", () => {
    const two = (t, o) => [mk("A", t, o), mk("B", t, o)];
    assert.deepEqual(list([...two("OPT", { option: "Call" }), ...two("SPY", { company: "SPDR S&P 500 ETF Trust" }), ...two("OLD", { filed: "2023-10-01", date: "2023-09-20" }), ...two("LATE", { date: "2022-01-01" }), ...two("NEXT", { filed: "2024-03-01" }), ...two("OK")]), [["OK", 2]]);
  });
  test("the test buys at month end with only what was public, and compares with the S&P", () => {
    const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
    const bench = { t: ["2024-01-31", "2024-02-29", "2024-03-29", "2024-04-30", "2024-05-31", "2024-06-28"].map(D), c: [90, 100, 105, 110, 110, 110] };
    const history = { OK: { t: [D("2024-02-21"), D("2024-06-28")], c: [10, 15], m0: 2024 * 12 + 1, m: [10, 12, 13, 15, 15] } };
    const rows = [mk("A", "OK"), mk("B", "OK")];
    const r = testSignals(rows, { history, bench, funds: new Set(), hold: 3, fromMonth: 2024 * 12 });
    assert.equal(r.months, 1); // January: not public yet
    assert.ok(Math.abs(r.average - (1.5 - 1.1)) < 1e-9);
    assert.equal(r.picksAhead, 1);
    const out = buildSignals(rows, { history, prices: { SPY: bench }, today: "2024-03-05" });
    assert.deepEqual([out.picks[0].ticker, out.picks[0].since, out.picks[0].buyers.length], ["OK", 0.5, 2]);
  });
});

import { firstListed, liveRecord, recordList } from "../js/core/signals.js";
import { stockTimeline, stockMembers } from "../js/core/stock.js";

test("live record: each stock counts once, from the day after it joined the list", () => {
  const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  const lists = [{ date: "2027-01-04", tickers: ["A", "B"] }, { date: "2027-01-05", tickers: ["B", "C"] }];
  assert.deepEqual([...firstListed(lists)], [["A", "2027-01-04"], ["B", "2027-01-04"], ["C", "2027-01-05"]]);
  const bench = { t: ["2027-01-05", "2027-01-06", "2027-02-01"].map(D), c: [100, 100, 110] };
  const history = { A: { t: [D("2027-01-05"), D("2027-02-01")], c: [10, 13] }, B: { t: [D("2027-01-05"), D("2027-02-01")], c: [10, 10] }, C: { t: [D("2027-01-06")], c: [5] } };
  assert.deepEqual(liveRecord(lists, { history, bench }), { since: "2027-01-04", listed: 3, priced: 2, ahead: 1, average: 0.05 }); // +20 and −10 points
  assert.equal(liveRecord([], { history, bench }), null);
});

describe("stock page", () => {
  const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  const mk = (member, date, side, amount = 1000) => ({ member, date, side, amount, option: "" });
  test("joins month ends and daily closes, and marks trades by month", () => {
    const rows = [mk("A", "2024-02-10", 1), mk("B", "2024-02-20", 1), mk("A", "2024-03-05", -1), { ...mk("A", "2024-03-05", 1), option: "Put" }];
    const src = { history: { m0: 2024 * 12, m: [10, 12, 14] }, daily: { t: ["2024-02-12", "2024-03-05", "2024-03-15"].map(D), c: [11, 13, 14] } };
    const { points, months } = stockTimeline(rows, src);
    assert.deepEqual(points.map((p) => p.price), [10, 11, 12, 13, 14]);
    assert.deepEqual(months.map((m) => [m.ym, m.price, m.buys.length, m.sells.length]), [["2024-01", 10, 0, 0], ["2024-02", 12, 2, 0], ["2024-03", 14, 0, 1]]);
    assert.equal(months[2].sellAt.price, 13);
    assert.equal(stockTimeline(rows, src, "2024-03-01").months.length, 1);
    assert.equal(stockTimeline(rows, { history: undefined, daily: undefined }), null);
    assert.deepEqual(stockMembers(rows).map((m) => [m.member, m.buys, m.sells]), [["A", 2, 1], ["B", 1, 0]]);
  });
});

test("symbols follow renames only when the company matches", () => {
  const t = (s, c) => identifyAsset(s, c).ticker;
  assert.deepEqual([t("MMC", "Marsh & McLennan Companies, Inc."), t("BK", "The Bank of New York Mellon Corp"), t("HCP", "HCP, Inc."), t("HCP", "HashiCorp, Inc."), t("LB", "LandBridge Company LLC"), t("LB", "L Brands, Inc.")], ["MRSH", "BNY", "DOC", "HCP", "LB", "BBWI"]);
});

test("a trade reported in two filings counts once, but repeats within one filing stay", () => {
  const mk = (filing, filed) => makeTrade({ member: "Jane Doe", chamber: "House", ticker: "AAA", date: "2024-01-02", filed, type: "buy", amount: 8000, filing });
  const out = dropRefiled([mk("2024/1", "2024-02-01"), mk("2024/1", "2024-02-01"), mk("2024/2", "2024-02-01"), mk("2024/3", "2024-05-01")], (t) => t.member);
  assert.deepEqual(out.map((t) => [t.filing, t.filed]), [["2024/1", "2024-02-01"], ["2024/1", "2024-02-01"]]);
});

describe("copying trades", () => {
  const D = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  // Hand-worked: AAA goes 80 (their buy) → 100 (disclosed) → 150 (sale disclosed) → 200 now. SPY 100 → 110 → 120.
  const series = (o) => ({ t: Object.keys(o).map(D), c: Object.values(o) });
  const prices = {
    SPY: series({ "2024-01-02": 98, "2024-02-02": 100, "2024-03-01": 105, "2024-03-29": 110, "2024-04-30": 120 }),
    AAA: series({ "2024-01-02": 80, "2024-03-01": 140, "2024-04-30": 200 })
  };
  const history = { AAA: { ...series({ "2024-02-02": 100, "2024-03-29": 150, "2024-04-30": 200 }), m0: 2024 * 12, m: [90, 120, 150, 200] } };
  const mk = (o) => ({ member: "Jane Doe", party: "D", chamber: "House", ticker: "AAA", side: 1, option: "", date: "2024-01-02", filed: "2024-02-01", ...o });
  const buy = mk({}), sale = mk({ side: -1, date: "2024-03-01", filed: "2024-03-28" });

  test("buys at the first close after disclosure and holds", () => {
    const { lots } = copyLots([buy, sale], { history, prices });
    assert.equal(lots.length, 1);
    const t = copyTotals(lots, 1000);
    assert.equal(t.value, 2000);               // 100 → 200
    assert.equal(Math.round(t.bench), 1200);   // 100 → 120
    assert.equal(t.same, 2500);                // 80 → 200, had you bought with them
    assert.equal(Math.round(t.edge), 800);
    assert.equal(Math.round(t.edgeWithoutBest), 0);
  });
  test("selling when they do stops both sides on the same day", () => {
    const { lots } = copyLots([buy, sale], { history, prices, sales: indexSales([buy, sale]) });
    const t = copyTotals(lots, 1000);
    assert.deepEqual([t.value, Math.round(t.bench), Math.round(t.same)], [1500, 1100, 1750]); // same: 80 → 140
    const line = copyTimeline(lots, { history, prices, stake: 1000 });
    assert.deepEqual(line.map((d) => [d.ym, Math.round(d.value), Math.round(d.bench), d.invested]), [["2024-02", 1200, 1000, 1000], ["2024-03", 1500, 1100, 1000], ["2024-04", 1500, 1100, 1000]]);
  });
  test("skips what couldn't have been copied, and says why", () => {
    const run = (rows, sales) => copyLots(rows, { history, prices, sales });
    assert.equal(run([buy, { ...buy }]).lots.length, 1); // one filing, several accounts
    assert.equal(run([mk({ option: "Call" })]).lots.length, 0);
    assert.equal(run([mk({ ticker: "ZZZ" })]).unpriced, 1);
    assert.equal(run([mk({ filed: "2024-04-30" })]).tooNew, 1);
    const out = mk({ side: -1, date: "2024-01-20", filed: "2024-02-01" });
    assert.equal(run([buy, out], indexSales([buy, out])).alreadySold, 1);
  });
  test("the last month of the chart equals the totals", () => {
    const { lots } = copyLots([buy, mk({ filed: "2024-03-28", member: "Al Roe" })], { history, prices });
    const t = copyTotals(lots, 100), end = copyTimeline(lots, { history, prices, stake: 100 }).at(-1);
    assert.deepEqual([end.value, end.bench, end.invested].map(Math.round), [t.value, t.bench, t.invested].map(Math.round));
  });
  test("ranking needs enough trades and shows the result without the best stock", () => {
    const { lots } = copyLots([buy], { history, prices });
    assert.equal(copyRanking(lots).length, 0);
    assert.ok(Math.abs(copyRanking(lots, 1, 1)[0].excess - 0.8) < 1e-9);
  });
  test("impossible prices are rejected, real shocks are not", () => {
    assert.ok(isImplausible({ c: [317, 2.45] }) && isImplausible({ c: [0.02, 0.75] }) && isImplausible({ c: [2746340, 2746000] }, "PARA"));
    assert.ok(!isImplausible({ c: [65, 148, 347, 193] }) && !isImplausible({ c: [20, 3] }) && !isImplausible({ c: [700000, 710000] }, "BRK.A"));
  });
});

describe("copy history", () => {
  test("keeps copy days, the latest close and month ends, filling halted months", () => {
    const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
    const hist = { t: ["2024-01-30", "2024-01-31", "2024-02-01", "2024-04-02", "2024-04-03"].map(day), c: [10, 11, 12, 13, 14] };
    assert.equal(copyDate("2024-01-31"), "2024-02-01");
    assert.deepEqual(copyHistory(hist, ["2024-02-01"]), { t: [day("2024-02-01"), day("2024-04-03")], c: [12, 14], m0: 2024 * 12, m: [11, 12, 12, 14] });
  });
});

describe("filing links", () => {
  test("round-trip official URLs and refuse everything else", () => {
    const uuid = "6f1f9b5e-0a1b-4c2d-8e3f-123456789abc";
    for (const url of ["https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20038026.pdf", `https://efdsearch.senate.gov/search/view/ptr/${uuid}/`, `https://efdsearch.senate.gov/search/view/paper/${uuid}/`, "https://www.senate.gov/x"]) {
      assert.equal(filingUrl(encodeFiling(url)), url);
    }
    for (const bad of ["javascript:alert(1)", "https://evil.com/house.gov/", "https://house.gov.evil.com/a", 'https://a.house.gov/"onclick=', null]) assert.equal(encodeFiling(bad), "");
    assert.equal(filingUrl("javascript:alert(1)"), "");
  });
});

describe("first-seen stamps", () => {
  const t = (ticker, filed = "2026-12-01") => makeTrade({ member: "Jane Doe", chamber: "House", ticker, date: "2026-11-20", filed, type: "buy", amount: 8000 });
  test("only trades missing from the previous run are new, including repeats", () => {
    assert.deepEqual(stampAdded([t("A")], [], "NOW").map((x) => x.added), [""]);
    const out = stampAdded([t("A"), t("A"), t("B")], [t("A")], "NOW");
    assert.deepEqual(out.map((x) => x.added), ["", "NOW", "NOW"]);
    const packed = unpackTrades(JSON.parse(JSON.stringify(packTrades(out))));
    assert.deepEqual(packed.map((x) => x.added), ["", "NOW", "NOW"]);
  });
});

describe("disclosures and feeds", () => {
  const mk = (member, ticker, filed, extra = {}) => makeTrade({ member, chamber: "House", ticker, company: "A & B <Co>", date: "2026-10-20", filed, type: "buy", amount: 8000, filing: "2026/1", ...extra });
  const rows = enrich([mk("Jane Doe", "NVDA", "2026-12-01"), mk("Jane Doe", "BRK.B", "2026-12-01", { type: "sell", amount: 30000 }), mk("Al Roe", "NVDA", "2026-11-01", { added: "2026-12-05T00:00:00.000Z" }), mk("Al Roe", "OLD", "2020-01-05", { date: "2020-01-01" })]);
  test("groups by filing; a filing we only just found counts as new even if dated earlier", () => {
    const g = groupDisclosures(rows);
    assert.deepEqual(g.map((x) => [x.member, x.rows.length]), [["Al Roe", 1], ["Jane Doe", 2], ["Al Roe", 1]]);
    assert.equal(g[1].rows[0].ticker, "BRK.B"); // largest first
  });
  test("feeds are escaped, stable, and exist for every address the site offers", () => {
    const feeds = buildFeeds(rows, "https://x.test/");
    assert.ok(feeds.has("feeds/all.xml") && feeds.has(memberFeed("Jane Doe")) && feeds.has(tickerFeed("BRK.B")));
    assert.deepEqual([...feedTickers(rows)].sort(), ["BRK.B", "NVDA"]); // OLD is too old
    for (const t of feedTickers(rows)) assert.ok(feeds.has(tickerFeed(t)));
    assert.deepEqual(["CON", "PRN", "AUX.A", "COM", "CONN", "ACON"].map(tickerFeed), ["CON-stock", "PRN-stock", "AUX-stock.A", "COM", "CONN", "ACON"].map((f) => `feeds/ticker/${f}.xml`));
    const text = feeds.get(memberFeed("Jane Doe"));
    assert.ok(text.includes("Jane Doe disclosed 2 trades") && !text.includes("<Co>") && text.includes("ptr-pdfs/2026/1.pdf"));
    assert.deepEqual(buildFeeds(rows, "https://x.test/"), feeds);
    assert.ok(opml([{ title: 'A "B"', url: "https://x.test/a?b&c" }]).includes("b&amp;c"));
  });
  test("following a member counts toward the watchlist filter", () => {
    assert.equal(applyFilters(rows, { ...DEFAULT_FILTERS, watch: true }, { following: new Set(["Jane Doe"]) }).rows.length, 2);
  });
});

import { treemap, byState, byIndustry, marketMap, slowest, headlines, compareMembers, searchIndex, suggest, partyFavorites } from "../js/core/explore.js";
import * as desk from "../js/core/desk.js";
import { STATES } from "../js/data/states.js";
import { AREA_LABELS } from "../js/data/areas.js";

describe("explore, compare and search", () => {
  const mk = (member, ticker, o = {}) => ({ id: Math.random(), member, party: "D", state: "CA", chamber: "House", ticker, company: `${ticker} Inc`, side: 1, option: "", amount: 1000, date: "2026-11-01", filed: "2026-12-01", delayDays: 30, late: false, areas: ["tech"], committees: [], overlap: [], ...o });
  test("treemap fills the box exactly, in proportion, without overlaps", () => {
    const cells = treemap([5, 3, 2, 1, 1, 0].map((weight) => ({ weight })), 120, 80);
    assert.equal(cells.length, 5);
    assert.ok(Math.abs(cells.reduce((s, c) => s + c.w * c.h, 0) - 9600) < 1e-6);
    for (const c of cells) {
      assert.ok(Math.abs(c.w * c.h - (c.item.weight / 12) * 9600) < 1e-6);
      assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 120 + 1e-6 && c.y + c.h <= 80 + 1e-6);
      for (const d of cells) if (d !== c) assert.ok(c.x + c.w <= d.x + 1e-6 || d.x + d.w <= c.x + 1e-6 || c.y + c.h <= d.y + 1e-6 || d.y + d.h <= c.y + 1e-6);
    }
    assert.deepEqual(treemap([], 10, 10), []);
  });
  const rows = [mk("Ann Lee", "AAA", { amount: 5000 }), mk("Bob Ray", "AAA", { party: "R", state: "TX", side: -1, amount: 3000, delayDays: 90, late: true }), mk("Ann Lee", "BBB", { areas: [], option: "Call" }), mk("Cy Fox", "AAA", { date: "2025-01-01" })];
  test("groups by state and main industry", () => {
    assert.deepEqual(byState(rows).map((s) => [s.key, s.volume, s.members.size]), [["CA", 7000, 2], ["TX", 3000, 1]]);
    assert.deepEqual(byIndustry(rows).map((s) => [s.key, s.volume]), [["tech", 9000], ["other", 1000]]);
    const map = marketMap(rows);
    assert.deepEqual(map.map((g) => g.area), ["tech", "other"]);
    assert.ok(Math.abs(map[0].items[0].lean - 3000 / 9000) < 1e-9);
  });
  test("headlines, slowest and party favorites", () => {
    const h = headlines(rows);
    assert.deepEqual([h.biggest.amount, h.popular.key, h.popular.n, h.slow.member, h.busiest.key], [5000, "AAA", 2, "Bob Ray", "Ann Lee"]);
    assert.equal(headlines([]), null);
    assert.deepEqual(slowest(rows, 1).map((m) => m.member)[0], "Bob Ray");
    assert.deepEqual(partyFavorites(rows, "D").map((s) => [s.ticker, s.net]), [["AAA", 2]]);
  });
  test("compares two members", () => {
    const c = compareMembers(rows.filter((r) => r.member === "Ann Lee"), rows.filter((r) => r.member === "Bob Ray"));
    assert.deepEqual([c.stocksA, c.stocksB, c.shared.map((s) => s.ticker), c.years[0].a, c.years[0].b], [2, 1, ["AAA"], 6000, 3000]);
  });
  test("search finds members, stocks, companies, states and industries", () => {
    const ix = searchIndex(rows, { states: STATES, industries: AREA_LABELS });
    assert.deepEqual(suggest(ix, "aaa").map((x) => x.id), ["AAA"]);
    assert.equal(suggest(ix, "ray")[0].id, "Bob Ray");
    assert.equal(suggest(ix, "texas")[0].id, "TX");
    assert.equal(suggest(ix, "health")[0].kind, "industry");
    assert.deepEqual(suggest(ix, "  "), []);
  });
  test("state, industry, size and committee filters", () => {
    const f = (o) => applyFilters(rows, { ...DEFAULT_FILTERS, ...o }).rows.length;
    assert.deepEqual([f({ state: "TX" }), f({ industry: "other" }), f({ size: "1000000" }), f({ industry: "tech" })], [1, 1, 0, 3]);
    const sits = [mk("Ann Lee", "AAA", { committees: [{ id: "HSAS" }] }), mk("Bob Ray", "AAA")];
    assert.equal(applyFilters(sits, { ...DEFAULT_FILTERS, committee: "HSAS" }).rows.length, 1);
    assert.equal(decodeState("state=ZZ&industry=nope&size=7&committee=<b>").filters.state, "");
  });
});

test("every published list is kept, including a second change on the same day", () => {
  const log = { lists: [] };
  assert.equal(recordList(log, ["A", "B"], "2027-01-04T11:00:00.000Z"), true);
  assert.equal(recordList(log, ["A", "B"], "2027-01-05T11:00:00.000Z"), false); // unchanged
  assert.equal(recordList(log, ["A", "C"], "2027-01-05T15:00:00.000Z"), true);
  assert.equal(recordList(log, ["D"], "2027-01-05T18:00:00.000Z"), true);
  assert.equal(recordList(log, [], "2027-01-06T11:00:00.000Z"), false);
  assert.deepEqual(log.lists.map((l) => [l.date, l.tickers.join()]), [["2027-01-04", "A,B"], ["2027-01-05", "A,C"], ["2027-01-05", "D"]]);
  assert.equal(firstListed(log.lists).get("C"), "2027-01-05");
});

import { parseHousePTR, parseSenatePTR, houseFilings, senateFilings, toTrades, rangeMiddle, symbolFinder } from "../scripts/official.mjs";
import { executiveTrades, personName } from "../scripts/executive.mjs";
import { dropDisclosedBefore, fullerFilings } from "../js/data/archive.js";

describe("official filings", () => {
  const pdf = "ID        Owner Asset                                           Transaction Date                 Notification Amount              Cap.\n                                                                Type                             Date                             Gains >\n                                                                                                                                  $200?\n\n          JT          CBIZ, Inc. Common Stock (CBZ) [ST] S                        11/03/2026 12/04/2026       $1,001 - $15,000\n\n                      F      S       : New\n                      S             O : Morgan Stanley - Select UMA Account # 1\n                      C          : Cash received in lieu of shares due to a Private Equity merger.\n\n\n          JT          Microsoft Corporation - Common            P                 11/11/2026     12/04/2026   $50,001 -\n                      Stock (MSFT) [ST]                                                                       $100,000\n                      F      S      : New\n                      S            O : Morgan Stanley - Portfolio Management Active Assets Account\n                      D           : SEC ID: 49587\n\n\n          JT          Microsoft Corporation - Common            S                 11/11/2026     12/04/2026   $250,001 -\n                      Stock (MSFT) [OP]                                                                       $500,000\n                      F      S      : New\n                      S            O : Morgan Stanley - Portfolio Management Active Assets Account\n                      D           : Call options; Strike price $340; Expires 2/19/2027\n\n          DC          Anthropic, PBC - Class A Common         P             11/27/2026 11/30/2026        $1,001 - $15,000\n                      Stock (ANT) [ST]\n                      F      S     : Deleted\n\n          SP          City Bond 5% Due 2030 [GS]              P             11/27/2026 11/30/2026        $15,001 - $50,000\n* For the complete list of asset type abbreviations\n";
  const filing = { code: "2026/20037978", member: "Josh Gottheimer", chamber: "House", filed: "2026-12-15" };
  test("a House report: wrapped names and amounts, options, deleted rows and bonds", () => {
    const rows = parseHousePTR(pdf);
    assert.equal(rows.length, 5);
    const trades = toTrades(filing, rows);
    assert.deepEqual(trades.map((t) => [t.ticker, t.type, t.date, t.amount, t.option]), [
      ["CBZ", "sell", "2026-11-03", 8000, ""], ["MSFT", "buy", "2026-11-11", 75000, ""], ["MSFT", "sell", "2026-11-11", 375000, "Call $340 expires Feb 19, 2027"]
    ]);
    assert.equal(trades[1].company, "Microsoft Corporation");
    assert.equal(trades[0].delayDays, 42);
  });
  test("a Senate report", () => {
    const row = (...c) => `<tr>${c.map((x) => `<td> ${x} </td>`).join("")}</tr>`;
    const page = `<table><tbody>${row(2, "11/27/2026", "Joint", '<a href="#">WFC</a>', "Wells Fargo &amp; Company Common Stock", "Stock", "Sale (Full)", "$1,001 - $15,000", "--")}${row(1, "11/10/2026", "Joint", "--", "TPYP - Tortoise Fund", "Stock", "Purchase", "$15,001 - $50,000", "--")}${row(3, "11/10/2026", "Self", "--", "Some City Bond", "Municipal Security", "Purchase", "$15,001 - $50,000", "--")}</tbody></table>`;
    const trades = toTrades({ code: "s1", member: "John Boozman", chamber: "Senate", filed: "2026-12-22" }, parseSenatePTR(page));
    assert.deepEqual(trades.map((t) => [t.ticker, t.company, t.side, t.amount]), [["WFC", "Wells Fargo & Company", -1, 8000], ["TPYP", "Tortoise Fund", 1, 32500]]);
  });
  test("a Senate report without symbols: from the name if printed there, else an exact company match", () => {
    const row = (name) => `<tr>${["1", "03/30/2026", "Joint", "--", name, "Stock", "Purchase", "$1,001 - $15,000", "--"].map((x) => `<td>${x}</td>`).join("")}</tr>`;
    const page = `<tbody>${["Recruit Holdings Co Ltd Unsponsored ADR (RCRUY)", "SDZNY- Sandoz Group AG ADR", "ROLLS-ROYCE HOLDINGS PLC SPONSORED ADR", "Alphabet Inc", "Nobody Knows Inc"].map(row).join("")}</tbody>`;
    const known = [["RYCEY", "Rolls-Royce Holdings PLC"], ["GOOG", "Alphabet Inc"], ["GOOGL", "Alphabet Inc"]].map(([ticker, company]) => ({ ticker, company, option: "" }));
    const trades = toTrades({ code: "s1", member: "A", chamber: "Senate", filed: "2026-04-20" }, parseSenatePTR(page), symbolFinder(known));
    assert.deepEqual(trades.map((x) => x.ticker), ["RCRUY", "SDZNY", "RYCEY"]); // two Alphabet symbols: too unclear to pick one
  });
  test("the filing lists: only trade reports, with the person's usual name, and paper ones marked", () => {
    const m = (type, id, last, first, seat) => `<Member><Last>${last}</Last><First>${first}</First><FilingType>${type}</FilingType><StateDst>${seat}</StateDst><FilingDate>12/22/2026</FilingDate><DocID>${id}</DocID></Member>`;
    const roster = { legs: [{ b: "1", f: "Lucy", n: "", l: "McBath", o: "Lucy McBath", c: "House", s: "GA", d: 6 }] };
    const list = houseFilings(m("P", "20035402", "McBath", "Lucia Kay Ms", "GA07") + m("P", "9116452", "Doe", "Jane", "TN08") + m("C", "1", "Doe", "Jane", "TN08"), 2026, roster);
    assert.deepEqual(list.map((f) => [f.code, f.member, f.filed, f.scanned]), [["2026/20035402", "Lucy McBath", "2026-12-22", false], ["2026/9116452", "Jane Doe", "2026-12-22", true]]);
    const id = "9285785f-5c74-4160-b9cb-6a3d8d364f9f";
    assert.deepEqual(senateFilings([["John", "Boozman", "", `<a href="/search/view/paper/${id}/">x</a>`, "12/22/2026"]]).map((f) => [f.code, f.scanned]), [[`p${id}`, true]]);
  });
  test("ranges use the same middle as the main source", () => assert.deepEqual(["$1,001 - $15,000", "$50,001 - $100,000", "Over $50,000,000", "$711.30"].map(rangeMiddle), [8000, 75000, 50000000, 711]));
  test("a trade the archive already has isn't added again", () => {
    const t = (o) => ({ member: "A", ticker: "X", option: "", date: "2025-01-02", side: 1, amount: 8000, ...o });
    assert.deepEqual(dropDisclosedBefore([t({}), t({ amount: 32500 }), t({ member: "B" })], [t({})], (x) => x.member).map((x) => [x.member, x.amount]), [["A", 32500], ["B", 8000]]);
  });
});

test("executive branch: only checked rows with one clear symbol, and yearly reports are never marked late", () => {
  const url = (file) => `https://extapps2.oge.gov/201/Presiden.nsf/PAS+Index/${"A".repeat(32)}/$FILE/${file}`;
  const row = (o) => ({ description: "APPLE INC", type: "Purchase", date: "2025-02-03", amount: "$1,001-$15,000", sourceUrl: url("a 278T (1).pdf"), recordId: "r1", verificationState: "checked", instrumentType: "common_stock", resolvedTicker: null, ...o });
  const data = { officials: [{ name: "Trump, Donald J.", title: "President", agency: "EOP", party: "R", transactions: [
    row({}), row({ recordId: "r2" }), row({ verificationState: "disputed" }), row({ instrumentType: "municipal_bond" }), row({ sourceKind: "annual-278e", sourceUrl: url("annual.pdf"), resolvedTicker: "MSFT" })
  ] }] };
  const symbols = { rows: { r1: { tier: "T1", resolvedTicker: "AAPL" }, r2: { tier: "T2", resolvedTicker: "GUESS" } } };
  const { trades, people } = executiveTrades(data, symbols, new Map([[url("a 278T (1).pdf"), "2025-08-01"], [url("annual.pdf"), "2026-07-01"]]));
  assert.deepEqual(trades.map((t) => [t.member, t.chamber, t.ticker]).sort(), [["Donald Trump", "Executive", "AAPL"], ["Donald Trump", "Executive", "MSFT"]]);
  assert.deepEqual(people, { "Donald Trump": { title: "President", agency: "EOP" } });
  const late = Object.fromEntries(enrich(trades).map((t) => [t.ticker, t.late]));
  assert.deepEqual(late, { AAPL: true, MSFT: false });
  assert.equal(filingUrl(trades.find((t) => t.ticker === "AAPL").filing), url("a%20278T%20(1).pdf"));
  assert.equal(encodeFiling("https://extapps2.oge.gov/elsewhere.pdf"), "");
  assert.equal(personName("Kennedy, Robert F"), "Robert F. Kennedy Jr.");
});


describe("state and local holdings", () => {
  const known = [["AAPL", "Apple Inc"], ["AMZN", "Amazon.com Inc"], ["CASH", "Pathward Financial Inc"], ["BRK.B", "Berkshire Hathaway Inc"]].map(([ticker, company]) => ({ ticker, company, option: "" }));
  const { resolve } = stockMatcher(known);
  test("a line counts only when it clearly names a stock the site knows", () => {
    assert.equal(resolve("AAPL", "Apple"), "AAPL");
    assert.equal(resolve("BRKB", "Berkshire Hathaway"), "BRK.B");
    assert.equal(resolve("", "Amazon"), "AMZN");
    assert.equal(resolve("CASH", "Savings for my daughter"), "", "cash isn't Pathward Financial");
    assert.equal(resolve("AAPL", "Orchard Partners"), "", "the name has to fit the symbol");
  });

  const SECRET = /Elm Street|555-0100|Junior|daughter|@/;
  const wa = (o = {}) => ({
    person_id: "1", name: "DOE JANE Q", receipt_date: "2026-04-01T00:00:00.000", period_end: "2025-12-31T00:00:00.000", url: { url: "https://my.pdc.wa.gov/x/1" },
    offices: JSON.stringify([{ office: "CITY COUNCIL MEMBER", jurisdiction: "CITY OF RENTON" }]),
    json: JSON.stringify({ address: "1 Elm Street", phone: "555-0100", statement: { accounts: { data: [
      { category: "stocks", name: "Junior's account", assets: [{ ticker: "AAPL", name: "Apple", value: "0-29999" }, { ticker: "", name: "Amazon", value: "1000000-" }, { ticker: "", name: "My daughter's fund", value: "0-29999" }] },
      { category: "stocks", assets: [{ ticker: "AAPL", name: "Apple", value: "30000-59999" }] },
      { category: "bank", assets: [{ name: "Apple", value: "0-29999" }] }] } } }), ...o
  });
  test("Washington: the latest statement of officials in office, with accounts added up and nothing personal", () => {
    const { people, stats } = washingtonPeople([
      wa(), wa({ period_end: "2024-12-31T00:00:00.000", name: "Old Statement" }),
      wa({ person_id: "2", offices: JSON.stringify([{ office: "SCHOOL DIRECTOR", jurisdiction: "RENTON SD" }]) }),
      wa({ person_id: "3", offices: JSON.stringify([{ office: "MAYOR", jurisdiction: "CITY OF RENTON", end_date: "2025-01-01" }]) })
    ], resolve);
    assert.deepEqual(stats, { officials: 1, lines: 4, matched: 3 });
    assert.equal(people.length, 1);
    const [p] = people;
    assert.deepEqual([p.name, p.title, p.body, p.asOf, p.other], ["Jane Q Doe", "City Council", "Renton", "2025-12-31", 1]);
    assert.deepEqual(p.holdings, [["AMZN", 1000000, 0], ["AAPL", 30000, 90000]]);
    assert.doesNotMatch(JSON.stringify(people), SECRET);
  });
  test("San Francisco: listed offices only, from the newest yearly statement; people who left are dropped", () => {
    const row = (o) => ({ filerid: "a", filingid: "f1", filername: "Roe, Sam", filingdate: "2026-03-20T00:00:00.000", periodend: "2025-12-31T00:00:00.000", offices: "Supervisor --- Board of Supervisors", nameofbusinessentity: "Apple", fairmarketvalue: "10000", ...o });
    const { people } = sanFranciscoPeople([
      row({}), row({ nameofbusinessentity: "Amazon", fairmarketvalue: "2000", datedisposed: "2025-05-06T00:00:00.000" }), row({ nameofbusinessentity: "Junior's daughter LLC" }),
      row({ filerid: "b", filername: "Staff, Pat", offices: "Supervisor --- Public Works" }),
      row({ filerid: "c", filername: "Gone, Lee", periodend: "2025-01-08T00:00:00.000" })
    ], resolve);
    assert.deepEqual(people.map((p) => p.name), ["Sam Roe"]);
    assert.deepEqual(people[0].holdings, [["AAPL", 10000, 100000], ["AMZN", 2000, 10000, "2025-05-06"]]);
    assert.doesNotMatch(JSON.stringify(people), SECRET);
  });
  test("page: totals skip what was sold, filters combine, and an open-ended range sorts highest", () => {
    const person = (name, holdings, o = {}) => ({ name, title: "Mayor", body: "Renton", group: "city", place: "WA", holdings, ...o });
    const people = preparePeople({ names: { AAPL: "Apple Inc", AMZN: "Amazon.com Inc" }, people: [person("A", [["AAPL", 0, 30000]]), person("B", [["AAPL", 100000, 0], ["AMZN", 2000, 10000, "2025-05-06"]]), person("C", [["AMZN", 100000, 200000]], { place: "SF", body: "San Francisco" })] });
    assert.deepEqual(people.map((p) => [p.stocks, p.low, p.high]), [[1, 0, 30000], [1, 100000, 0], [1, 100000, 200000]]);
    assert.deepEqual(mostHeld(people), [{ ticker: "AAPL", n: 2 }, { ticker: "AMZN", n: 1 }]);
    const pick = (o) => selectPeople(people, { place: "all", level: "all", held: "", find: "", ...o });
    assert.deepEqual(pick({ held: "AMZN" }).shown.map((p) => p.name), ["C"]);
    assert.equal(pick({ held: "AMZN" }).pool.length, 3);
    assert.deepEqual(pick({ place: "WA", find: "renton amazon" }).shown.map((p) => p.name), ["B"]);
    assert.deepEqual(sortPeople(people, { key: "value", dir: -1 }).map((p) => p.name), ["B", "C", "A"]);
    assert.equal(holdingsTable(people, { AAPL: "Apple Inc" }).rows.length, 4);
  });
});

describe("desk simulator", async () => {
  const { readFile } = await import("node:fs/promises");
  const py = JSON.parse(await readFile(new URL("./fixtures/desk.json", import.meta.url), "utf8"));
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-7, `${what}: ${a} here, ${b} in Python`);
  test("rules, judge and money gate give the same answers as the Python desk", () => {
    assert.equal(desk.MENU.length, py.menu);
    for (const r of py.rules) {
      assert.equal([...desk.positions(py.close, r.name)].map((h) => "-0+"[h + 1]).join(""), r.held, r.name);
      const x = desk.returns(py.close, r.name);
      near(desk.sharpe(x), r.sharpe, r.name);
      near(desk.confidence(x, 0.02), r.confidence, r.name);
    }
    for (const [tries, days, bar] of py.bars) near(desk.luckBar(tries, days), bar, `${tries} tries`);
    for (const [qty, entry, stop, equity, open, pnl, said] of py.gates) assert.equal(desk.gate({ qty, entry, stop, equity, open, pnl, kill: false }), said);
  });
  test("the gate blocks on KILL and on missing numbers", () => {
    const ok = { qty: 10, entry: 100, stop: 95, equity: 100000, open: 0, pnl: 0, kill: false };
    assert.equal(desk.gate(ok), "");
    assert.match(desk.gate({ ...ok, kill: true }), /KILL/);
    for (const k of ["qty", "entry", "stop", "equity", "open", "pnl"]) assert.match(desk.gate({ ...ok, [k]: NaN }), /missing/);
  });
  test("made-up markets: noise fools the search but not the judge; a hidden edge is found", () => {
    let fooled = 0, found = 0, sealedLooks = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const noise = desk.review(desk.prices(seed, 0), desk.MENU.filter((_, i) => i % 40 === 0), 0);
      if (noise.confidence > desk.PASS) fooled++; else if (noise.sealed !== null) sealedLooks++;
      if (desk.review(desk.prices(seed, desk.HIDDEN_EDGE), ["momentum_1_1"], 9).passed) found++;
    }
    assert.ok(fooled <= 3, `fooled ${fooled} of 60`);
    assert.ok(found >= 50, `found ${found} of 60`);
    assert.equal(sealedLooks, 0, "sealed days shown for a rejected idea");
    const edges = Array.from({ length: 400 }, (_, i) => desk.hiddenEdge(i + 1)).filter(Boolean).length;
    assert.ok(edges > 150 && edges < 250, `${edges} of 400 markets have an edge`);
  });
  test("more tries raise the bar, and only menu rules run", () => {
    const close = desk.prices(3, 0);
    assert.ok(desk.review(close, ["momentum_5_1"], 500).bar > desk.review(close, ["momentum_5_1"], 5).bar);
    assert.throws(() => desk.positions(close, "momentum_0_1"));
  });
});

test("the same filing in both sources: the fuller copy wins, whole, and nothing is counted twice", () => {
  const rows = (filing, n, from) => Array.from({ length: n }, (_, i) => ({ filing, i, from }));
  const { main, direct } = fullerFilings([...rows("a", 2, "main"), ...rows("b", 5, "main"), ...rows("", 1, "main")], [...rows("a", 3, "direct"), ...rows("b", 4, "direct"), ...rows("c", 1, "direct")]);
  assert.deepEqual(main.map((t) => t.filing), ["b", "b", "b", "b", "b", ""]);
  assert.deepEqual(direct.map((t) => t.filing), ["a", "a", "a", "c"]);
});
