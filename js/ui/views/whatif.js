// "What if": the result of copying disclosed purchases, against the S&P 500.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { valueChart, valueTable } from "../charts.js";
import { fmtDate, fmtInt, fmtPct, fmtPts, fmtUSD, msToISO, plural, signClass, DAY_MS } from "../../lib/format.js";
import { RULES, STAKES, UI } from "../../config.js";

const day = (n) => msToISO(n * DAY_MS);

function controls({ who, stake, exit, members }) {
  return html`<section class="card whatif" aria-labelledby="wi-title">
    <h2 id="wi-title">What if you'd copied them?</h2>
    <p>Buy what they buy at the first market close after each trade is disclosed, and compare it with putting the same money into the S&amp;P 500 on the same days.</p>
    <div class="whatif__controls">
      <label class="whatif__field"><span>Copy</span>
        <span class="whatif__who"><input class="input" id="whoInput" list="whoList" value="${who}" placeholder="Everyone (type a name)" autocomplete="off" spellcheck="false" data-change="copy-who">
        ${who ? html`<button type="button" class="icon-btn" data-action="copy-everyone" aria-label="Copy everyone instead">${icon("x", { size: 15 })}</button>` : ""}</span>
        <datalist id="whoList">${members.map((m) => html`<option value="${m}"></option>`)}</datalist></label>
      <div class="whatif__field" role="group" aria-label="Amount per trade"><span>Amount per trade</span>
        <span class="segmented">${STAKES.map((v) => html`<button type="button" class="segmented__btn" data-action="set-stake" data-value="${v}" aria-pressed="${stake === v ? "true" : "false"}">${fmtUSD(v)}</button>`)}</span></div>
      <div class="whatif__field" role="group" aria-label="When to sell"><span>Sell</span>
        <span class="segmented"><button type="button" class="segmented__btn" data-action="set-exit" data-value="" aria-pressed="${exit ? "false" : "true"}">Never</button><button type="button" class="segmented__btn" data-action="set-exit" data-value="1" aria-pressed="${exit ? "true" : "false"}">When they do</button></span></div>
    </div>
  </section>`;
}

function kpis(t, stake) {
  const wait = t.value - t.same;
  const rate = (v) => fmtPct(v / t.invested - 1);
  return html`<div class="kpis">
    ${C.kpi({ label: "You'd have", iconName: "trend", value: fmtUSD(t.value), sub: `${rate(t.value)} on ${fmtUSD(t.invested)}` })}
    ${C.kpi({ label: "In the S&P 500", iconName: "chart", value: fmtUSD(t.bench), sub: `${rate(t.bench)}, same money and days` })}
    ${C.kpi({ label: "Difference", iconName: "scale", value: fmtUSD(t.edge, { sign: true }), tone: t.edge >= 0 ? "is-pos" : "is-neg", sub: `${Math.round((t.wins / t.n) * 100)}% of picks beat the S&P` })}
    ${C.kpi({ label: "With no delay", iconName: "clock", value: fmtUSD(t.same), sub: Math.abs(wait) < stake * 0.005 ? "Waiting made no difference" : `Waiting ${wait < 0 ? "cost" : "gained"} you ${fmtUSD(Math.abs(wait))}` })}
    ${C.kpi({ label: "Best stock", iconName: "trophy", value: t.best.ticker, sub: t.stocks > 1 ? `Without it: ${fmtUSD(t.edgeWithoutBest, { sign: true })} vs S&P` : "The only stock copied" })}
  </div>`;
}

function chartCard({ timeline, width, mode, who }) {
  return html`<section class="card" aria-labelledby="wi-chart">
    <div class="card__head"><div><h3 class="card__title" id="wi-chart">${icon("chart", { size: 15 })}Value over time</h3><p class="card__sub">${who || "Everyone in view"}, month by month</p></div>
      <div class="card__actions"><button type="button" class="icon-btn" data-action="toggle-chart-mode" aria-pressed="${mode === "table" ? "true" : "false"}" aria-label="Show as table" title="Show as table">${icon("table", { size: 15 })}</button></div></div>
    <div class="card__body">
      ${mode === "table" ? valueTable(timeline) : html`<div class="chart-wrap" id="valueChart">${valueChart(timeline, { width })}</div>`}
      <div class="legend whatif__legend"><span class="legend__item"><span class="key key--you"></span>Copied trades</span><span class="legend__item"><span class="key key--spy"></span>S&amp;P 500</span><span class="legend__item"><span class="key key--in"></span>Money put in</span></div>
    </div>
  </section>`;
}

