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

test("search suggests members, stocks, states and industries", () => visit("", async (page) => {
  await loaded(page);
  await page.fill("#searchInput", "pelos");
  await page.waitForSelector(".suggest__item");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /member=Nancy/.test(location.hash));
  await page.keyboard.press("Escape");
  await page.fill("#searchInput", "texas");
  await page.locator(".suggest__item", { hasText: "Texas" }).first().click();
  await page.waitForFunction(() => /state=TX/.test(location.hash));
  await page.locator(".filter-chip button").first().click();
  await page.waitForFunction(() => !/state=/.test(location.hash));
}));

test("explore: map opens a stock, states and industries filter", () => visit("#tab=explore", async (page) => {
  await loaded(page);
  await page.waitForSelector(".map__cell");
  assert.ok(await page.locator(".map__cell").count() >= 60);
  await page.locator(".state", { hasText: "CA" }).first().click();
  await page.waitForFunction(() => /state=CA/.test(location.hash));
  await page.locator(".state", { hasText: "CA" }).first().click();
  await page.waitForFunction(() => !/state=/.test(location.hash));
  await page.locator(".bars__row", { hasText: "Energy" }).first().click();
  await page.waitForFunction(() => /industry=energy/.test(location.hash));
  await page.locator(".map__cell").first().click();
  await page.waitForFunction(() => /stock=/.test(location.hash));
}));

test("compare: pairs, swap and shared links", () => visit("#tab=compare", async (page) => {
  await loaded(page);
  await page.locator('[data-action="compare-pair"]').first().click();
  await page.waitForSelector(".facts");
  const hash = await page.evaluate(() => location.hash);
  const a = await page.inputValue("#compare-a");
  await page.click(".versus__badge");
  await page.waitForFunction((n) => document.getElementById("compare-b").value === n, a);
  await page.goto("about:blank");
  await page.goto(base + hash);
  await loaded(page);
  await page.waitForSelector(".facts");
  assert.equal(await page.inputValue("#compare-a"), a);
}));

test("more filters, saved views and month zoom", () => visit("", async (page) => {
  await loaded(page);
  await page.click("#extraMenuBtn");
  await page.selectOption('select[data-key="state"]', "NJ");
  await page.selectOption('select[data-key="size"]', { index: 2 });
  await page.waitForFunction(() => /state=NJ/.test(location.hash) && /size=/.test(location.hash));
  await page.keyboard.press("Escape");
  await page.click("#moreBtn");
  await page.click('[data-action="save-view"]');
  const saved = await page.evaluate(() => location.hash);
  await page.keyboard.press("Escape");
  for (const n of [2, 1]) { await page.locator(".filter-chip button").first().click(); await page.waitForFunction((k) => document.querySelectorAll(".filter-chip").length === k - 1, n); }
  await page.click("#moreBtn");
  await page.click('[data-action="open-view"]');
  await page.waitForFunction((h) => location.hash === h, saved);
  const month = () => page.locator("#monthlyChart g.col:has(.bar-buy)").last();
  await month().click();
  await page.waitForFunction(() => /range=custom/.test(location.hash));
  await month().click();
  await page.waitForFunction((h) => location.hash === h, saved);
}));

test("every tab fits a phone", () => visit("", async (page) => {
  await loaded(page);
  for (const t of ["overview", "latest", "trades", "explore", "performance", "compare", "whatif", "local", "desk"]) {
    await page.click(`#tab-${t}`);
    await page.waitForTimeout(500);
    await noSidewaysScroll(page);
  }
}, { viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true }));

test("reduced motion stops the strip", () => visit("", async (page) => {
  await loaded(page);
  assert.equal(await page.locator(".strip__track").evaluate((el) => getComputedStyle(el).animationName), "none");
}, { reducedMotion: "reduce" }));

test("a member's result is the same on their profile and in Compare", () => visit("#tab=compare&a=Nancy+Pelosi&b=Michael+McCaul", async (page) => {
  await loaded(page);
  const cell = page.locator(".facts tr", { hasText: "Typical buy" }).locator("td").first();
  await page.waitForFunction(() => /pts/.test([...document.querySelectorAll(".facts tr")].find((r) => /Typical buy/.test(r.textContent))?.textContent ?? ""));
  const shown = (await cell.textContent()).trim();
  await page.evaluate(() => { location.hash = "member=Nancy+Pelosi"; });
  const kpi = page.locator("#drawerPanel .kpi", { hasText: "Buys vs S&P 500" }).locator(".kpi__value");
  assert.equal((await kpi.textContent()).trim(), shown);
}));

