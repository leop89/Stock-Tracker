# Congressional Stock Tracker

Stock trades by members of the U.S. House and Senate since 2012, with **late filings**, **committee overlap** and **performance against the S&P 500**. Every trade links to its official filing. No framework, no build step, no tracking.

[![CI](https://github.com/leop89/Stock-Tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/leop89/Stock-Tracker/actions/workflows/ci.yml) [![Refresh data](https://github.com/leop89/Stock-Tracker/actions/workflows/refresh-data.yml/badge.svg)](https://github.com/leop89/Stock-Tracker/actions/workflows/refresh-data.yml)

**Live site:** https://leop89.github.io/Stock-Tracker/

![Overview](docs/screenshots/overview.png)

<table>
  <tr>
    <td><img src="docs/screenshots/explore.png" alt="Explore: market map"></td>
    <td><img src="docs/screenshots/compare.png" alt="Compare two members"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/latest.png" alt="Latest: newly disclosed filings"></td>
    <td><img src="docs/screenshots/profile.png" alt="Member profile"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/performance.png" alt="Performance leaderboard"></td>
    <td><img src="docs/screenshots/trades.png" alt="Trades explorer"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/local.png" alt="State and local officials' holdings"></td>
    <td></td>
  </tr>
</table>

## Features

- **Top 5 buy signals:** the stocks members are buying more than selling in the last 90 days of disclosures, with very active traders counting for less. Shown next to a test of the rule since 2015 and a live record of every list published (`data/picks.json`).
- **Stock pages:** select any ticker for its price chart with members' buys and sells marked on it, who trades it, and every trade.
- **Three groups:** the House and Senate since 2012, and the executive branch (the president, cabinet and other senior officials), mostly since 2025.
- **Overview:** KPIs, monthly buy/sell activity (chart or table), buy and sell volume by party and the 20 most-traded tickers. Select a month in the chart to zoom in. A headline panel and moving strip show what stands out in the last 30 days.
- **Explore:** a market map of the 70 most-traded stocks, a state map, industry totals, each party's favorite stocks and the slowest members to disclose. Everything opens a page or sets a filter.
- **Compare:** two members side by side: trades, results, timing, years, industries and the stocks they share.
- **Search:** suggestions for members, stocks, states and industries, with your recent picks.
- **More filters and saved views:** state, industry, committee and trade size; save any screen in your browser.
- **Latest:** newly disclosed filings, newest first, with anything added since your last visit marked. Each one links to the official House or Senate document.
- **Alerts:** Atom feeds for every new trade, for each member and for each recently traded ticker (`feeds/`). Star members and tickers, then copy their links or download the lot as one file for a feed reader.
- **Trades explorer:** every filing, sortable and paginated. Filter by buys or sells, or show only unusually large trades. Each row shows the disclosure date and delay, a link to the official filing, committee overlap, return since the trade and trade-size score.
- **Performance:** a leaderboard of whose purchases beat SPY over the same holding periods, with beat rates.
- **Member profiles:** committees, filing behavior, top tickers, yearly activity and recent trades with returns. They open in a drawer and can be deep-linked.
- **Filters:** chamber, party, date range (presets or custom), watchlist (members and tickers), late filings, committee overlap, ticker and free-text search, with live counts on every toggle.
- **What if:** what you'd have now if you'd copied a member (or everyone) the day after each disclosure, against the same money in the S&P 500. Pick the amount, hold or sell when they do, and see the result without the best stock.
- **State & local:** what officials in Washington State and San Francisco own, from their yearly statements: the most widely owned stocks, who owns each one, and every official's holdings with a link to the original (Washington). Holdings in wide ranges, not trades, so they stay out of everything else on the site.
- **Desk:** a simulator for testing trading ideas on made-up markets, with a judge that allows for luck and a money gate. The full version, for a paper account on your own computer, is in [`desk/`](desk/README.md).
- **Shareable state:** every view is a URL. `#tab=trades&chamber=senate&late=1&member=…` restores the exact screen.
- **Ticker hover cards** with price, 1-month sparkline and filing stats. Click a ticker to filter by it.
- **CSV export** of the tab you're looking at.
- **Light and dark themes** that follow the OS by default.
- **Keyboard:** <kbd>/</kbd> search, <kbd>1</kbd>–<kbd>9</kbd> tabs, <kbd>r</kbd> random member, <kbd>Esc</kbd> close, <kbd>?</kbd> shortcuts. Menus and tabs follow WAI-ARIA patterns.

## How the data works

```
 GitHub Action, daily (scripts/build-data.mjs)
   official filings archive ─► data/archive.json   filed before Jul 2026, back to 2012 (built once)
   Capitol Trades API ───────► data/trades.json    filed Jul 2026 onward
   congress-legislators ─────► data/roster.json    party + committees, current and former members
   Yahoo Finance ────────────► data/prices.json    closes on every trade date + last month
   Washington + San Francisco ► data/holdings.json  yearly statements of state and local officials
 all of the above ─────────► feeds/*.xml         alert feeds, rewritten only when something changes
 Browser ── loads only these files (same origin, no third parties)
```

**Coverage.** A plain-language version is on the [About page](https://leop89.github.io/Stock-Tracker/about.html). `scripts/build-archive.mjs` lists every source and its cutoffs.

| Filed | Senate | House |
|---|---|---|
| 2012-2013 | None | Very few |
| 2014-2019 | Official filings | Partial: accurate rows, roughly half the trades |
| 2020-Mar 2022 | Official filings | House Stock Watcher copy |
| Apr 2022 on | Official filings, plus Capitol Trades for the members and years it covers | Same |

Filings scanned from paper are only captured where Capitol Trades covers them. Each member-month uses whichever source lists more trades, so nothing is counted twice, and amended filings replace the originals. Tickers traded in the last 400 days are repriced daily, the rest about weekly. Many acquired or delisted companies have no price.

The browser and the job share the same normalizers (`js/data/normalize.js`, `js/data/roster.js`), so the snapshot and the live fallback can't drift. If a source fails, the job keeps the previous file, commits whatever did work, and fails the run so GitHub emails the owner. The site shows a warning when its data is more than three days old.

**Definitions**
- *New* means this site first saw the trade after your last visit. The daily job stamps each trade when it first appears; your last visit is remembered only in your browser.
- *Amount* is the midpoint of the disclosed range (for example, $1,001–$15,000 becomes $8,000).
- *Late* means disclosed more than 45 days after the trade (the STOCK Act limit).
- *Committee overlap* fires when a ticker's industry falls in an area one of the member's **current** committees oversees. It's a heuristic lead, not evidence of wrongdoing.
- *Size score* is a z-score of log(amount) across all filings. Logs are used because disclosed amounts are bucketed and heavy-tailed.
- *Options* are labelled as calls or puts and left out of performance and buy signals: a put is a bet against the stock.
- *Performance* runs from the trade date's close to the latest close, compared with SPY over the same period. Members are ranked by their median buy (10 or more priced, in at least 5 stocks), because averages are swamped by a few huge winners. For sales, the edge is SPY minus the stock.

## Architecture

No framework and no build step: native ES modules, about 5,500 lines including CSS.

```
index.html            static shell (header, filter bar, tabs, drawer)
css/tokens.css        design tokens: light + dark themes, validated chart colors
css/app.css           components and views
js/
  config.js           every endpoint, rule and tunable in one place
  main.js             starts the app
  app/                state, selectors, render, actions, events, url, load, download, hover
  lib/                html (escape-by-default templates), store, format, net
  data/               sources, archive (packed files), normalize, roster, prices, areas, demo
  core/               analytics, explore, filters, feeds: pure functions, fully unit-tested
  ui/                 icons, components, menus, overlays, charts, search, motion, views/*
scripts/
  build-data.mjs      the scheduled data job
  official.mjs        reads House PDFs and Senate reports straight from the source
  executive.mjs       executive branch trades, from Open Cabinet's readings of OGE filings
  holdings.mjs        state and local statements; drops everything personal before saving
  build-archive.mjs   the 2012 to mid-2026 archive (built once)
tests/                unit tests, data checks and browser tests
```

Design decisions worth knowing:

- **Escape-by-default templating** (`js/lib/html.js`). Every interpolation is escaped unless it's a nested template or explicitly `raw()`, so third-party data can't inject markup.
- **One store, pure views.** Views are functions of state. A tiny `patch()` re-renders only regions whose markup changed and restores keyboard focus.
- **Memoized selectors** keyed on input identity, so filtering 65k rows only happens when the filters actually change.
- **Data held outside the store:** large arrays live in module scope, and the store tracks a version counter.

## Running locally

Any static server works. ES modules don't load from `file://`.

```bash
python3 -m http.server 8080     # then open http://localhost:8080
npm test                        # unit tests, Node 20+
node scripts/build-data.mjs     # refresh data/ yourself (needs network)
```

## Deploying

1. **Settings → Pages →** Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)`.
2. **Actions:** the *Refresh data* workflow runs daily and on pushes that touch the data code. Run it once from the Actions tab to populate `data/` straight away.

## Quality checks

- 90 unit tests (`npm test`), 6 data checks (`npm run test:data`) and 27 browser tests (`npm run test:browser`) run in CI on every push. The daily job runs the data checks and browser tests on fresh data before publishing it; if any fail, the site keeps the last good data. The browser tests load the real data in Chromium at desktop and phone sizes, and fail on any script error, blocked resource or outside request.
- An automated accessibility audit (axe-core) covers every tab, the profile and stock pages and the menus in both themes. It shows one accepted moderate note: the alerts menu sits outside a page landmark.
- Text contrast is at least 4.5:1 throughout, and the green/red chart colors differ enough in brightness to pass a colorblind separation check in both themes.
- Manually tested at 1440px and 390px with keyboard-only navigation.

See [docs/REVIEW.md](docs/REVIEW.md) for a design and engineering review of the previous version and what changed.

## Limitations

- Capitol Trades' API and Yahoo's chart endpoint are unofficial and can change without notice. If Capitol Trades fails, new trades are read directly from House and Senate filings; prices have no backup. The daily job is the only thing that depends on them; if they break, the site keeps working on its last good data.
- Executive branch trades depend on [Open Cabinet](https://github.com/tbrown034/open-cabinet) (MIT) reading scanned PDFs correctly. Only rows it cross-checked, whose company name matches one symbol, are used. Many officials' reports are released only on written request.
- State and local statements cover Washington State and San Francisco only. About a third of the lines on Washington's can't be matched to a stock, and more in San Francisco; each person's details say how many.
- Committee data covers **current** members only, so overlap is checked only for trades in the last two years.
- The 2012–2026 archive relies on [LuxAlgo/market-trackers-data](https://github.com/LuxAlgo/market-trackers-data) (CC0) parsing the filings correctly.
- Disclosures can lag trades by up to 45 days and sometimes contain errors. Verify anything important against the [House](https://disclosures-clerk.house.gov/FinancialDisclosure) and [Senate](https://efdsearch.senate.gov/search/) filings.

**Not investment advice.** For research and education only.

## License

MIT
