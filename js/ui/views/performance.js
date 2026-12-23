import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtPct, fmtPts, fmtInt, signClass } from "../../lib/format.js";
import { RULES } from "../../config.js";

export function renderPerformance({ lb, sort, buysInScope }) {
  const running = lb.status === "running";
  const done = lb.status === "done";
  const pct = lb.total ? Math.round((lb.done / lb.total) * 100) : 0;

  const hero = html`<section class="card perf-hero" aria-labelledby="perf-title">
    <div>
      <h2 id="perf-title">Who's beating the S&amp;P 500?</h2>
      <p>For each member, every purchase in the current filters is measured from the trade date to the latest close and compared with SPY over the same stretch.</p>
      <ul>
        <li>Every buy counts equally, whatever its size.</li>
        <li>Buys of companies that have since been acquired or delisted usually can't be priced, which flatters older records.</li>
        <li>Later sales are ignored, so this ranks stock-picking, not portfolio returns.</li>
        <li>Members need at least ${RULES.leaderboardMinBuys} priced buys to be ranked.</li>
      </ul>
    </div>
    <div class="perf-controls">
      <div class="perf-controls__row"><span>Tickers to price</span>
        <div class="segmented" role="group" aria-label="Number of tickers to price">
          ${[100, 500, 0].map((n) => html`<button type="button" class="segmented__btn" data-action="set-lb-cap" data-value="${n}" aria-pressed="${lb.cap === n ? "true" : "false"}" ${running ? "disabled" : ""}>${n || "All"}</button>`)}
        </div>
      </div>
      <div class="perf-controls__row"><span>Purchases in view</span><strong class="tabular">${fmtInt(buysInScope)}</strong></div>
      <button type="button" class="btn btn--primary" data-action="build-leaderboard" ${running || !buysInScope ? "disabled" : ""}>
        ${icon(done ? "refresh" : "play", { size: 15 })}${running ? "Pricing…" : done ? "Rebuild leaderboard" : "Build leaderboard"}
      </button>
      ${running ? html`<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>` : ""}
      <div class="perf-status ${lb.status === "error" ? "is-neg" : ""}" role="status">${lb.note || "The most-bought tickers are priced first. Results update if you change filters and rebuild."}</div>
    </div>
  </section>`;

  if (!done) return html`${hero}`;

  const rows = lb.rows;
  const best = rows[0];
  const beat = rows.filter((r) => r.n >= 5).sort((a, b) => b.beatRate - a.beatRate)[0];
  const share = rows.length ? rows.filter((r) => r.excess > 0).length / rows.length : 0;

  const columns = [
    { key: "rank", label: "#", num: true, render: (r) => html`<span class="rank">${r.rank}</span>` },
    { key: "member", label: "Member", render: (r) => html`<span class="cell-row">${C.member(r.member)}${C.party(r.party)}</span>` },
    { key: "chamber", label: "Chamber", render: (r) => html`<span class="is-muted">${r.chamber}</span>` },
    { key: "n", label: "Priced buys", num: true, render: (r) => fmtInt(r.n) },
    { key: "avgRet", label: "Avg return", num: true, render: (r) => html`<span class="${signClass(r.avgRet)}">${fmtPct(r.avgRet)}</span>` },
    { key: "avgBench", label: "S&P same periods", num: true, render: (r) => html`<span class="is-muted">${fmtPct(r.avgBench)}</span>` },
    { key: "excess", label: "Excess", num: true, render: (r) => html`<strong class="${signClass(r.excess)}">${fmtPts(r.excess)}</strong>` },
    { key: "beatRate", label: "Beat rate", num: true, title: "Share of buys that outperformed SPY", render: (r) => `${Math.round(r.beatRate * 100)}%` }
  ];

  return html`${hero}
    <div class="podium" style="margin-top:16px">
      ${C.kpi({ label: "Top performer", iconName: "trophy", value: best ? best.member : "—", sub: best ? `${fmtPts(best.excess)} vs S&P over ${best.n} buys` : "" })}
      ${C.kpi({ label: "Most consistent", iconName: "check", value: beat ? beat.member : "—", sub: beat ? `${Math.round(beat.beatRate * 100)}% of ${beat.n} buys beat the S&P` : "Needs a member with 5+ priced buys" })}
      ${C.kpi({ label: "Beating the market", iconName: "users", value: rows.length ? `${Math.round(share * 100)}%` : "—", sub: `of ${fmtInt(rows.length)} ranked members` })}
    </div>
    <section class="card" aria-labelledby="lb-title">
      <div class="card__head"><div><h2 class="card__title" id="lb-title">${icon("trophy", { size: 15 })}Leaderboard</h2><p class="card__sub">${lb.note}</p></div>
        <div class="card__actions"><button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button></div></div>
      <div class="card__body--flush">${C.table({ columns, rows, sort, sortAction: "sort-lb", caption: "Member performance leaderboard",
        emptyState: C.empty({ iconName: "trophy", title: "No one has enough priced buys", text: "Price more tickers or widen the filters." }) })}</div>
    </section>`;
}
