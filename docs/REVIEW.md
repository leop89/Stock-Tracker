# Design & engineering review

This review graded the single-file v19 build (one `index.html`, a ~1,300-line `script.js` and `style.css`) before the v2 rewrite. It was written to be useful, not polite. The v2 grades at the bottom are a self-assessment against the same rubric.

Scale: **5** = works, but a professional would rewrite it. **7** = solid; a reviewer leaves comments but approves. **9** = the kind of thing you'd show in a portfolio.

---

## v19: overall **5 / 10**

| Area | Grade | One-line verdict |
|---|---|---|
| Visual design | **5** | A coherent dark palette, but emoji icons, unstyled native controls and flat hierarchy make it read as a hobby project |
| Interaction / UX | **6** | Many features, but they were bolted on rather than designed; key data (all trades) was unreachable |
| Code quality | **5** | Readable functions, but one global script with ~30 mutable globals and opt-in escaping |
| Architecture | **4** | No module boundaries, no tests, and every byte of data goes through third-party CORS proxies at runtime |
| Accessibility | **3** | Clickable `<span>`s, no `aria-sort`, no focus management in the modal, color-only status |

### Visual design: 5

**What worked**
- The dark palette was consistent, and so were the corner radii.
- Buy/sell and party colors were used consistently.

**What didn't**
- **Emoji as iconography.** 🏛️📈🔥⏰⚖️ render differently on Windows, macOS and Android, can't be colored to match the theme, and are the single biggest "amateur" tell. Professional dashboards use one consistent icon set.
- **Unstyled native controls.** The date pickers and `<select>` used browser defaults, which look different on every OS and clash with the custom buttons beside them.
- **No information hierarchy.** The filter bar mixed a select, two dates, a button and three checkboxes in one wrapping row, with no grouping or visual weight. Nothing said "start here".
- **Numbers weren't typeset as numbers.** Money and percentages were left-aligned in proportional figures, so columns didn't line up and couldn't be scanned.
- **Status as a red text line.** Errors and the "showing demo data" warning were the same red sentence squeezed into the toolbar.
- **Redundant panels.** The "Top 5" bar chart repeated the first five rows of the table below it.
- No light theme, and no respect for the OS preference.

### Interaction / UX: 6

**What worked**
- Member profiles, URL state, CSV export, the watchlist and the hover card were genuinely useful features.

**What didn't**
- **The "Outlier Trades" tab showed exactly 10 rows**, with no way to see every trade. For a disclosure tracker, that's the core dataset.
- The outlier z-score ran on raw dollar amounts. Disclosure amounts are bucketed and heavy-tailed, so it only ever flagged $1M+ trades and called everything else −0.3σ.
- **"Last 90 days" was measured against today.** On archived data (2023–24), the consensus panel was always empty and date presets returned nothing.
- No loading states: tables said "Loading…" and then jumped.
- The tooltip opened on hover and clicking a ticker left the page. There was no way to filter to a ticker.
- The modal locked the page instead of letting you keep the context visible.

### Code quality: 5

**What worked**
- Small, well-named functions with defensive fetching (timeouts, a fallback chain, caching).
- Buy/sell detection was centralized (after v19).

**What didn't**
- **Global mutable state everywhere** (`allFilings`, `currentTrades`, `tooltipPinned`, `perfRunId` …). Any function could change anything, and render order mattered implicitly.
- **HTML by string concatenation with opt-in escaping.** v19 added `esc()`, but safety depended on remembering to call it at every interpolation. One miss is an XSS hole fed by third-party data. The fix is escape-by-default templating.
- **Logic and DOM interleaved.** Analytics functions like `computeTrades` lived beside `innerHTML` writers and read globals, so none of them could be unit-tested.
- Magic numbers (45, 500, 350 ms, 10 rows) were scattered inline rather than kept in config.
- `console.warn` was the only error channel. The user saw "n/a" with no explanation.

### Architecture: 4

- **The biggest structural problem:** the app fetched everything (trades, roster, prices) from the browser through free public CORS proxies (allorigins, corsproxy.io, codetabs). They rate-limit, go down, can see every request, and are the reason the app so often fell back to demo data. That's a deployment architecture problem, not a code problem.
- No module system and no build. A single script means no boundaries, no tree of dependencies and no way to reason about what touches what.
- Zero tests and no CI.
- Every filter change recomputed every derived dataset, including ones not on screen.

