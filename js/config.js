// All tunable numbers and endpoints in one place.

export const APP_VERSION = "4.3.0";

export const REPO_URL = "https://github.com/leop89/Stock-Tracker";
export const SITE_URL = "https://leop89.github.io/Stock-Tracker/";

export const ENDPOINTS = {
  // Snapshots written by .github/workflows/refresh-data.yml; all the browser ever loads
  trades: "./data/trades.json",
  archive: "./data/archive.json",
  executive: "./data/executive.json",
  roster: "./data/roster.json",
  prices: "./data/prices.json",
  history: "./data/history.json",
  signals: "./data/signals.json",
  holdings: "./data/holdings.json", // state and local officials, loaded when that tab opens
  yahooPage: "https://finance.yahoo.com/quote/",
  congressMember: (slug, bioguide) => `https://www.congress.gov/member/${slug}/${bioguide}`
};

/** Filings before this date come from the archive; from it on, from Capitol Trades. */
export const ARCHIVE_CUTOFF = "2026-07-01";

/** Upstream sources. Only the data job (scripts/) talks to these. */
export const UPSTREAM = {
  capitolTrades: "https://bff.capitoltrades.com/trades",
  roster: "https://unitedstates.github.io/congress-legislators/",
  yahooChart: "https://query1.finance.yahoo.com/v8/finance/chart/"
};

export const RULES = {
  /** STOCK Act: periodic transaction report due within 45 days of the trade. */
  lateFilingDays: 45,
  /** Trades at or above this z-score of log(size) count as outliers. */
  outlierZ: 2,
  /** The "Top 5 buy signals" list and its test (core/signals.js). */
  signals: { count: 5, windowDays: 90, minBuyers: 2, maxTradeAgeDays: 60, testFromYear: 2015, holdMonths: [3, 6, 12], mainHold: 6 },
  /** Committee data is current-only, so older trades aren't matched against it. */
  overlapMaxAgeDays: 730,
  leaderboardMinBuys: 10,
  /** Sixty buys of one lucky stock isn't a track record. */
  leaderboardMinStocks: 5,
  benchmark: "SPY"
};

/** Dollars per copied trade offered on the What if tab. */
export const STAKES = [100, 1000, 10000];

export const UI = {
  copyPickRows: 10,
  tradesPageSize: 25,
  latestPageSize: 15,
  latestPreviewRows: 5,
  leaderboardRows: 25,
  localPageSize: 25,
  profileTradeRows: 40,
  chartMinMonths: 12,
  chartMaxMonths: 180,
  hoverDelayMs: 280
};

/** Warn when the daily job hasn't refreshed the data for this long. */
export const STALE_DATA_MS = 3 * 24 * 60 * 60 * 1000;

export const STORAGE = {
  watchlist: "congress_watchlist_v1", // kept from v1 so existing stars survive
  members: "cst.members",
  recent: "cst.recent",   // recent picks from search
  views: "cst.views",     // saved views: [{name, hash}]
  strip: "cst.strip",     // "paused" once the moving strip is stopped
  lastSeen: "cst.lastSeen", // when the newest data this visitor has looked at was built
  theme: "cst.theme"
};
