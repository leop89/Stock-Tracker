// Filter bar + the popover menus it opens (party, date range), plus header menus.
import { html, raw } from "../../lib/html.js";
import { icon } from "../icons.js";
import { fmtDate, fmtInt, relativeTime } from "../../lib/format.js";
import { RANGE_PRESETS, SIZES, EXTRA_FILTERS, DEFAULT_FILTERS, resolveRange, activeFilterCount } from "../../core/filters.js";
import { STATES, stateName } from "../../data/states.js";
import { AREA_LABELS, areaLabel } from "../../data/areas.js";

const PARTIES = [
  { id: "all", label: "All parties" },
  { id: "D", label: "Democrats" },
  { id: "R", label: "Republicans" },
  { id: "I", label: "Independents" }
];

export function rangeLabel(filters, anchor) {
  if (filters.range === "custom") {
    const { from, to } = filters;
    if (from && to) return `${fmtDate(from, { year: from.slice(0, 4) !== to.slice(0, 4) })} – ${fmtDate(to)}`;
    if (from) return `Since ${fmtDate(from)}`;
    if (to) return `Until ${fmtDate(to)}`;
    return "Custom range";
  }
  return RANGE_PRESETS.find((p) => p.id === filters.range)?.label ?? "All time";
}

function segmented(label, action, value, options) {
  return html`<div class="segmented" role="group" aria-label="${label}">
    ${options.map((o) => html`<button type="button" class="segmented__btn" data-action="${action}" data-value="${o.id}" aria-pressed="${o.id === value ? "true" : "false"}">${o.label}</button>`)}
  </div>`;
}

function chipToggle({ key, label, iconName, on, count, title }) {
  return html`<button type="button" class="chip-toggle chip-toggle--${key}" data-action="toggle-filter" data-key="${key}" aria-pressed="${on ? "true" : "false"}" title="${title}">
    ${icon(iconName, { size: 14 })}${label}<span class="chip-toggle__count">${count === null ? "…" : fmtInt(count)}</span>
  </button>`;
}

const extraOn = (filters) => EXTRA_FILTERS.filter((k) => filters[k] !== DEFAULT_FILTERS[k]);
const extraLabel = (key, value, committeeName) => ({ state: () => stateName(value), industry: () => areaLabel(value), committee: () => committeeName(value), size: () => SIZES.find(([v]) => v === value)?.[1] })[key]();

export function renderFilterbar({ filters, anchor, counts, rosterReady, committeeName }) {
  const extras = extraOn(filters);
  const partyLabel = PARTIES.find((p) => p.id === filters.party)?.label ?? "All parties";
  const active = activeFilterCount(filters);
  return html`
    <span class="filterbar__label" aria-hidden="true">Filter</span>
    ${segmented("Branch or chamber", "set-chamber", filters.chamber, [{ id: "all", label: "All" }, { id: "house", label: "House" }, { id: "senate", label: "Senate" }, { id: "executive", label: "Executive" }])}
    <button type="button" id="partyMenuBtn" class="menu-trigger ${filters.party !== "all" ? "is-active" : ""}" data-action="open-menu" data-menu="party" aria-haspopup="menu" aria-expanded="false">
      ${icon("users", { size: 15 })}<span>${partyLabel}</span>${icon("chevronDown", { size: 14 })}
    </button>
    <button type="button" id="dateMenuBtn" class="menu-trigger ${filters.range !== "all" ? "is-active" : ""}" data-action="open-menu" data-menu="date" aria-haspopup="dialog" aria-expanded="false">
      ${icon("calendar", { size: 15 })}<span>${rangeLabel(filters, anchor)}</span>${icon("chevronDown", { size: 14 })}
    </button>
    <button type="button" id="extraMenuBtn" class="menu-trigger ${extras.length ? "is-active" : ""}" data-action="open-menu" data-menu="extra" aria-haspopup="dialog" aria-expanded="false">
      ${icon("sliders", { size: 15 })}<span>More filters${extras.length ? ` (${extras.length})` : ""}</span>${icon("chevronDown", { size: 14 })}
    </button>
    <span class="filterbar__divider" aria-hidden="true"></span>
    ${chipToggle({ key: "watch", label: "Watchlist", iconName: "star", on: filters.watch, count: counts?.watch ?? null, title: "Only people and tickers you've starred" })}
    ${chipToggle({ key: "late", label: "Disclosed late", iconName: "clock", on: filters.late, count: counts?.late ?? null, title: "Disclosed more than 45 days after the trade" })}
    ${chipToggle({ key: "overlap", label: "Committee overlap", iconName: "scale", on: filters.overlap, count: rosterReady ? counts?.overlap ?? null : null, title: "Trades in industries the member's committees oversee" })}
    <div class="filterbar__end">
      ${extras.map((k) => { const label = extraLabel(k, filters[k], committeeName); return html`<span class="filter-chip">${label}<button type="button" data-action="set-extra" data-key="${k}" data-value="${filters[k]}" aria-label="Remove filter ${label}">${icon("x", { size: 13 })}</button></span>`; })}
      ${filters.ticker ? html`<span class="filter-chip">Ticker: ${filters.ticker}<button type="button" data-action="clear-ticker" aria-label="Remove ticker filter ${filters.ticker}">${icon("x", { size: 13 })}</button></span>` : ""}
      ${filters.q ? html`<span class="filter-chip">“${filters.q}”<button type="button" data-action="clear-search" aria-label="Clear search">${icon("x", { size: 13 })}</button></span>` : ""}
      ${active ? html`<button type="button" class="btn btn--ghost btn--sm" data-action="reset-filters">Reset${active > 1 ? ` (${active})` : ""}</button>` : ""}
    </div>`;
}

