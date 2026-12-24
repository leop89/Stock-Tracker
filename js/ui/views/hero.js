// The top of the Overview tab: greeting, headlines from the last 30 days, and a moving strip.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtDate, fmtInt, fmtMoney, plural } from "../../lib/format.js";

const VERB = { 1: "bought", "-1": "sold" };

function headline({ tone, iconName, label, value, text, action, key }) {
  return html`<button type="button" class="headline headline--${tone}" data-action="${action}" data-${action === "open-stock" ? "ticker" : "member"}="${key}">
    <span class="headline__icon">${icon(iconName, { size: 17 })}</span>
    <span class="headline__text"><span class="headline__label">${label}</span><strong>${value}</strong><span class="headline__sub">${text}</span></span>
  </button>`;
}

function strip(rows, paused) {
  const item = (r, copy) => html`<button type="button" class="strip__item" data-action="open-stock" data-ticker="${r.ticker}" tabindex="${copy ? "-1" : "0"}">
    ${C.party(r.party)}<span>${r.member} ${VERB[r.side]}</span><b class="${r.side === 1 ? "t-buy" : "t-sell"}">${r.ticker}</b><span class="strip__amount">${fmtMoney(r.amount)}</span></button>`;
  return html`<div class="strip ${paused ? "is-paused" : ""}" role="region" aria-label="Recently disclosed trades">
    <button type="button" class="strip__pause" data-action="toggle-strip" aria-pressed="${paused ? "true" : "false"}" aria-label="${paused ? "Start" : "Pause"} the moving strip" title="${paused ? "Start" : "Pause"}">${icon(paused ? "play" : "pause", { size: 14 })}</button>
    <div class="strip__window"><div class="strip__track"><div class="strip__set">${rows.map((r) => item(r, false))}</div><div class="strip__set" aria-hidden="true">${rows.map((r) => item(r, true))}</div></div></div>
  </div>`;
}

export function renderHero({ news, loading, paused, total }) {
  const cards = loading ? Array.from({ length: 4 }, () => html`<span class="headline"><span class="skel" data-css="width:100%;height:44px"></span></span>`) : news ? [
    headline({ tone: "blue", iconName: "bolt", label: "Biggest trade", value: `${news.biggest.member} ${VERB[news.biggest.side]} ${news.biggest.ticker}`, text: `About ${fmtMoney(news.biggest.amount)}`, action: "open-member", key: news.biggest.member }),
    news.popular ? headline({ tone: "green", iconName: "trend", label: "Most popular buy", value: news.popular.company || news.popular.key, text: `${plural(news.popular.n, "person", "people")} bought it`, action: "open-stock", key: news.popular.key }) : "",
    headline({ tone: "pink", iconName: "users", label: "Busiest trader", value: news.busiest.key, text: `${plural(news.busiest.n, "trade")} disclosed`, action: "open-member", key: news.busiest.key }),
    headline({ tone: "amber", iconName: "clock", label: "Slowest to tell", value: news.slow.member, text: `${fmtInt(news.slow.delayDays)} days to disclose ${news.slow.ticker}`, action: "open-member", key: news.slow.member })
  ] : [];
  return html`<div class="hero">
    <div class="hero__top">
      <div class="hero__intro">
        <h1 class="hero__title">See what <em>Washington</em> is trading</h1>
        <p>${total ? `${fmtInt(total)} trades since 2012: ` : ""}who bought what, how late they told us, and whether it paid off.</p>
        <div class="hero__actions">
          <button type="button" class="btn btn--primary" data-action="set-tab" data-value="explore">${icon("map", { size: 16 })}Explore the map</button>
          <button type="button" class="btn btn--glass" data-action="surprise">${icon("dice", { size: 16 })}Surprise me</button>
        </div>
      </div>
      ${cards.length ? html`<div class="hero__news"><h2 class="hero__news-title">${news ? `Last 30 days, to ${fmtDate(news.newest)}` : "Latest"}</h2><div class="headlines">${cards}</div></div>` : ""}
    </div>
    ${news ? strip(news.strip, paused) : ""}
  </div>`;
}