test("Latest, Explore and Compare export what they show", () => visit("#tab=latest", async (page) => {
  await loaded(page);
  const save = async () => {
    await page.click("#moreBtn");
    const [file] = await Promise.all([page.waitForEvent("download"), page.click('[data-action="export-view"].menu__item')]);
    return { name: file.suggestedFilename(), lines: (await readFile(await file.path(), "utf8")).trim().split("\n") };
  };
  await page.waitForSelector("#view-latest .disclosure");
  const latest = await save();
  assert.equal(latest.name, "congress-latest.csv");
  assert.ok(latest.lines.length > 15 && latest.lines[0].includes("Official filing"));

  await page.click("#tab-explore");
  await page.waitForSelector(".map__cell");
  const map = await save();
  assert.equal(map.name, "congress-market-map.csv");
  assert.equal(map.lines.length, await page.locator(".map__cell").count() + 1);

  await page.click("#tab-compare");
  await page.click("#moreBtn");
  await page.click('[data-action="export-view"].menu__item');
  await page.locator(".toast", { hasText: "Pick two people" }).waitFor();
  await page.locator('[data-action="compare-pair"]').first().click();
  await page.waitForSelector(".facts");
  const pair = await save();
  assert.equal(pair.name, "congress-compare.csv");
  const trades = (await page.locator(".facts td").first().innerText()).replace(/,/g, "");
  assert.equal(pair.lines[1].split(",")[2], trades);
}));

test("executive branch: filter, titles, and people who moved from Congress", () => visit("#chamber=executive&tab=trades", async (page) => {
  await loaded(page);
  await page.waitForSelector("#view-trades tbody .member");
  assert.deepEqual([...new Set(await page.locator("#view-trades tbody .cell-stack small").allInnerTexts())].filter((t) => /House|Senate/.test(t)), []);
  assert.match(await page.locator("#view-trades a.filing-link").first().getAttribute("href"), /^https:\/\/extapps2\.oge\.gov\/201\//);
  await page.evaluate(() => { location.hash = "member=Donald+Trump"; });
  await page.locator(".drawer__meta", { hasText: "President of the United States" }).waitFor();
  await page.locator("#drawerPanel h3", { hasText: "About these reports" }).waitFor();
  await page.evaluate(() => { location.hash = "member=Markwayne+Mullin"; });
  await page.locator(".drawer__meta", { hasText: "Homeland Security" }).waitFor();
  assert.ok(await page.locator("#drawerPanel h3", { hasText: "Committees" }).count());
}));

test("the monthly chart works from the keyboard", () => visit("", async (page) => {
  await loaded(page);
  await page.focus("#monthlyChart svg");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.waitForSelector("#monthlyChart .chart-tip:not([hidden])");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /range=custom/.test(location.hash));
  assert.equal(await page.evaluate(() => document.activeElement.tagName.toLowerCase()), "svg"); // still in the chart
}));

test("shortcuts stay out of the way of menus and profiles", () => visit("", async (page) => {
  await loaded(page);
  await page.click("#moreBtn");
  await page.keyboard.press("3");
  await page.keyboard.press("r");
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => location.hash), "");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { location.hash = "member=Nancy+Pelosi"; });
  await page.waitForSelector("#drawerPanel .kpi");
  await page.keyboard.press("r");
  await page.waitForTimeout(200);
  assert.match(await page.evaluate(() => location.hash), /Nancy/);
}));

test("Compare explains an unknown name and never shows one person twice", () => visit("#tab=compare&a=Nancy+Pelosy&b=Michael+McCaul", async (page) => {
  await loaded(page);
  await page.locator(".versus__person", { hasText: "Nancy Pelosy" }).waitFor();
  await page.fill("#compare-a", "Michael McCaul");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.getElementById("compare-a").value === "Michael McCaul" && document.getElementById("compare-b").value !== "Michael McCaul");
}));

