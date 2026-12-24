import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtPct, fmtPts, fmtInt, plural, signClass } from "../../lib/format.js";
import { RULES, UI } from "../../config.js";

export function renderPerformance({ rows, sorted, sort, buys, options, priced, status, showAll }) {
  const hero = html`<section class="card perf-hero" aria-labelledby="perf-title">
    <div>
      <h2 id="perf-title">Who's beating the S&amp;P 500?</h2>
      <p>Every purchase in the current filters, measured from the trade date to the latest close against SPY over the same days. People are ranked by their typical (median) buy.</p>
    </div>
    <ul>
      <li>Every buy counts equally, whatever its size, and later sales are ignored. This ranks stock-picking, not portfolios.</li>
      <li>Older buys have had longer to move, so use a date range for a fairer comparison.</li>
      <li>Most acquired or delisted companies can't be priced, which flatters older records.</li>
    </ul>
  </section>`;

  if (status === "loading") return html`${hero}<section class="card" data-css="margin-top:16px">${C.table({ columns: Array.from({ length: 9 }, () => ({ label: "" })), rows: [], loading: true })}</section>`;
  if (status === "error") return html`${hero}<section class="card" data-css="margin-top:16px">${C.empty({ iconName: "alert", title: "Prices aren't available", text: "Performance needs price data, which didn't load. Try refreshing." })}</section>`;

  const note = `${plural(rows.length, "person", "people")} with at least ${RULES.leaderboardMinBuys} priced buys in ${RULES.leaderboardMinStocks} or more stocks. ${fmtInt(priced)} of ${fmtInt(buys)} buys could be priced${options ? `; ${plural(options, "option trade")} left out` : ""}.`;
  const shown = showAll ? sorted : sorted.slice(0, UI.leaderboardRows);
  const best = rows[0];
  const beat = rows.slice().sort((a, b) => b.beatRate - a.beatRate)[0];
  const share = rows.length ? rows.filter((r) => r.excess > 0).length / rows.length : 0;

  const columns = [
    { key: "rank", label: "#", num: true, render: (r) => html`<span class="rank">${r.rank}</span>` },
    { key: "member", label: "Name", render: (r) => html`<span class="cell-row">${C.member(r.member)}${C.party(r.party)}</span>` },
    { key: "chamber", label: "Group", render: (r) => html`<span class="is-muted">${r.chamber}</span>` },
    { key: "n", label: "Priced buys", num: true, render: (r) => fmtInt(r.n) },
    { key: "stocks", label: "Stocks", num: true, title: "How many different stocks those buys were in. A record built on one or two stocks says little about skill.", render: (r) => html`<span class="is-muted">${fmtInt(r.stocks)}</span>` },
    { key: "ret", label: "Typical return", num: true, render: (r) => html`<span class="${signClass(r.ret)}">${fmtPct(r.ret)}</span>` },
    { key: "bench", label: "S&P same periods", num: true, render: (r) => html`<span class="is-muted">${fmtPct(r.bench)}</span>` },
    { key: "excess", label: "Typical excess", num: true, title: "Median of (stock return minus S&P return). Each column is its own median, so the other two won't subtract to exactly this.", render: (r) => html`<strong class="${signClass(r.excess)}">${fmtPts(r.excess)}</strong>` },
    { key: "beatRate", label: "Beat rate", num: true, title: "Share of buys that outperformed SPY", render: (r) => `${Math.round(r.beatRate * 100)}%` }
  ];

  return html`${hero}
    <div class="podium" data-css="margin-top:16px">
      ${C.kpi({ label: "Top performer", iconName: "trophy", value: best ? best.member : "—", sub: best ? `${fmtPts(best.excess)} vs S&P, ${best.n} buys in ${plural(best.stocks, "stock")}` : "" })}
      ${C.kpi({ label: "Most consistent", iconName: "check", value: beat ? beat.member : "—", sub: beat ? `${Math.round(beat.beatRate * 100)}% of ${beat.n} buys beat it · ${plural(beat.stocks, "stock")}` : "" })}
      ${C.kpi({ label: "Beating the market", iconName: "users", value: rows.length ? `${Math.round(share * 100)}%` : "—", sub: `of ${fmtInt(rows.length)} ranked people` })}
    </div>
    <section class="card" aria-labelledby="lb-title">
      <div class="card__head"><div><h2 class="card__title" id="lb-title">${icon("trophy", { size: 15 })}Leaderboard</h2><p class="card__sub">${note}</p></div>
        <div class="card__actions"><button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button></div></div>
      <div class="card__body--flush">${C.table({ columns, rows: shown, sort, sortAction: "sort-lb", caption: "Performance leaderboard", layout: "compact",
        emptyState: C.empty({ iconName: "trophy", title: "No one has enough priced buys", text: "Widen the filters or date range." }) })}</div>
      ${sorted.length > UI.leaderboardRows ? html`<div class="card__foot card__foot--center"><button type="button" class="btn btn--ghost btn--sm" data-action="toggle-leaderboard" aria-expanded="${showAll ? "true" : "false"}">${showAll ? "Show fewer" : `Show all ${fmtInt(sorted.length)} people`}</button></div>` : ""}
    </section>`;
}
