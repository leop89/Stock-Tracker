import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtMoney, fmtInt, fmtDate, isoToMs, DAY_MS } from "../../lib/format.js";
import { RULES } from "../../config.js";

const isFresh = (iso, now) => { const d = now - isoToMs(iso); return d >= 0 && d <= RULES.freshDays * DAY_MS; };

export function renderTrades({ page, total, pageCount, trades, watchlist, perfFor, loading, now }) {
  const { side, outliers, sort } = trades;
  const start = total ? (trades.page - 1) * page.size + 1 : 0;
  const end = Math.min(total, trades.page * page.size);

  const columns = [
    { key: "date", label: "Traded", render: (r) => html`<span class="cell-row">${fmtDate(r.date)}${isFresh(r.filed, now) ? html`<span class="flag flag--new" title="Disclosed in the last ${RULES.freshDays} days">New</span>` : ""}</span>` },
    { key: "member", label: "Member", render: (r) => html`<span class="cell-row">${C.member(r.member)}${C.party(r.party)}</span>` },
    { key: "chamber", label: "Chamber", render: (r) => html`<span class="is-muted">${r.chamber}</span>` },
    { key: "ticker", label: "Ticker", render: (r) => html`<span class="cell-row">${C.star(r.ticker, watchlist.has(r.ticker))}${C.ticker(r.ticker)}${C.overlap(r)}</span>` },
    { key: "company", label: "Asset", render: (r) => html`<span class="asset" title="${r.company}">${r.company || "—"}</span>` },
    { key: "type", label: "Type", render: (r) => C.side(r.type) },
    { key: "amount", label: "Amount", num: true, title: "Midpoint of the disclosed range", render: (r) => fmtMoney(r.amount) },
    { key: "delayDays", label: "Disclosed after", num: true, title: "Days from trade to disclosure. The STOCK Act limit is 45.", render: (r) => C.filed(r) },
    { key: "perf", label: "Since trade", num: true, title: "Stock move since the trade date, and the difference vs the S&P 500", render: (r) => C.perf(perfFor(r), r.type) },
    { key: "z", label: "Size", num: true, title: "How unusual the trade size is vs all filings (z-score of log amount)", render: (r) => C.zscore(r.z) }
  ];

  return html`<section class="card" aria-labelledby="trades-title">
    <h2 class="sr-only" id="trades-title">All trades</h2>
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Transaction type">
        ${[["all", "All"], ["buy", "Buys"], ["sell", "Sells"]].map(([id, label]) => html`<button type="button" class="segmented__btn" data-action="set-side" data-value="${id}" aria-pressed="${side === id ? "true" : "false"}">${label}</button>`)}
      </div>
      <label class="switch" title="Trades at least ${RULES.outlierZ} standard deviations larger than typical">
        <input type="checkbox" data-action="toggle-outliers" ${outliers ? "checked" : ""}> Unusually large only
      </label>
      <div class="toolbar__end">
        <span class="pager__info">${total ? html`${fmtInt(start)}–${fmtInt(end)} of <strong>${fmtInt(total)}</strong>` : "0 trades"}</span>
        <button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button>
      </div>
    </div>
    ${C.table({
      columns, rows: page.rows, sort, sortAction: "sort-trades", loading, caption: "Disclosed trades",
      rowClass: (r) => (r.z >= RULES.outlierZ ? "is-outlier" : ""),
      emptyState: C.empty({ title: "No trades match", text: "Loosen the filters above, or clear the search." })
    })}
    <div class="card__foot">
      <span>Amounts are midpoints of disclosed ranges. A bar at the left edge marks an unusually large trade.</span>
      <div class="pager">
        <button type="button" class="icon-btn" data-action="page" data-value="${trades.page - 1}" ${trades.page <= 1 ? "disabled" : ""} aria-label="Previous page">${icon("chevronLeft", { size: 16 })}</button>
        <span class="pager__info">Page ${fmtInt(trades.page)} of ${fmtInt(Math.max(1, pageCount))}</span>
        <button type="button" class="icon-btn" data-action="page" data-value="${trades.page + 1}" ${trades.page >= pageCount ? "disabled" : ""} aria-label="Next page">${icon("chevronRight", { size: 16 })}</button>
      </div>
    </div>
  </section>`;
}