export function partyMenu(filters) {
  return html`<div class="menu__label">Party</div>
    ${PARTIES.map((p) => html`<button type="button" role="menuitemradio" class="menu__item" aria-checked="${filters.party === p.id ? "true" : "false"}" data-action="set-party" data-value="${p.id}">
      ${p.id === "all" ? icon("users", { size: 15 }) : html`<span class="party party--${p.id}">${p.id}</span>`}${p.label}${icon("check", { size: 15, className: "menu__check" })}
    </button>`)}`;
}

export function extraMenu(filters, { committees, states }) {
  const field = (key, label, any, options) => html`<label class="menu__field">${label}<select class="input" data-change="extra" data-key="${key}">
    ${any ? html`<option value="">${any}</option>` : ""}${options.map(([v, text]) => html`<option value="${v}" ${filters[key] === v ? raw("selected") : ""}>${text}</option>`)}</select></label>`;
  return html`<div class="menu__label">More filters</div>
    ${field("state", "State", "Every state", Object.entries(STATES).filter(([id]) => states.has(id)).map(([id, [name]]) => [id, name]).sort((a, b) => (a[1] < b[1] ? -1 : 1)))}
    ${field("industry", "Industry", "Every industry", [...Object.entries(AREA_LABELS), ["other", "Other"]])}
    ${field("committee", "Committee", "Any committee", committees)}
    ${field("size", "Trade size", "", SIZES)}
    <p class="menu__note">Committees and states are for members of Congress. Sizes use the middle of the reported range.</p>`;
}

export function dateMenu(filters, anchor, dataRange) {
  const { from, to } = filters.range === "custom" ? filters : resolveRange(filters, anchor);
  return html`<div class="menu__label">Date range</div>
    ${RANGE_PRESETS.map((p) => html`<button type="button" role="menuitemradio" class="menu__item" aria-checked="${filters.range === p.id ? "true" : "false"}" data-action="set-range" data-value="${p.id}">
      ${p.label}${icon("check", { size: 15, className: "menu__check" })}
    </button>`)}
    <div class="menu__note">${anchor ? html`Presets count back from the latest trade in the data (${fmtDate(anchor)}).` : ""}</div>
    <div class="menu__sep"></div>
    <div class="menu__label">Custom</div>
    <form class="menu__dates" data-form="custom-range">
      <label>From<input class="input" type="date" name="from" value="${from || ""}" min="${dataRange.first}" max="${dataRange.last}"></label>
      <label>To<input class="input" type="date" name="to" value="${to || ""}" min="${dataRange.first}" max="${dataRange.last}"></label>
      <div class="menu__footer" data-css="grid-column:1/-1;padding:0">
        <button type="submit" class="btn btn--primary btn--sm">Apply range</button>
      </div>
    </form>`;
}

