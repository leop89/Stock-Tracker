// State & local: what officials in Washington State and San Francisco say they own.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { median } from "../../core/analytics.js";
import { LEVELS, PLACES } from "../../core/holdings.js";
import { fmtDate, fmtInt, fmtMoney, plural } from "../../lib/format.js";
import { UI } from "../../config.js";

const PREVIEW = 5;

/** "Under $30K", "$60K to $100K", "$1.0M or more" */
export function worth(low, high) {
  if (!high) return low ? `${fmtMoney(low)} or more` : "Any amount";
  return low ? `${fmtMoney(low)} to ${fmtMoney(high)}` : `Under ${fmtMoney(high)}`;
}

function controls({ place, level, held, find }) {
  return html`<div class="local__controls" role="group" aria-label="Filter officials">
    <div class="segmented" role="group" aria-label="Place">${[["all", "All"], ...Object.entries(PLACES)].map(([id, label]) => html`<button type="button" class="segmented__btn" data-action="set-place" data-value="${id}" aria-pressed="${place === id ? "true" : "false"}">${label}</button>`)}</div>
    <label class="local__field"><span class="sr-only">Office</span><select class="input" data-change="local" data-key="level">${[["all", "All offices"], ...Object.entries(LEVELS)].map(([id, label]) => id === level ? html`<option value="${id}" selected>${label}</option>` : html`<option value="${id}">${label}</option>`)}</select></label>
    <label class="local__field local__field--find"><span class="sr-only">Find an official, place or stock</span><input class="input" type="search" data-input="local-find" data-key="find" value="${find}" placeholder="Find an official, city or stock" autocomplete="off" spellcheck="false" maxlength="80"></label>
    ${held ? html`<span class="filter-chip">Owns ${held}<button type="button" data-action="set-held" data-value="${held}" aria-label="Remove filter: owns ${held}">${icon("x", { size: 13 })}</button></span>` : ""}
    ${held || find || place !== "all" || level !== "all" ? html`<button type="button" class="btn btn--ghost btn--sm" data-action="reset-local">Reset</button>` : ""}
  </div>`;
}

function heldBars(top, held, names) {
  const max = Math.max(1, ...top.map((x) => x.n));
  return html`<div class="bars bars--two">${top.map((x) => html`<button type="button" class="bars__row bars__row--held" data-action="set-held" data-value="${x.ticker}" aria-pressed="${held === x.ticker ? "true" : "false"}" title="${names[x.ticker]}">
    <span class="bars__label">${x.ticker}</span><span class="bars__track"><span class="o" data-css="width:${((x.n / max) * 100).toFixed(1)}%"></span></span><span class="bars__value">${fmtInt(x.n)}<span class="sr-only"> officials</span></span></button>`)}</div>`;
}

function holdingsCell(p, { open, held, names }) {
  const list = held ? [...p.holdings].sort((a, b) => (b[0] === held) - (a[0] === held)) : p.holdings;
  const more = list.length - PREVIEW;
  const toggle = (label) => html`<button type="button" class="btn btn--ghost btn--sm" data-action="toggle-official" data-key="${p.key}" aria-expanded="${open ? "true" : "false"}" aria-label="${label} for ${p.name}">${label}</button>`;
  if (!open) {
    return html`<div class="local__chips">${list.slice(0, PREVIEW).map(([t]) => C.ticker(t))}${toggle(more > 0 ? `${fmtInt(more)} more` : "Amounts")}</div>`;
  }
  return html`<ul class="local__list">${list.map(([t, low, high, sold]) => html`<li>${C.ticker(t)}<span class="asset" title="${names[t]}">${names[t]}</span><span class="local__worth">${worth(low, high)}${sold ? html` <small>sold ${fmtDate(sold)}</small>` : ""}</span></li>`)}</ul>
    ${p.other ? html`<p class="local__other">The statement lists ${fmtInt(p.other)} more ${p.other === 1 ? "line" : "lines"} we couldn't match to a stock.</p>` : ""}${toggle("Show less")}`;
}

const statement = (p) => html`<span class="cell-stack"><span>${fmtDate(p.asOf)}</span>${p.url ? html`<small><a href="${p.url}" target="_blank" rel="noopener noreferrer" aria-label="Official statement by ${p.name}">Statement</a></small>` : ""}</span>`;