test("State & local: filters, typing, a stock's holders, details, links and export", () => visit("#tab=local", async (page) => {
  const rows = page.locator("#view-local tbody .local__name");
  await rows.first().waitFor();
  assert.equal(await page.locator("#filterbar").isVisible(), false);
  assert.equal(await rows.count(), 25);
  const total = () => page.locator("#view-local .podium .kpi__value").first().innerText();
  const all = await total();

  await page.locator(".bars__row--held").first().click();
  await page.waitForFunction(() => /held=/.test(location.hash));
  assert.ok(+(await total()) < +all);
  await page.click("[data-action=reset-local]");

  await page.locator("[data-input=local-find]").pressSequentially("superior cour", { delay: 60 });
  // The last letter lands just after the pause ends and just before the list redraws.
  await page.evaluate(() => new Promise((done) => {
    const box = document.querySelector("[data-input=local-find]");
    const type = (text) => { box.value = text; box.dispatchEvent(new Event("input", { bubbles: true })); };
    box.focus(); type("superior cour");
    setTimeout(() => { if (box.isConnected) type("superior court"); done(); }, 200);
  }));
  await page.waitForFunction(() => /find=superior\+court/.test(location.hash));
  assert.equal(await page.locator("[data-input=local-find]").inputValue(), "superior court");
  assert.ok((await page.locator("#view-local tbody .col-office").allInnerTexts()).every((t) => /Superior Court/.test(t)));

  await page.click("[data-action=set-place][data-value=SF]");
  await page.click("[data-action=reset-local]");
  await page.click("[data-action=set-place][data-value=SF]");
  await page.waitForFunction(() => !document.querySelector("#view-local tbody a"));
  const n = await rows.count();
  assert.ok(n > 0 && n < 25);
  await page.locator("[data-action=toggle-official]").first().click();
  await page.waitForSelector(".local__worth");
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#view-local [data-action=export-view]")]);
  assert.equal(file.suggestedFilename(), "state-local-holdings.csv");

  await page.waitForFunction(() => /Updated/.test(document.getElementById("sourceLabel").textContent), null, { timeout: 30_000 });
  await page.locator("#view-local .ticker").first().click();
  await page.waitForSelector("#drawerPanel .drawer__close");
}));

test("the whole row of tabs is reachable at every width", () => visit("", async (page) => {
  await loaded(page);
  for (const width of [400, 761, 960, 1010, 1100, 1251, 1300, 1501, 1601]) {
    await page.setViewportSize({ width, height: 800 });
    for (const tab of ["trades", "local", "desk"]) {
      await page.click(`#tab-${tab}`);
      await page.waitForTimeout(250);
      await noSidewaysScroll(page);
      const box = await page.locator(`#tab-${tab}`).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${tab} is cut off at ${width}px`);
      const meta = await page.locator("#tabsMeta").boundingBox(), row = await page.locator(".tabs").boundingBox();
      assert.ok(!meta?.width || row.x + row.width <= meta.x + 1, `tabs run into the summary at ${width}px`);
    }
  }
}));

test("Desk: test ideas, reveal, a shareable market, the money gate and export", () => visit("#tab=desk&market=3", async (page) => {
  const said = page.locator(".desk__result .desk__verdict");
  await page.waitForSelector("#view-desk .card");
  assert.equal(await page.locator("#filterbar").isVisible(), false);
  await page.fill("[data-key=days]", "1");
  await page.click("[data-action=desk-test]"); // market 3 hides a pattern that this idea matches
  await said.waitFor();
  assert.equal((await said.innerText()).trim(), "Paper trade it");
  await page.click("[data-action=desk-test]"); // again: refused, not counted
  assert.equal(await page.locator(".desk__record tbody tr").count(), 1);
  await page.click("[data-action=desk-all]");
  await page.waitForFunction(() => document.querySelectorAll(".desk__record tbody tr").length === 2);
  assert.match(await page.locator(".desk__record tbody tr").first().innerText(), /^\s*2,001/);
  await page.click("[data-action=desk-reveal]");
  assert.match(await page.locator(".desk__answer").innerText(), /There was a real pattern/);
  assert.ok(await page.locator("[data-action=desk-test]").isDisabled());

  const verdict = () => page.locator("[aria-labelledby=desk-money] .desk__verdict").innerText();
  assert.match(await verdict(), /Allowed/);
  await page.locator("[data-input=gate][data-key=qty]").fill("");
  await page.locator("[data-input=gate][data-key=qty]").pressSequentially("101", { delay: 40 });
  await page.waitForFunction(() => /the most is 100 shares/.test(document.querySelector("[aria-labelledby=desk-money]").textContent));
  assert.equal(await page.locator("[data-input=gate][data-key=qty]").inputValue(), "101");
  await page.locator("[data-input=gate][data-key=qty]").fill("10");
  await page.click("[data-action=desk-kill]");
  await page.waitForFunction(() => /The KILL switch is on/.test(document.querySelector("[aria-labelledby=desk-money]").textContent));

  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#view-desk [data-action=export-view]")]);
  assert.equal(file.suggestedFilename(), "desk-market-3.csv");
  await page.click("[data-action=desk-new]");
  await page.waitForFunction(() => !/market=3(&|$)/.test(location.hash) && !document.querySelector(".desk__record"));
}));
