// End-to-end checks in a real browser against the committed data:
//   npm install --no-save playwright && npx playwright install chromium && npm run test:browser
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = process.env.SITE_ROOT ?? fileURLToPath(new URL("..", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".xml": "application/xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let server, browser, base;

before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    try {
      const body = await readFile(join(ROOT, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": MIME[extname(path)] ?? "text/html" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
});
after(async () => { await browser?.close(); server?.close(); });

/** Run fn on a fresh page; any script error, CSP violation or outside request fails the test. */
async function visit(path, fn, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...options });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) problems.push(`outside request: ${r.url()}`); });
  await page.goto(base + path);
  await fn(page);
  assert.deepEqual(problems, []);
  await context.close();
}
const loaded = (page) => page.waitForFunction(() => /Updated/.test(document.getElementById("sourceLabel")?.textContent ?? ""), null, { timeout: 30_000 });
const noSidewaysScroll = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page scrolls sideways");

test("every tab renders real data", () => visit("", async (page) => {
  await loaded(page);
  assert.ok(await page.locator("#view-overview .kpi").count() === 5);
  assert.ok(await page.locator("#monthlyChart .bar-buy").count() > 50);
  await page.click("#tab-latest");
  await page.waitForSelector("#view-latest .disclosure");
  assert.equal(await page.locator("#view-latest .disclosure").count(), 15);
  await page.click("#tab-trades");
  await page.waitForSelector("#view-trades tbody .member");
  assert.equal(await page.locator("#view-trades tbody tr").count(), 25);
  assert.match(await page.locator("#view-trades a.filing-link").first().getAttribute("href"), /^https:\/\/(disclosures-clerk\.house|efdsearch\.senate)\.gov\//);
  await page.click("#tab-performance");
  await page.waitForSelector("#view-performance tbody .member");
  assert.equal(await page.locator("#view-performance tbody tr").count(), 25);
}));

test("buy signals show the list and its track record, and survive a missing file", async () => {
  await visit("", async (page) => {
    await loaded(page);
    await page.waitForSelector(".signals");
    assert.equal(await page.locator(".signal").count(), 5);
    assert.equal(await page.locator(".signals__record tbody tr").count(), 3);
    assert.match(await page.locator(".signals__note").innerText(), /not advice to buy/);
  });
  const page = await browser.newPage();
  await page.route("**/data/signals.json", (r) => r.abort());
  await page.goto(base);
  await loaded(page);
  assert.equal(await page.locator("#view-overview .kpi").count(), 5);
  assert.equal(await page.locator(".signals").count(), 0);
  await page.close();
});

test("search, filters and links to a view", () => visit("#tab=trades", async (page) => {
  await loaded(page);
  await page.keyboard.press("/");
  await page.keyboard.type("NVDA");
  await page.waitForURL(/q=NVDA/);
  assert.ok((await page.locator("#view-trades .ticker").allInnerTexts()).every((t) => t.includes("NVDA")));
  await page.click("[data-action=set-chamber][data-value=senate]");
  await page.waitForURL(/chamber=senate/);
  await page.reload();
  await loaded(page);
  assert.equal(await page.inputValue("#searchInput"), "NVDA");
}));

test("profile opens, traps focus and closes; following drives the watchlist", () => visit("#tab=latest", async (page) => {
  await loaded(page);
  const name = await page.locator("#view-latest .member").first().innerText();
  await page.locator("#view-latest .member").first().click();
  await page.waitForSelector("#drawer:not([hidden])");
  assert.equal(await page.title(), `${name} · Congressional Stock Tracker`);
  for (let i = 0; i < 30; i++) await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => !!document.activeElement.closest("#drawerPanel")));
  await page.click("#drawer [data-action=toggle-follow]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#drawer", { state: "hidden" });
  await page.click("[data-action=toggle-filter][data-key=watch]");
  await page.waitForFunction((n) => [...document.querySelectorAll("#view-latest .member")].every((m) => m.textContent === n), name);
}));