const notes = html`<section class="card whatif__notes" aria-labelledby="local-notes"><h3 id="local-notes">Reading this page</h3><ul>
  <li>These are yearly statements of what people own, not trades. Something bought or sold since won't show.</li>
  <li>Officials report wide ranges, and Washington's lowest one starts at $0. A total adds up the bottom and top of each range.</li>
  <li>It includes what a spouse or dependent child owns.</li>
  <li>Only stocks, funds and coins we could match are shown. Officials with none aren't listed, and neither are staff or volunteer boards.</li>
  <li>These are the only two places where we've found open data like this so far. <a href="about.html#local">More about this data</a></li>
</ul></section>`;

export function renderLocal({ status, pool, sorted, top, names, reviewed, local }) {
  const head = html`<section class="card whatif" aria-labelledby="local-title"><h2 id="local-title">What state and local officials own</h2>
    <p>Stocks listed by officials in Washington State and San Francisco on their latest yearly statements.</p>${controls(local)}</section>`;
  if (status === "error") return html`${head}<section class="card">${C.empty({ iconName: "alert", title: "The statements didn't load", text: "Try refreshing the page.", action: html`<button type="button" class="btn btn--sm" data-action="retry-local">Try again</button>` })}</section>`;
  if (status !== "ready") return html`${head}<section class="card">${C.table({ columns: Array.from({ length: 5 }, () => ({ label: "" })), rows: [], loading: true })}</section>`;

  const columns = [
    { key: "name", label: "Name", render: (p) => html`<span class="local__name">${p.name}</span>` },
    { key: "office", label: "Office", render: (p) => html`<span class="cell-stack"><span>${p.title}</span><small>${p.place === "SF" || !p.body ? PLACES[p.place] : `${p.body}, Washington`}</small></span>` },
    { key: "stocks", label: "Stocks", num: true, render: (p) => fmtInt(p.stocks) },
    { key: "value", label: "Worth", num: true, title: "The bottom and top of every range they reported, added up", render: (p) => (p.stocks ? worth(p.low, p.high) : "All sold") },
    { key: "holdings", label: "What they own", sortable: false, render: (p) => holdingsCell(p, { open: local.open.includes(p.key), held: local.held, names }) },
    { key: "asof", label: "As of", sortable: false, render: statement }
  ];
  const shown = sorted.slice(0, local.shown);
  const first = top[0];
  return html`${head}
    <div class="podium">
      ${C.kpi({ label: "Officials listed", iconName: "users", value: fmtInt(sorted.length), sub: `${fmtInt(reviewed)} Washington statements read` })}
      ${C.kpi({ label: "Owned by the most officials", iconName: "trophy", value: first?.ticker ?? "—", sub: first ? `${plural(first.n, "official")} of ${fmtInt(pool.length)}` : "" })}
      ${C.kpi({ label: "Typical number of stocks", iconName: "layers", value: sorted.length ? fmtInt(Math.round(median(sorted.map((p) => p.stocks)))) : "—", sub: "Median, among officials listed" })}
    </div>
    ${top.length ? html`<section class="card local__top" aria-labelledby="held-title"><div class="card__head"><div><h2 class="card__title" id="held-title">${icon("chart", { size: 15 })}Most widely owned</h2><p class="card__sub">Number of officials who own each one. Select one to see who.</p></div></div>
      <div class="card__body">${heldBars(top, local.held, names)}</div></section>` : ""}
    <section class="card" aria-labelledby="officials-title">
      <div class="card__head"><div><h2 class="card__title" id="officials-title">${icon("landmark", { size: 15 })}${local.held ? `Who owns ${local.held}` : "Officials"}</h2><p class="card__sub">${plural(sorted.length, "official")}</p></div>
        <div class="card__actions"><button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button></div></div>
      <div class="card__body--flush">${C.table({ columns, rows: shown, sort: local.sort, sortAction: "sort-local", caption: "State and local officials and the stocks they own", layout: "local" })}</div>
      ${sorted.length > shown.length ? html`<div class="card__foot card__foot--center"><button type="button" class="btn btn--ghost btn--sm" data-action="more-officials">Show ${fmtInt(Math.min(UI.localPageSize, sorted.length - shown.length))} more</button></div>` : ""}
    </section>${notes}`;
}