const exportBtn = html`<div class="card__actions"><button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button></div>`;
const more = (total, all, action, noun) => total > (action === "toggle-picks" ? UI.copyPickRows : UI.leaderboardRows)
  ? html`<div class="card__foot card__foot--center"><button type="button" class="btn btn--ghost btn--sm" data-action="${action}" aria-expanded="${all ? "true" : "false"}">${all ? "Show fewer" : `Show all ${fmtInt(total)} ${noun}`}</button></div>` : "";

function picksCard({ picks, sort, all, stake, who }) {
  const columns = [
    { key: "ticker", label: "Stock", render: (l) => html`<span class="cell-stack"><span>${C.ticker(l.row.ticker)}</span></span>` },
    { key: "company", label: "Company", sortable: false, render: (l) => html`<span class="asset" title="${l.row.company}">${l.row.company || "—"}</span>` },
    { key: "filed", label: "Disclosed", render: (l) => html`<span class="cell-row">${C.disclosed(l.row)}${C.filingLink(l.row)}</span>` },
    { key: "day", label: "You buy", title: "First market close after it was disclosed. Prices are adjusted for splits and dividends.", render: (l) => fmtDate(day(l.day)) },
    { key: "end", label: "You sell", render: (l) => (l.open ? html`<span class="is-muted">Still held</span>` : fmtDate(day(l.end))) },
    { key: "gain", label: "Stock return", num: true, render: (l) => html`<span class="${signClass(l.ret)}">${fmtPct(l.ret)}</span>` },
    { key: "bench", label: "S&P return", num: true, render: (l) => html`<span class="is-muted">${fmtPct(l.bench)}</span>` },
    { key: "worth", label: `${fmtUSD(stake)} became`, num: true, render: (l) => html`<strong>${fmtUSD(stake * (1 + l.ret))}</strong>` }
  ];
  return html`<section class="card" aria-labelledby="wi-picks">
    <div class="card__head"><div><h3 class="card__title" id="wi-picks">${icon("list", { size: 15 })}Every trade you'd have copied</h3><p class="card__sub">${plural(picks.length, "purchase")} by ${who}</p></div>${exportBtn}</div>
    <div class="card__body--flush">${C.table({ columns, rows: all ? picks : picks.slice(0, UI.copyPickRows), sort, sortAction: "sort-picks", caption: `Trades copied from ${who}`, layout: "compact" })}</div>
    ${more(picks.length, all, "toggle-picks", "trades")}
  </section>`;
}