export function moreMenu({ theme, sourceKind, views, canSave }) {
  const themes = [{ id: "system", label: "System", i: "monitor" }, { id: "light", label: "Light", i: "sun" }, { id: "dark", label: "Dark", i: "moon" }];
  return html`
    <button type="button" role="menuitem" class="menu__item" data-action="export-view">${icon("download", { size: 15 })}Export current view (CSV)</button>
    <button type="button" role="menuitem" class="menu__item" data-action="copy-link">${icon("link", { size: 15 })}Copy link to this view</button>
    <div class="menu__sep"></div>
    <div class="menu__label">Saved views</div>
    ${views.map((v, i) => html`<div class="menu__pair"><button type="button" role="menuitem" class="menu__item" data-action="open-view" data-value="${i}">${icon("bookmark", { size: 15 })}<span class="menu__text">${v.name}</span></button><button type="button" role="menuitem" class="icon-btn" data-action="remove-view" data-value="${i}" aria-label="Remove saved view ${v.name}">${icon("x", { size: 13 })}</button></div>`)}
    ${canSave ? html`<button type="button" role="menuitem" class="menu__item" data-action="save-view">${icon("bookmark", { size: 15 })}Save this view</button>` : views.length ? "" : html`<p class="menu__note">Filter something first, then save it here.</p>`}
    <div class="menu__sep"></div>
    <div class="menu__label">Theme</div>
    ${themes.map((t) => html`<button type="button" role="menuitemradio" class="menu__item" aria-checked="${theme === t.id ? "true" : "false"}" data-action="set-theme" data-value="${t.id}">${icon(t.i, { size: 15 })}${t.label}${icon("check", { size: 15, className: "menu__check" })}</button>`)}
    <div class="menu__sep"></div>
    ${sourceKind === "demo"
      ? html`<button type="button" role="menuitem" class="menu__item" data-action="refresh">${icon("refresh", { size: 15 })}Back to real data</button>`
      : html`<button type="button" role="menuitem" class="menu__item" data-action="load-demo">${icon("layers", { size: 15 })}Explore with sample data</button>`}
    <button type="button" role="menuitem" class="menu__item" data-action="show-shortcuts">${icon("keyboard", { size: 15 })}Keyboard shortcuts<span class="menu__hint">?</span></button>
    <a role="menuitem" class="menu__item" href="about.html">${icon("info", { size: 15 })}About the data</a>
    <a role="menuitem" class="menu__item" href="https://github.com/leop89/Stock-Tracker" target="_blank" rel="noopener noreferrer">${icon("github", { size: 15 })}Source on GitHub${icon("external", { size: 13, className: "menu__check" })}</a>`;
}

export function sourceMenu({ source, loading, rowCount, hasCommittees }) {
  const when = source?.asOf ? `Updated ${relativeTime(source.asOf)}` : "";
  return html`<div class="source-detail">
      <strong><span class="dot dot--${loading ? "loading" : source?.kind ?? "loading"}"></span>${loading ? "Loading…" : source?.label ?? "—"}</strong>
      <span>${source?.detail ?? "Fetching filings…"}</span>
      ${when ? html`<span>${when} · ${fmtInt(rowCount)} trades</span>` : html`<span>${fmtInt(rowCount)} trades</span>`}
      <span>${loading ? "" : hasCommittees ? "Party and committee data loaded" : "Committee data unavailable"}</span>
    </div>
    <div class="menu__sep"></div>
    <button type="button" role="menuitem" class="menu__item" data-action="refresh">${icon("refresh", { size: 15 })}Check for new data</button>`;
}

export function shortcutsMenu() {
  const row = (k, d) => html`<div class="menu__item" data-css="cursor:default">${d}<span class="menu__hint">${k.map((x) => html`<span class="kbd">${x}</span> `)}</span></div>`;
  return html`<div class="menu__label">Keyboard shortcuts</div>
    ${row(["/"], "Search")}
    ${row(["1"], "Overview")}${row(["2"], "Latest")}${row(["3"], "Trades")}${row(["4"], "Explore")}${row(["5"], "Performance")}${row(["6"], "Compare")}${row(["7"], "What if")}${row(["8"], "State & local")}${row(["9"], "Desk")}
    ${row(["r"], "Surprise me")}
    ${row(["Esc"], "Close panel or menu")}
    ${row(["?"], "Show shortcuts")}`;
}