### Accessibility: 3

- Tickers, member names and stars were `<span>`s with click handlers, so they couldn't be reached by keyboard and screen readers didn't announce them.
- Sortable headers had no `aria-sort` and weren't buttons.
- The modal didn't trap or restore focus.
- Late, overlap and buy/sell states relied on color and emoji alone.

---

## What v2 changes, and why

| Problem | v2 answer |
|---|---|
| CORS proxies at runtime | A **scheduled GitHub Action** fetches trades, roster and price history server-side each day and commits them to `data/`. The site loads same-origin JSON first, and live/proxy fetching becomes a fallback rather than the main path. |
| Global script, global state | **Native ES modules** (no build step) split into `lib/`, `data/`, `core/` and `ui/`, with one small **store** holding all state. |
| Opt-in escaping | An **`html` tagged template** escapes every interpolation by default. Raw HTML has to be requested explicitly with `raw()`. |
| Untestable logic | All analytics live in pure modules (`core/analytics.js`, `core/filters.js`, `data/normalize.js`, `data/roster.js`), covered by **`node --test`** and run in **CI**. |
| Emoji UI | A hand-drawn **SVG icon set** in a single stroke style that follows the theme color. |
| Native controls, flat hierarchy | A designed filter bar: segmented chamber control, date-range menu with presets, toggle chips with live counts, active-filter chips and Reset. |
| Ten trades only | A full **Trades explorer**: every filing, paginated, sortable, with buy/sell and outlier filters. |
| Raw-dollar z-score | Z-score on **log trade size**, which behaves sensibly with bucketed amounts. |
| "Last 90 days" vs today | Ranges and the consensus window are anchored to the **latest filing in the data**. |
| Modal | A **profile drawer** with focus trap, Esc, focus restore and a deep-linkable URL. |
| Dark only | **Light and dark themes** from one token set, following the OS by default. Chart colors were validated for colorblind separation in both. |
| Accessibility | Real buttons and links, `aria-sort`, labelled controls, visible focus rings, `prefers-reduced-motion`, and icon plus text for every status. |

## v2 self-assessment

Graded on the same rubric after QA; see the README for what's still open.

| Area | v19 | v2 |
|---|---|---|
| Visual design | 5 | 8.5 |
| Interaction / UX | 6 | 8.5 |
| Code quality | 5 | 8.5 |
| Architecture | 4 | 8 |
| Accessibility | 3 | 8 |
| **Overall** | **5** | **8.5** |

**What keeps v2 from a 9–10:**
- **The data sources are unofficial.** Capitol Trades' API is undocumented, and Yahoo's chart endpoint isn't a supported API. The scheduled snapshot makes the app resilient, but a production product would license a data feed or parse the official House/Senate filings directly.
- **No end-to-end tests in CI.** The unit tests cover the analytics, but UI regressions are only caught by the manual QA script.
- **Rendering re-creates HTML strings per region.** That's fine at this data size, but a larger app would want keyed DOM diffing, or a small framework once the UI grows further.


---

# v2.1 review: 65,000 trades later

A second pass after the archive grew the data 20x. Measured in Chrome; "slow phone" is 4x CPU throttling.

| | v2.0 | v2.1 |
|---|---|---|
| Ready to use, laptop | 0.82 s | 0.55 s |
| Longest freeze while loading, slow phone | 735 ms | 324 ms |
| Memory | 61 MB | 27 MB |
| Third-party requests | Google Fonts, plus proxies as fallback | none |

**Wrong results, fixed**
- The leaderboard's #1 averaged +68,000,000% because of one corrupt Yahoo quote. Quotes under a cent are now ignored.
- Ranking by *average* return let one early NVIDIA buy outweigh everything. Ranking is now by median, needs 10+ buys, and shows how many stocks they span.
- "Sort by return" and the CSV's return column only covered rows already viewed. Every trade is now priced up front.
- Two members carried the wrong party from the source data. The official roster now wins.
- Trades were labelled "filings". One filing can hold many trades.

**Reliability**
- The daily job reported success even when trades failed to update. It now fails the run.
- Live-data fallbacks went through public proxies that no longer work. Removed, along with the silent switch to sample data: a failed load now says so.
- A Content-Security-Policy blocks any script or connection that isn't ours, and CSV exports are safe to open in spreadsheets.

