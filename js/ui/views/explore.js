// Explore: a market map, a state map, industries, party favorites and the slowest disclosers.
// Everything here is a button: stocks and people open their page, places and industries filter.
import { html, raw } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { treemap } from "../../core/explore.js";
import { STATES, stateName } from "../../data/states.js";
import { areaLabel } from "../../data/areas.js";
import { fmtMoney, plural } from "../../lib/format.js";

const pct = (x) => `${(x * 100).toFixed(3)}%`;
const box = (c, w, h) => raw(`left:${pct(c.x / w)};top:${pct(c.y / h)};width:${pct(c.w / w)};height:${pct(c.h / h)}`);

/** Color by lean: −1 all selling … 0 even … +1 all buying. */
const lean = (x) => raw(`--lean:${Math.round(Math.abs(x) * 100)}%;--tone:var(--${x >= 0 ? "buy" : "sell"})`);

function stockMap(groups, { width, metric }) {
  const W = width, H = width < 620 ? 620 : 500, HEAD = 20;
  const outer = treemap(groups, W, H);
  return html`<div class="map" data-css="height:${H}px">${outer.map(({ item: g, ...o }) => {
    const headed = o.h > 60 && o.w > 70;
    const top = headed ? HEAD : 0;
    const inner = treemap(g.items, Math.max(1, o.w - 4), Math.max(1, o.h - 4 - top));
    return html`<div class="map__group" data-css="${box(o, W, H)}">
      ${headed ? html`<button type="button" class="map__head" data-action="set-extra" data-key="industry" data-value="${g.area}" title="Show only ${areaLabel(g.area)}">${areaLabel(g.area)}</button>` : ""}
      <div class="map__cells" data-css="top:${top}px">${inner.map((c) => {
        const s = c.item;
        const size = Math.min(24, Math.max(9, Math.sqrt(c.w * c.h) / 5.2, 0));
        const fits = c.w > s.ticker.length * size * 0.66 + 4 && c.h > size + 4;
        const amount = metric === "count" ? plural(s.n, "trade") : fmtMoney(s.buy + s.sell);
        return html`<button type="button" class="map__cell" data-css="${box(c, o.w - 4, o.h - 4 - top)};${lean(s.lean)};font-size:${size.toFixed(1)}px" data-action="open-stock" data-ticker="${s.ticker}" data-hover-ticker="${s.ticker}"
          aria-label="${s.ticker}: ${amount}, mostly ${s.lean >= 0 ? "bought" : "sold"}">${fits ? html`<b>${s.ticker}</b>${c.h > size * 2.6 && c.w > 58 ? html`<small>${amount}</small>` : ""}` : ""}</button>`;
      })}</div></div>`;
  })}</div>`;
}

function stateMap(states, selected) {
  const by = new Map(states.map((s) => [s.key, s]));
  const max = Math.max(1, ...states.map((s) => s.volume));
  return html`<div class="states" role="group" aria-label="Filter by state">${Object.entries(STATES).filter(([, v]) => v.length > 1).map(([id, [name, col, row]]) => {
    const s = by.get(id);
    const share = s ? Math.sqrt(s.volume / max) : 0;
    // Skips the mid tones where neither dark nor white letters are readable.
    const heat = !s ? 0 : share > 0.7 ? 78 + 22 * share : 10 + 60 * share;
    const label = s ? `${name}: ${fmtMoney(s.volume)}, ${plural(s.members.size, "person", "people")}` : `${name}: no trades`;
    return html`<button type="button" class="state ${s ? "" : "is-empty"} ${share > 0.7 ? "is-hot" : ""}" data-css="grid-area:${row + 1}/${col + 1};--heat:${heat.toFixed(0)}%" data-action="set-extra" data-key="state" data-value="${id}" aria-pressed="${selected === id ? "true" : "false"}" aria-label="${id}, ${label}" title="${label}" ${s ? "" : raw("disabled")}>${id}</button>`;
  })}</div>`;
}

function industryBars(list, selected) {
  const max = Math.max(1, ...list.map((g) => g.buy + g.sell));
  return html`<div class="bars">${list.map((g) => html`<button type="button" class="bars__row" data-action="set-extra" data-key="industry" data-value="${g.key}" aria-pressed="${selected === g.key ? "true" : "false"}">
    <span class="bars__label">${areaLabel(g.key)}</span>
    <span class="bars__track"><span class="b" data-css="width:${pct(g.buy / max)}"></span><span class="s" data-css="width:${pct(g.sell / max)}"></span></span>
    <span class="bars__value">${fmtMoney(g.buy + g.sell)}</span></button>`)}</div>`;
}

