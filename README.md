# Congressional Stock Tracker

Every stock trade disclosed by members of the U.S. House and Senate, with **late filings**, **committee overlap** and **performance against the S&P 500**. A fast, accessible, dependency-free web app that runs anywhere you can host static files.

**Live site:** https://leop89.github.io/Stock-Tracker/

![Overview, dark theme](docs/screenshots/overview-dark.png)

<table>
  <tr>
    <td><img src="docs/screenshots/profile-light.png" alt="Member profile drawer, light theme"></td>
    <td><img src="docs/screenshots/performance-dark.png" alt="Performance leaderboard, dark theme"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/trades-dark.png" alt="Trades explorer"></td>
    <td><img src="docs/screenshots/filters-light.png" alt="Date-range menu"></td>
  </tr>
</table>

> Screenshots show the built-in **sample data**, which uses fictional members. Live data replaces it automatically.

## Features

- **Overview:** KPIs, monthly buy/sell activity (chart or table), buy and sell volume by party, consensus buys (tickers several members bought in the same window) and the 20 most-traded tickers.
- **Trades explorer:** every filing, sortable and paginated. Filter by buys or sells, or show only unusually large trades. Each row shows filing delay, committee overlap, return since the trade and trade-size score.
- **Performance:** a leaderboard of whose purchases beat SPY over the same holding periods, with beat rates.
- **Member profiles:** committees, filing behavior, top tickers, yearly activity and recent trades with returns. They open in a drawer and can be deep-linked.
- **Filters:** chamber, party, date range (presets or custom), watchlist, late filings, committee overlap, ticker and free-text search, with live counts on every toggle.
- **Shareable state:** every view is a URL. `#tab=trades&chamber=senate&late=1&member=…` restores the exact screen.
- **Ticker hover cards** with price, 1-month sparkline and filing stats. Click a ticker to filter by it.
- **CSV export** of whatever you're looking at.
- **Light and dark themes** that follow the OS by default.
- **Keyboard:** <kbd>/</kbd> search, <kbd>1</kbd>–<kbd>3</kbd> tabs, <kbd>Esc</kbd> close, <kbd>?</kbd> shortcuts. Menus and tabs follow WAI-ARIA patterns.

## How the data works

```
            ┌──────────────── GitHub Action (daily, 11:17 UTC) ────────────────┐
            │ scripts/build-data.mjs                                           │
 Capitol Trades API ──► normalize ──► data/trades.json                         │
 congress-legislators ─► compact  ──► data/roster.json   (party + committees)  │
 Yahoo Finance ───────► parse    ──► data/prices/*.json  (all tickers + SPY)   │
            └───────────────────────────────────────────────────────────────────┘
                                         │ committed to the repo
                                         ▼
 Browser ── same-origin JSON first ──► live API via CORS proxies ──► Wayback archive ──► local cache ──► sample data
```

The browser and the job share the same normalizers (`js/data/normalize.js`, `js/data/roster.js`), so the snapshot and the live fallback can't drift. If a source fails, the job keeps the previous snapshot rather than publishing an empty one.

**Definitions**
- *Amount* is the midpoint of the disclosed range (for example, $1,001–$15,000 becomes $8,000).
- *Late* means disclosed more than 45 days after the trade (the STOCK Act limit).
- *Committee overlap* fires when a ticker's industry falls in an area one of the member's **current** committees oversees. It's a heuristic lead, not evidence of wrongdoing.
- *Size score* is a z-score of log(amount) across all filings. Logs are used because disclosed amounts are bucketed and heavy-tailed.
- *Performance* runs from the trade date's close to the latest close, compared with SPY over the same period. For sales, the edge is SPY minus the stock.

## Architecture

No framework and no build step: native ES modules, about 3,900 lines including CSS.

```
index.html            static shell (header, filter bar, tabs, drawer)
css/tokens.css        design tokens: light + dark themes, validated chart colors
css/app.css           components and views
js/
  config.js           every endpoint, rule and tunable in one place
  main.js             controller: store, selectors, render loop, actions, URL sync
  lib/                html (escape-by-default templates), store, format, net
  data/               sources (loading tiers), normalize, roster, prices, areas, demo
  core/               analytics + filters: pure functions, fully unit-tested
  ui/                 icons, components, menus, overlays, charts, views/*
scripts/build-data.mjs  the scheduled data job
tests/                node --test unit tests (35)
```

Design decisions worth knowing:

- **Escape-by-default templating** (`js/lib/html.js`). Every interpolation is escaped unless it's a nested template or explicitly `raw()`, so third-party data can't inject markup.
- **One store, pure views.** Views are functions of state. A tiny `patch()` re-renders only regions whose markup changed and restores keyboard focus.
- **Memoized selectors** keyed on input identity, so filtering 25k rows only happens when the filters actually change.
- **Data held outside the store:** large arrays live in module scope, and the store tracks a version counter.

## Running locally

Any static server works. ES modules don't load from `file://`.

```bash
python3 -m http.server 8080     # then open http://localhost:8080
npm test                        # 35 unit tests, Node 20+
node scripts/build-data.mjs     # refresh data/ yourself (needs network)
```

## Deploying

1. **Settings → Pages →** Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)`.
2. **Actions:** the *Refresh data* workflow runs daily and on pushes that touch the data code. Run it once from the Actions tab to populate `data/` straight away.

## Quality checks

- 35 unit tests (`npm test`) run in CI on every push.
- An automated accessibility audit (axe-core) shows zero violations across overview, trades, profile and performance, in both themes.
- Text contrast is at least 4.5:1 throughout, and the buy/sell chart colors were validated for colorblind separation in both themes.
- Manually tested at 1440px and 390px with keyboard-only navigation.

See [docs/REVIEW.md](docs/REVIEW.md) for a design and engineering review of the previous version and what changed.

## Limitations

- Capitol Trades' API and Yahoo's chart endpoint are unofficial and can change or rate-limit without notice. The snapshot plus fallbacks soften this, but a production product would license a feed or parse the official filings.
- Committee and party data cover **current** members. Former members show no committees.
- Disclosures can lag trades by up to 45 days and sometimes contain errors. Verify anything important against the [House](https://disclosures-clerk.house.gov/FinancialDisclosure) and [Senate](https://efdsearch.senate.gov/search/) filings.

**Not investment advice.** For research and education only.

## License

MIT
