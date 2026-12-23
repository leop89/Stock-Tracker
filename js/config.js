// All tunable numbers and endpoints in one place.

export const APP_VERSION = "2.0.0";

export const ENDPOINTS = {
  // Same-origin snapshots written by .github/workflows/refresh-data.yml
  snapshotTrades: "./data/trades.json",
  snapshotRoster: "./data/roster.json",
  snapshotArchive: "./data/archive.json",
  snapshotPrices: "./data/prices.json",

  capitolTrades: "https://bff.capitoltrades.com/trades",
  waybackHouse:
    "https://web.archive.org/web/20241129040416id_/https://house-stock-watcher-data.s3-us-west-2.amazonaws.com/data/all_transactions.json",
  waybackSenate:
    "https://web.archive.org/web/20230913070422id_/https://senate-stock-watcher-data.s3-us-west-2.amazonaws.com/aggregate/all_transactions.json",
  rosterBases: [
    "https://unitedstates.github.io/congress-legislators/",
    "https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/"
  ],
  yahooChart: "https://query1.finance.yahoo.com/v8/finance/chart/",
  yahooSummary: "https://query1.finance.yahoo.com/v10/finance/quoteSummary/",
  yahooPage: "https://finance.yahoo.com/quote/",
  congressMember: (slug, bioguide) => `https://www.congress.gov/member/${slug}/${bioguide}`
};

/** Filings before this date come from the archive; from it on, from Capitol Trades. */
export const ARCHIVE_CUTOFF = "2026-07-01";

export const PROXIES = [
  { label: "allorigins", build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`, timeout: 15_000 },
  { label: "corsproxy", build: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`, timeout: 12_000 },
  { label: "codetabs", build: (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`, timeout: 12_000 }
];

export const RULES = {
  /** STOCK Act: periodic transaction report due within 45 days of the trade. */
  lateFilingDays: 45,
  /** Trades at or above this z-score of log(size) count as outliers. */
  outlierZ: 2,
  consensusWindowDays: 90,
  consensusMinMembers: 2,
  freshDays: 14,
  /** Committee data is current-only, so older trades aren't matched against it. */
  overlapMaxAgeDays: 730,
  leaderboardMinBuys: 3,
  benchmark: "SPY"
};

export const UI = {
  tradesPageSize: 25,
  profileTradeRows: 40,
  chartMinMonths: 12,
  chartMaxMonths: 180,
  priceConcurrency: 3,
  hoverDelayMs: 280
};

export const STORAGE = {
  trades: "cst.trades.v4",
  roster: "cst.roster.v3",
  watchlist: "congress_watchlist_v1", // kept from v1 so existing stars survive
  theme: "cst.theme",
  notice: "cst.notice.dismissed"
};

export const TTL = {
  tradesCache: 60 * 60 * 1000,
  roster: 24 * 60 * 60 * 1000
};
