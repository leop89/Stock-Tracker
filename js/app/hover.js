// The card that appears when the mouse rests on a ticker.
import { tickerStats } from "../core/analytics.js";
import { areaLabel, tradeAreas } from "../data/areas.js";
import { recentQuote, yahooUrl } from "../data/prices.js";
import { fmtDate, fmtInt, fmtMoney, fmtPct } from "../lib/format.js";
import { html } from "../lib/html.js";
import { sparkline } from "../ui/charts.js";
import { icon } from "../ui/icons.js";
import { setupHoverCard } from "../ui/overlays.js";
import { filtered } from "./selectors.js";
import { data, store, watchlist } from "./state.js";

export const hover = setupHoverCard({
  render(t) {
    const st = tickerStats(filtered().rows.length ? filtered().rows : data.rows, t);
    const status = store.get().priceStatus;
    const recent = status === "loading" ? undefined : recentQuote(data.prices?.[t]);
    const areas = tradeAreas({ ticker: t, company: st.company, sector: data.rows.find((r) => r.ticker === t)?.sector });
    const isFiltered = store.get().filters.ticker === t;
    return html`
      <div class="hovercard__head"><span class="hovercard__ticker">${t}</span>${areas.length ? html`<span class="flag" data-css="background:var(--surface-3);color:var(--text-2)">${areas.map(areaLabel).join(" · ")}</span>` : ""}</div>
      <div class="hovercard__company">${st.company || "—"}</div>
      <div class="hovercard__price">${recent === undefined ? html`<span class="skel" data-css="width:110px;height:18px"></span>`
        : recent ? html`<strong>$${recent.price.toFixed(2)}</strong><span class="${recent.changePct >= 0 ? "is-pos" : "is-neg"}">${fmtPct(recent.changePct)} 1M</span>`
        : html`<span class="is-muted">Price unavailable</span>`}</div>
      <div class="hovercard__spark">${recent === undefined ? html`<span class="skel" data-css="width:100%;height:40px"></span>` : recent ? sparkline(recent.closes) : ""}</div>
      <dl>
        <dt>Trades in view</dt><dd>${fmtInt(st.filings)}</dd>
        <dt>People</dt><dd>${fmtInt(st.memberCount)}</dd>
        <dt>Buys / sells</dt><dd><span class="is-pos">${st.buys}</span> / <span class="is-neg">${st.sells}</span></dd>
        <dt>Est. volume</dt><dd>${fmtMoney(st.volume)}</dd>
        <dt>Last trade</dt><dd>${fmtDate(st.last)}</dd>
      </dl>
      <div class="hovercard__actions">
        ${store.get().tab === "local" ? "" : html`<button type="button" tabindex="-1" class="btn btn--sm" data-action="${isFiltered ? "clear-ticker" : "filter-ticker"}" data-ticker="${t}">${icon("filter", { size: 13 })}${isFiltered ? "Clear filter" : "Filter"}</button>`}
        <button type="button" tabindex="-1" class="btn btn--sm" data-action="toggle-watch" data-ticker="${t}">${icon("star", { size: 13 })}${watchlist.has(t) ? "Unwatch" : "Watch"}</button>
        <a tabindex="-1" class="btn btn--sm" href="${yahooUrl(t)}" target="_blank" rel="noopener noreferrer">Yahoo ${icon("external", { size: 12 })}</a>
      </div>
      ${recent ? html`<div class="hovercard__note">Closing price from the daily update</div>` : ""}`;
  }
});