function rankingCard({ ranking, ranked, sort, all, who }) {
  const ahead = ranking.filter((r) => r.excess > 0).length;
  const lucky = ranking.filter((r) => r.excess > 0 && r.without <= 0).length;
  const columns = [
    { key: "rank", label: "#", num: true, render: (r) => html`<span class="rank">${r.rank}</span>` },
    { key: "member", label: "Member", render: (r) => html`<span class="cell-row"><button type="button" class="member" data-action="copy-member" data-member="${r.member}" title="Copy ${r.member}">${r.member}</button>${C.party(r.party)}</span>` },
    { key: "n", label: "Trades", num: true, render: (r) => fmtInt(r.n) },
    { key: "stocks", label: "Stocks", num: true, render: (r) => html`<span class="is-muted">${fmtInt(r.stocks)}</span>` },
    { key: "ret", label: "Your return", num: true, render: (r) => html`<span class="${signClass(r.ret)}">${fmtPct(r.ret)}</span>` },
    { key: "bench", label: "S&P 500", num: true, render: (r) => html`<span class="is-muted">${fmtPct(r.bench)}</span>` },
    { key: "excess", label: "Difference", num: true, render: (r) => html`<strong class="${signClass(r.excess)}">${fmtPts(r.excess)}</strong>` },
    { key: "best", label: "Best stock", render: (r) => C.ticker(r.best) },
    { key: "without", label: "Without it", num: true, title: "The difference if you'd missed their best stock", render: (r) => html`<span class="${signClass(r.without)}">${fmtPts(r.without)}</span>` }
  ];
  const note = ranking.length
    ? `Copying ${fmtInt(ahead)} of ${plural(ranking.length, "person", "people")} would have beaten the S&P 500${lucky ? `. For ${fmtInt(lucky)} of those, one stock made all the difference` : ""}. Select a name to see their trades.`
    : `People need ${RULES.leaderboardMinBuys} or more trades in at least ${RULES.leaderboardMinStocks} stocks.`;
  return html`<section class="card" aria-labelledby="wi-rank">
    <div class="card__head"><div><h3 class="card__title" id="wi-rank">${icon("trophy", { size: 15 })}Who was worth copying?</h3><p class="card__sub">${note}</p></div>${who ? "" : exportBtn}</div>
    <div class="card__body--flush">${C.table({ columns, rows: all ? ranked : ranked.slice(0, UI.leaderboardRows), sort, sortAction: "sort-copy", caption: "People ranked by the result of copying them", layout: "compact",
      emptyState: C.empty({ iconName: "trophy", title: "No one has enough trades to rank", text: "Widen the filters or date range." }) })}</div>
    ${more(ranked.length, all, "toggle-copy-ranking", "people")}
  </section>`;
}

function assumptions({ undated, unpriced, tooNew, alreadySold }, exit) {
  return html`<section class="card whatif__notes" aria-labelledby="wi-notes"><h3 id="wi-notes">How this is worked out</h3><ul>
    <li>Every purchase gets the same amount, whatever they spent. If one filing lists the same stock several times, you buy it once. Options are left out.</li>
    <li>No taxes, fees or price slippage. Dividends are included.</li>
    ${exit ? html`<li>You sell everything at the first close after they disclose selling any of that stock, and the cash then sits idle on both sides. ${alreadySold ? `${plural(alreadySold, "purchase")} left out, because the sale was already public or came out at the same time.` : ""}</li>` : html`<li>You never sell, even if they did. Older trades have had much longer to grow, so use a date range to compare fairly.</li>`}
    ${unpriced ? html`<li>${plural(unpriced, "purchase")} left out for lack of prices, mostly companies since bought or delisted. That makes older results look better than they were.</li>` : ""}
    ${undated ? html`<li>${plural(undated, "older House purchase")} left out because the date they became public isn't known.</li>` : ""}
    ${tooNew ? html`<li>${plural(tooNew, "purchase")} disclosed too recently to have a price yet.</li>` : ""}
    <li>This is what happened, not what will. It isn't investment advice.</li>
  </ul></section>`;
}

export function renderWhatIf({ status, who, totals, ...p }) {
  const head = controls({ who, ...p });
  if (status === "error") return html`${head}<section class="card">${C.empty({ iconName: "alert", title: "Prices aren't available", text: "This needs price data, which didn't load. Try refreshing." })}</section>`;
  if (status !== "ready") return html`${head}<div class="kpis">${Array.from({ length: 5 }, () => html`<div class="card kpi"><span class="skel" data-css="width:60%;height:12px"></span><span class="skel" data-css="width:45%;height:24px;margin-top:10px"></span></div>`)}</div><section class="card"><div class="card__body"><span class="skel" data-css="width:100%;height:260px"></span></div></section>`;
  if (!totals.n) return html`${head}<section class="card">${C.empty({ iconName: "trend", title: who ? `No purchases by ${who} to copy` : "No purchases to copy", text: "Check the name, or loosen the filters above." })}</section>`;
  return html`${head}${kpis(totals, p.stake)}
    <div class="stack">${chartCard({ who, ...p })}
      ${who ? picksCard({ who, picks: p.picks, sort: p.pickSort, all: p.picksAll, stake: p.stake }) : ""}
      ${rankingCard({ who, ranking: p.ranking, ranked: p.ranked, sort: p.rankSort, all: p.rankAll })}
      ${assumptions(p.skipped, p.exit)}</div>`;
}