test("stock page: chart, range, Back, and moving on to a member", () => visit("", async (page) => {
  await loaded(page);
  await page.locator("#view-overview table .ticker").first().click();
  await page.waitForSelector("#stockChart .line-you");
  const ticker = await page.locator("#drawer-title").innerText();
  assert.match(page.url(), /stock=/);
  assert.ok(await page.locator("#stockChart .tri-buy").count() > 0);
  await page.click("[data-action=set-stock-range][data-value='1y']");
  await page.waitForFunction(() => document.querySelectorAll("#stockChart .col").length <= 14);
  await page.locator("#drawerPanel .member").first().click();
  await page.waitForFunction((t) => document.getElementById("drawer-title").textContent !== t, ticker);
  await page.goBack();
  await page.waitForFunction((t) => document.getElementById("drawer-title").textContent === t, ticker);
  await page.goBack();
  await page.waitForSelector("#drawer", { state: "hidden" });
  assert.equal(await page.locator("#view-overview .kpi").count(), 5); // still on the site
}));

test("closing a page doesn't leave a dead Back step", () => visit("", async (page) => {
  await loaded(page);
  await page.click("#tab-trades");
  await page.waitForSelector("#view-trades tbody .member");
  await page.locator("#view-trades .member").first().click();
  await page.waitForSelector("#drawer:not([hidden])");
  await page.click(".drawer__close");
  await page.waitForSelector("#drawer", { state: "hidden" });
  await page.goBack();
  await page.waitForFunction(() => document.getElementById("tab-overview").getAttribute("aria-selected") === "true");
}));

test("What if: pick a member, change the amount, share the link", () => visit("", async (page) => {
  let asked = 0;
  page.on("request", (r) => { if (r.url().includes("history.json")) asked++; });
  await loaded(page);
  assert.equal(asked, 0, "history.json should load only when the tab needs it");
  await page.click("#tab-whatif");
  await page.waitForSelector("#valueChart .line-you");
  assert.equal(asked, 1);
  const name = await page.locator("#view-whatif tbody .member").first().innerText();
  await page.locator("#view-whatif tbody .member").first().click();
  await page.waitForFunction((n) => document.getElementById("whoInput").value === n, name);
  const have = () => page.locator("#view-whatif .kpi__value").first().innerText();
  const before = await have();
  await page.click("[data-action=set-stake][data-value='100']");
  await page.waitForURL(/stake=100/);
  assert.notEqual(await have(), before);
  await page.click("[data-action=set-exit][data-value='1']");
  await page.waitForURL(/exit=1/);
  const shared = await have();
  await page.reload();
  await page.waitForSelector("#valueChart .line-you");
  assert.equal(await have(), shared);
  assert.equal(await page.inputValue("#whoInput"), name);
}));

test("the CSV export matches the view", () => visit("#tab=trades&chamber=senate&range=1y", async (page) => {
  await loaded(page);
  const total = +(await page.locator("#view-trades .pager__info strong").first().innerText()).replace(/,/g, "");
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#view-trades [data-action=export-view]")]);
  const lines = (await readFile(await file.path(), "utf8")).trim().split("\n");
  assert.equal(lines.length, total + 1);
  assert.ok(lines[0].includes("Official filing"));
}));

for (const colorScheme of ["light", "dark"]) {
  test(`phone layout, ${colorScheme}`, () => visit("", async (page) => {
    await loaded(page);
    for (const tab of ["overview", "latest", "trades", "whatif", "performance"]) {
      await page.click(`#tab-${tab}`);
      await noSidewaysScroll(page);
    }
    await page.waitForSelector("#view-performance tbody .member");
    const box = await page.locator("#view-performance tbody .col-excess").first().boundingBox();
    assert.ok(box.x + box.width <= 390, "the ranking column is cut off");
  }, { viewport: { width: 390, height: 844 }, colorScheme }));
}

test("About page loads cleanly", () => visit("about.html", async (page) => {
  assert.equal(await page.locator("h1").innerText(), "About the data");
  await noSidewaysScroll(page);
}, { viewport: { width: 390, height: 844 } }));

test("a failed load says so and never invents data", async () => {
  const page = await browser.newPage();
  await page.route("**/data/trades.json", (r) => r.abort());
  await page.goto(base);
  await page.waitForSelector(".notice--warn");
  assert.match(await page.locator(".notice").innerText(), /didn't load/);
  await page.close();
});
