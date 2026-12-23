// The stock page: price chart with members' trades marked on it, who trades it, and every trade.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { stockChart } from "../charts.js";
import { fmtDate, fmtInt, fmtMoney, fmtPct, plural, signClass } from "../../lib/format.js";
import { yahooUrl } from "../../data/prices.js";
import { tickerFeed } from "../../core/feeds.js";
import { UI } from "../../config.js";

const RANGES = [["1y", "1 year"], ["3y", "3 years"], ["all", "All"]];

export function renderStock({ ticker, company, rows, summary, members, quote, timeline, chartStatus, range, width, watched, hasFeed, signalRank, perfFor }) {
  const shown = rows.slice(0, UI.profileTradeRows);
  const chart = chartStatus === "loading" ? html`<span class="skel" style="height:260px"></span>`
    : !timeline ? C.empty({ iconName: "chart", title: chartStatus === "error" ? "Prices didn't load" : "No chart for this one", text: chartStatus === "error" ? "Try refreshing." : range === "all" ? "It may have been bought, delisted or never listed in the US." : "Try a longer range.", small: true })
    : html`<div class="chart-wrap" id="stockChart">${stockChart(timeline, { width })}</div>
      <div class="legend whatif__legend"><span class="legend__item"><span class="key key--you"></span>Price</span><span class="legend__item"><span class="tri tri--buy"></span>Members bought</span><span class="legend__item"><span class="tri tri--sell"></span>Members sold</span></div>
      <p class="stock__note">Bigger marks mean more trades around that time. Prices are adjusted for splits and dividends, so old ones look lower than they were. Options aren't marked.</p>`;

  return html`<div class="drawer__stock">
    <div class="drawer__head">
      <div style="min-width:0">
        <h2 class="drawer__title" id="drawer-title">${ticker}</h2>
        <div class="drawer__meta"><span>${company || "Unknown company"}</span>${signalRank ? html`<span class="flag flag--new">#${signalRank} buy signal</span>` : ""}</div>
        ${quote ? html`<div class="stock__price"><strong>$${quote.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong><span class="${signClass(quote.changePct)}">${fmtPct(quote.changePct)} in a month</span></div>` : ""}
      </div>
      <div class="drawer__actions">
        <button type="button" class="btn btn--sm" data-action="toggle-watch" data-ticker="${ticker}" aria-pressed="${watched ? "true" : "false"}">${icon("star", { size: 13 })}${watched ? "Watching" : "Watch"}</button>
        ${hasFeed ? html`<button type="button" class="btn btn--sm" data-action="copy-feed" data-value="${tickerFeed(ticker)}" title="Copy a feed link for ${ticker}">${icon("bell", { size: 13 })}Alerts</button>` : ""}
        <a class="btn btn--sm" href="${yahooUrl(ticker)}" target="_blank" rel="noopener noreferrer">Yahoo ${icon("external", { size: 12 })}</a>
      </div>
      <button type="button" class="icon-btn drawer__close" data-action="close-drawer" aria-label="Close stock page">${icon("x", { size: 18 })}</button>
    </div>
    <div class="drawer__body">
      ${!rows.length ? C.empty({ iconName: "list", title: `No member has disclosed a trade in ${ticker}` }) : html`
      <div class="kpis">
        ${C.kpi({ label: "Members", value: fmtInt(members.length), sub: `${fmtInt(members.filter((m) => m.buys).length)} bought · ${fmtInt(members.filter((m) => m.sells).length)} sold` })}
        ${C.kpi({ label: "Trades", value: fmtInt(summary.count), sub: `${fmtInt(summary.buys)} buys · ${fmtInt(summary.sells)} sells` })}
        ${C.kpi({ label: "Est. volume", value: fmtMoney(summary.volume), sub: `${fmtMoney(summary.buyVol)} bought`,
          meter: summary.volume ? [{ share: summary.buyVol / summary.volume, color: "var(--buy)" }, { share: summary.sellVol / summary.volume, color: "var(--sell)" }] : null })}
      </div>
      <section class="card" aria-labelledby="stock-chart">
        <div class="card__head"><h3 class="card__title" id="stock-chart">${icon("chart", { size: 15 })}Price and trades</h3>
          <div class="segmented" role="group" aria-label="Chart range">${RANGES.map(([id, label]) => html`<button type="button" class="segmented__btn" data-action="set-stock-range" data-value="${id}" aria-pressed="${range === id ? "true" : "false"}">${label}</button>`)}</div></div>
        <div class="card__body">${chart}</div>
      </section>
      <section class="drawer__section"><h3>${icon("users", { size: 13 })}Who trades it${members.length > 10 ? ` · top 10 of ${fmtInt(members.length)} by volume` : ""}</h3>
        <div class="card">${C.table({ caption: `Members trading ${ticker}`, rows: members.slice(0, 10), layout: "compact", columns: [
          { key: "member", label: "Member", render: (m) => html`<span class="cell-row">${C.member(m.member)}${C.party(m.party)}</span>` },
          { key: "trades", label: "Buys / Sells", num: true, render: (m) => html`<span class="t-buy">${m.buys}</span> <span class="is-muted">/</span> <span class="t-sell">${m.sells}</span>` },
          { key: "bought", label: "Bought", num: true, render: (m) => fmtMoney(m.bought) },
          { key: "sold", label: "Sold", num: true, render: (m) => fmtMoney(m.sold) },
          { key: "last", label: "Last trade", num: true, render: (m) => html`<span class="is-muted">${fmtDate(m.last)}</span>` }
        ] })}</div></section>
      <section class="drawer__section">
        <h3>${icon("list", { size: 13 })}Trades${rows.length > shown.length ? ` · latest ${shown.length} of ${fmtInt(rows.length)}` : ""}</h3>
        <div class="card">${C.table({ caption: `Trades in ${ticker}`, rows: shown, layout: "cards", columns: [
          { key: "date", label: "Traded", render: (r) => fmtDate(r.date) },
          { key: "member", label: "Member", render: (r) => html`<span class="cell-row">${C.member(r.member)}${C.party(r.party)}</span>` },
          { key: "type", label: "Type", render: (r) => html`<span class="cell-row">${C.side(r.type)}${C.option(r)}${C.overlap(r)}</span>` },
          { key: "amount", label: "Amount", num: true, render: (r) => fmtMoney(r.amount) },
          { key: "filed", label: "Disclosed", render: (r) => html`<span class="cell-row">${C.disclosed(r)}${C.filingLink(r)}</span>` },
          { key: "perf", label: "Since trade", num: true, render: (r) => C.perf(perfFor(r), r.type) }
        ] })}
        ${rows.length > shown.length ? html`<div class="card__foot card__foot--center"><button type="button" class="btn btn--ghost btn--sm" data-action="stock-trades" data-ticker="${ticker}">See all ${plural(rows.length, "trade")} in the Trades tab</button></div>` : ""}</div>
      </section>`}
    </div></div>`;
}