**Still open**
- `data/` is committed daily, so the repository grows by roughly half a megabyte a day. Fine for years, but the history will eventually need trimming.

---

# v2.2: reasons to come back

- **Official filings.** Every trade links to its House or Senate document. Only house.gov and senate.gov addresses are accepted from the data sources; anything else is dropped.
- **Latest tab.** Trades grouped by filing and ordered by when they became public, with new ones marked since the visitor's last visit.
- **Alerts without a server.** The daily job writes Atom feeds for everyone, each member and each recently traded ticker. They contain no "generated at" time, so a feed only changes when it has something new.
- **Trades table.** Disclosure date replaces a bare day count, and chamber moved under the member's name to make room.

**Limits:** feeds update once a day, and there are no built-in emails or phone notifications, because those need a server that stores people's addresses.

---

# v2.3: finishing pass

**Wrong results, fixed**
- Nearly 1,200 option trades were scored as if they were shares, so buying a put (a bet against a stock) counted as buying it. Options are now labelled and left out of performance and consensus buys.
- A Prudential annuity was listed as the fifth most-traded stock, and priced as an unrelated fund with the same symbol. Annuities, private notes, and bonds filed under a company's stock symbol are now dropped (about 570 rows).
- A member with 63 buys of a single stock ranked as "most consistent". Ranking now needs at least 5 different stocks.
- The same company could appear under two symbols (BRK.B and BRK-B).

**Finish**
- Phones: tables become cards or drop minor columns instead of running off the screen, filters take one row, and the header no longer covers the page title.
- An About page covers sources, coverage, definitions and limits in plain language.
- Link previews, app icons, page titles, a 404 page and a sitemap.
- Browser tests run in CI.

---

# v2.4: what if you'd copied them?

- **What if tab.** Buys each disclosed purchase at the first close after it became public and compares it with the S&P 500 on the same days. The model (`js/core/copycat.js`) is pure and tested against hand-worked numbers. Its prices (`data/history.json`, about 1 MB compressed) load only when the tab is opened.

**Wrong results found while building it, fixed**
- 12,081 House filing dates from before April 2022 were wrong: the volunteer source often gave the trade's own date or the notification date. All 28,669 rows now use the House Clerk's index. This also corrects which older trades count as late.
- Some dead companies' symbols now belong to penny stocks, and a few quotes were corrupt (Paramount at $5.4 million a share). Implausible price series are now rejected.

**Limits:** the total is a sum of dollars, so it depends heavily on a few winners. The tab shows the result without the best stock for that reason. About 13% of purchases can't be priced, mostly companies since bought or delisted, which flatters older records.

---

# v2.5: top 5 buy signals

- One fixed rule (`js/core/signals.js`) picks today's list and is tested on every month since 2015 with only what was public then. The daily job writes both to `data/signals.json`.
- The track record sits next to the list on purpose. About half the picks beat the S&P 500, which is close to chance, and people should see that before acting on it. A variant that ignored sellers tested better, but switching to it after seeing the results would have made the test meaningless.
- It replaces the Consensus buys card, which showed nearly the same thing without subtracting sellers.

---

# v2.6: stock pages, a live record, and fixes

- **Stock pages.** Every ticker opens its price chart with members' trades marked, who trades it, and all its trades.
- **Top 5 rule 2.** Each member's vote is 1 / √(stocks they traded in the window). Set before testing; the test came out about the same as rule 1 (roughly half the picks win), and it no longer depends mostly on one member.
- **Live record.** Each published list is saved in `data/picks.json` and scored only on what happens afterwards.
- **Back button.** Opening a tab, profile or stock page adds a browser history step, so Back returns to where you were instead of leaving the site.
- **Data.** Old symbols follow the company when the name matches too (symbols get reused). A trade reported in more than one filing counts once.
- **Checked and left alone:** repository growth. An early estimate of 630 MB a year was wrong: Git stores daily price changes as small differences, and a ten-day simulation added about 90 KB a day.

# v3.0: a brighter, more interactive site