function favorites(list, party, name) {
  return html`<div class="favs favs--${party}"><h3>${C.party(party)}${name}</h3>${list.length ? html`<ol>${list.map((s) => html`<li>${C.ticker(s.ticker)}<span class="asset" title="${s.company}">${s.company}</span><span class="favs__n">${s.buyers} bought, ${s.sellers} sold</span></li>`)}</ol>` : html`<p class="is-muted">Nothing in this view.</p>`}</div>`;
}

export function renderExplore({ loading, groups, states, industries, slow, dems, reps, filters, metric, width }) {
  if (loading) return html`<section class="card"><div class="card__body"><span class="skel" data-css="height:460px"></span></div></section>`;
  if (!groups.length) return html`<section class="card">${C.empty({ iconName: "map", title: "Nothing to map", text: "Loosen the filters above." })}</section>`;
  const maxDelay = Math.max(1, ...slow.map((m) => m.median));
  return html`<div class="stack">
    <section class="card" aria-labelledby="map-title">
      <div class="card__head"><div><h2 class="card__title" id="map-title">${icon("map", { size: 15 })}Market map</h2><p class="card__sub">The 70 most traded stocks. Bigger means more traded. Select one for its chart, or an industry name to zoom in.</p></div>
        <div class="segmented" role="group" aria-label="Size by">${[["volume", "Dollars"], ["count", "Trades"]].map(([id, label]) => html`<button type="button" class="segmented__btn" data-action="set-map-metric" data-value="${id}" aria-pressed="${metric === id ? "true" : "false"}">${label}</button>`)}</div></div>
      <div class="card__body">${stockMap(groups, { width, metric })}
        <div class="scale"><span>Mostly sold</span><span class="scale__bar"></span><span>Mostly bought</span></div></div>
    </section>
    <div class="grid-even">
      <section class="card" aria-labelledby="states-title">
        <div class="card__head"><div><h2 class="card__title" id="states-title">${icon("pin", { size: 15 })}By state</h2><p class="card__sub">Trading by each state's members of Congress. Select a state to filter.</p></div>
          ${filters.state ? html`<button type="button" class="btn btn--sm" data-action="set-extra" data-key="state" data-value="${filters.state}">Show all states</button>` : ""}</div>
        <div class="card__body">${stateMap(states, filters.state)}
          <p class="states__top">${states.length > 1 ? html`Most: ${states.slice(0, 3).map((s, i) => html`${i ? ", " : ""}<strong>${stateName(s.key)}</strong> ${fmtMoney(s.volume)}`)}` : ""}</p></div>
      </section>
      <section class="card" aria-labelledby="ind-title">
        <div class="card__head"><div><h2 class="card__title" id="ind-title">${icon("layers", { size: 15 })}By industry</h2><p class="card__sub">Bought and sold. Select one to filter.</p></div>
          <div class="legend"><span class="legend__item"><span class="swatch swatch--buy"></span>Bought</span><span class="legend__item"><span class="swatch swatch--sell"></span>Sold</span></div></div>
        <div class="card__body">${industryBars(industries, filters.industry)}</div>
      </section>
      <section class="card" aria-labelledby="fav-title">
        <div class="card__head"><div><h2 class="card__title" id="fav-title">${icon("star", { size: 15 })}Party favorites</h2><p class="card__sub">Stocks bought by the most people, minus those who sold</p></div></div>
        <div class="card__body favs-row">${favorites(dems, "D", "Democrats")}${favorites(reps, "R", "Republicans")}</div>
      </section>
      <section class="card" aria-labelledby="slow-title">
        <div class="card__head"><div><h2 class="card__title" id="slow-title">${icon("clock", { size: 15 })}Slowest to disclose</h2><p class="card__sub">Typical days from trade to disclosure, people with 10 or more trades. The limit is 45.</p></div></div>
        <div class="card__body"><div class="bars">${slow.map((m) => html`<button type="button" class="bars__row bars__row--person" data-action="open-member" data-member="${m.member}">
          <span class="bars__label">${m.member} ${C.party(m.party)}</span><span class="bars__track"><span class="w" data-css="width:${pct(m.median / maxDelay)}"></span></span><span class="bars__value">${plural(Math.round(m.median), "day")}</span></button>`)}</div>
          ${slow.length ? "" : html`<p class="is-muted">No one has enough trades in this view.</p>`}</div>
      </section>
    </div>
  </div>`;
}
