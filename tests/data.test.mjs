// Checks on the published data itself. The daily job runs these on fresh data before
// publishing it, so a source that breaks or changes shape can't reach the site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { unpackTrades } from "../js/data/archive.js";
import { ALL_FEED } from "../js/core/feeds.js";
import { LEVELS, PLACES } from "../js/core/holdings.js";
import { filingUrl } from "../js/data/filings.js";

const ROOT = new URL("../", import.meta.url);
const read = async (f) => JSON.parse(await readFile(new URL(`data/${f}`, ROOT), "utf8"));
/** The same file as last published, or null. */
const before = (f) => { try { return JSON.parse(execFileSync("git", ["show", `HEAD:data/${f}`], { cwd: ROOT, maxBuffer: 1e8, stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; } };
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

for (const [file, least] of [["trades.json", 50], ["archive.json", 50_000], ["executive.json", 5_000]]) {
  test(`${file}: complete and believable`, async () => {
    const json = await read(file), rows = unpackTrades(json), old = before(file);
    assert.ok(rows.length >= least, `only ${rows.length} trades`);
    if (old && old.cutoff === json.cutoff) assert.ok(rows.length >= old.rows.length * 0.8, `${rows.length} trades, down from ${old.rows.length}`);
    const bad = rows.filter((t) => !/^\d{4}-\d\d-\d\d$/.test(t.date) || t.date > tomorrow || !t.member || !t.ticker || !(t.amount >= 0) || (t.filed && (t.filed < t.date || t.filed > tomorrow)));
    assert.deepEqual(bad.slice(0, 3), [], `${bad.length} broken rows`);
    assert.deepEqual(rows.filter((t) => t.filing && !filingUrl(t.filing)).slice(0, 3), [], "filing links that don't work");
    const share = (f) => rows.filter(f).length / rows.length;
    assert.ok(share((t) => t.side) > 0.95, "too many trades are neither buys nor sells");
    assert.ok(share((t) => t.member === "Unknown" || t.chamber === "N/A") < 0.02, "too many unknown members");
    assert.ok(share((t) => !t.amount) < 0.02, "too many trades have no amount");
  });
}

test("prices: the S&P 500 is there, in order, and coverage hasn't collapsed", async () => {
  for (const file of ["prices.json", "history.json"]) {
    const { tickers } = await read(file), old = before(file)?.tickers;
    if (old) assert.ok(Object.keys(tickers).length >= Object.keys(old).length * 0.9, `${file} lost tickers`);
    for (const [t, h] of Object.entries(tickers)) {
      assert.ok(h.t.length === h.c.length && h.t.length > 0, `${file} ${t} is uneven`);
      assert.ok(h.c.every((c) => c > 0) && h.t.every((d, i) => !i || d > h.t[i - 1]), `${file} ${t} is out of order or has a bad price`);
    }
  }
  const { t } = (await read("prices.json")).tickers.SPY;
  const old = before("prices.json")?.tickers.SPY.t;
  assert.ok(t.length > 2500);
  if (old) assert.ok(t.at(-1) >= old.at(-1), "prices went back in time");
});

test("signals, saved lists, roster and feeds are usable", async () => {
  const signals = await read("signals.json"), { lists } = await read("picks.json"), roster = await read("roster.json");
  assert.ok(signals.picks.length <= 5 && signals.picks.every((p) => p.ticker && p.price > 0 && p.buyers.length >= 2));
  if (signals.picks.length) assert.deepEqual(lists.at(-1).tickers, signals.picks.map((p) => p.ticker), "the list shown isn't the last one saved");
  const old = before("picks.json")?.lists ?? [];
  assert.deepEqual(lists.slice(0, old.length), old, "earlier lists must never change");
  assert.ok(roster.legs.length > 400);
  const feed = await readFile(new URL(ALL_FEED, ROOT), "utf8");
  assert.ok(feed.startsWith("<?xml") && feed.trimEnd().endsWith("</feed>") && feed.includes("<entry>"));
});

test("state and local holdings: believable, known offices only, and nothing personal", async () => {
  const json = await read("holdings.json"), old = before("holdings.json");
  for (const place of Object.keys(PLACES)) {
    const n = (j) => j.people.filter((p) => p.place === place).length;
    assert.ok(n(json) >= (old ? n(old) * 0.6 : 1), `${place}: only ${n(json)} officials`);
  }
  const fields = ["name", "title", "body", "group", "place", "asOf", "other", "filed", "url", "holdings"];
  const bad = json.people.filter((p) => !p.name || !p.title || !LEVELS[p.group] || !PLACES[p.place] || Object.keys(p).some((k) => !fields.includes(k)) || !/^\d{4}-\d\d-\d\d$/.test(p.asOf) || p.asOf > tomorrow
    || !/^(https:\/\/my\.pdc\.wa\.gov\/.*)?$/.test(p.url) || !p.holdings.length || p.holdings.some(([t, low, high]) => !json.names[t] || !(low >= 0) || (high && high <= low)));
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} broken entries`);
  assert.doesNotMatch(json.people.map((p) => `${p.name} ${p.body}`).join("\n"), /@|\d{3}[-. ]\d{4}/, "contact details");
  // Company names come from the site's own trades, never from what a filer typed.
  const known = new Set((await Promise.all(["trades.json", "archive.json", "executive.json"].map(read))).flatMap(unpackTrades).map((t) => t.ticker));
  assert.deepEqual(Object.keys(json.names).filter((t) => !known.has(t)), []);
});

test("every file name works on Windows, so a PC can download the project", async () => {
  const { readdir } = await import("node:fs/promises");
  for (const dir of ["feeds", "data", "desk"]) {
    const names = await readdir(new URL(`../${dir}/`, import.meta.url), { recursive: true });
    assert.deepEqual(names.filter((n) => /(^|[\\/])(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)), []);
  }
});