- **Theme.** Indigo surfaces, a gradient headline panel and colored tiles, in both themes. Text contrast and chart colors were rechecked: buy (green) and sell (red) differ in brightness, so they stay distinguishable for colorblind readers.
- **Explore and Compare tabs**, search suggestions, extra filters, saved views, clickable chart months and a random member button. All of it runs on data the page already had, so nothing new is downloaded.
- **Moving strip.** It has a pause button, pauses on hover and focus, and doesn't move at all for people who ask their device for reduced motion.
- **Found in testing:** selecting an empty month led to a blank screen, and leaving a month forgot the earlier dates. Both fixed. Profiles scored only a member's 25 latest buys while the leaderboard scored all of them, so the same person could show two different results. Both now score every buy.
- **Left out:** photos of members (image rights), emailed alerts (needs an outside service) and splitting `main.js`, which is now the file most in need of it.

# v3.1: fixes from the v3 code review

- **Exports.** Latest, Explore and Compare now export what they show; before, all three saved the top tickers list.
- **Top 5 history.** A list that changed twice in one day only had its first version saved. Every published list is now kept, with the time.
- **Checks before publishing.** The daily job tests fresh data, and the site running on it, before anything goes live. If a check fails, the site keeps the last good data.
- **Still open:** a backup source for new trades. The dataset the archive uses stopped updating in September 2026, so it can't serve as one.

# v4.0: beyond Congress, and the rest of the review

- **Executive branch.** 28,000 trades by the president, the cabinet and other senior officials. Yearly reports are never marked late, because they include kinds of trades with no earlier deadline. The top 5 signals still use Congress only.
- **Official filings.** House PDFs and Senate reports are read directly. Compared with the main source on every filing both had since July 2026, House trades matched 1,718 of 1,762 times (most differences are foreign shares given a different symbol). This fills gaps daily (the first run added 3,046 trades) and takes over if the main source fails. Each run rereads a few known filings first and stops if they no longer match.
- **`main.js` split** from 930 lines into ten small modules, and the three most tangled functions broken up.
- **Style and type checks** run on every push (ESLint, and TypeScript reading the JSDoc in the calculation and data code).
- **Security policy** no longer allows inline styles.
- **Keyboard.** Charts can be read and picked with the arrow keys; shortcuts no longer act behind menus or profiles.
- **Typing the first search letter** takes about a quarter of the time it did on a slow phone.
- **Growth.** Recent trades add about 80 KB (compressed) a year and need no splitting for several years.

# v4.1: proving it

- **Executive trades checked by hand.** 32 random trades (20 of the president's, 12 by others) were compared with the original pages, and 28 rows read off random scanned pages were looked up in the data. All 60 matched on company, side, date and amount.
- **Outage drill.** With the main source switched off and the data wound back to November 20, the backup recovered 3,511 of 3,843 House trades. Nearly all the rest were scanned from paper, 309 of them in one report. Rerun it with `node scripts/build-data.mjs --main-down`.
- **Senate reader.** Many Senate reports leave the ticker box empty and print the symbol in the company name. Reading it there took the nine worst reports from about half to 97% (on 852 trades). With no symbol at all, an exact company-name match is used if it leads to one symbol.
- **Senate site limits.** It refuses visitors who ask too fast, so the job waits two seconds between requests and asks again once, later, for any it was refused.

# v4.2: state and local officials

- **New tab, separate data.** Yearly statements of holdings from Washington State's and San Francisco's open data: 482 officials with at least one stock the site knows. They never mix with trades, signals or rankings.
- **Privacy by construction.** The raw records hold home addresses, phone numbers and relatives' names. Nothing a filer typed is saved: a line counts only if it matches a known stock, and is shown under that stock's own name. Staff and volunteer boards are left out. Tests and the daily data check enforce this.
- **Careful matching.** A symbol must also fit the name beside it, so "CASH" isn't read as Pathward Financial. 4,105 of 6,158 lines matched in Washington and 28 of 78 in San Francisco.
- **Not included:** California. Its disclosure site asks automated tools to stay out.
- **Default order** is by office, not by wealth, because the ranges are too wide to rank people fairly.

# v4.3: the desk

- **`desk/`**: a paper-trading desk in Python after Ryven's article, written from scratch. Nine test files, each run against versions broken on purpose.
- **It reproduces the article's findings**: on pure noise the best of 2,000 rules turns $10,000 into about $27,000, and a planted 15% edge is found 85% of the time with 20 ideas but 28% with 2,000.
- **Desk tab**: the same rules, judge and gate in JavaScript, checked against Python's answers in CI (`tests/fixtures/desk.json`).
- **Not tested here**: a real Alpaca account and a real night run, which need the owner's own sign-ins.
