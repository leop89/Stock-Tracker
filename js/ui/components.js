// Small render helpers shared by every view. All return SafeHTML via html``.
import { html, raw } from "../lib/html.js";
import { icon } from "./icons.js";
import { fmtPct, fmtPts, signClass, isBuy, isSell, sideLabel, fmtDate, plural } from "../lib/format.js";
import { RULES } from "../config.js";
import { filingUrl } from "../data/filings.js";
import { AREA_LABELS } from "../data/areas.js";

export const ticker = (t) =>
  html`<button type="button" class="ticker" data-action="open-stock" data-ticker="${t}" data-hover-ticker="${t}" aria-label="${t}: chart and trades">${t}</button>`;

export const member = (name) =>
  html`<button type="button" class="member" data-action="open-member" data-member="${name}">${name}</button>`;

export function party(p) {
  const cls = p === "D" || p === "R" || p === "I" ? p : "NA";
  const title = { D: "Democrat", R: "Republican", I: "Independent" }[p] ?? "Party unknown";
  return html`<span class="party party--${cls}" title="${title}">${p === "N/A" ? "–" : p}</span>`;
}

export function side(type) {
  const cls = isBuy(type) ? "buy" : isSell(type) ? "sell" : "other";
  return html`<span class="side side--${cls}">${sideLabel(type)}</span>`;
}

export const star = (t, on) =>
  html`<button type="button" class="star-btn" data-action="toggle-watch" data-ticker="${t}" aria-pressed="${on ? "true" : "false"}" aria-label="${on ? "Remove" : "Add"} ${t} ${on ? "from" : "to"} watchlist">${icon("star", { size: 15 })}</button>`;

export const follow = (name, on) =>
  html`<button type="button" class="star-btn" data-action="toggle-follow" data-member="${name}" aria-pressed="${on ? "true" : "false"}" aria-label="${on ? "Unfollow" : "Follow"} ${name}">${icon("star", { size: 15 })}</button>`;

/** Link to the official House or Senate filing; nothing if we don't have one. */
export function filingLink(row, { label = "" } = {}) {
  const url = filingUrl(row.filing);
  if (!url) return "";
  const senate = url.includes("senate.gov");
  const title = senate ? "Official Senate filing. The Senate site asks you to accept its terms first; if you land on its home page, accept and click this again." : "Official House filing (PDF)";
  return html`<a class="${label ? "btn btn--sm" : "filing-link"}" href="${url}" target="_blank" rel="noopener noreferrer" title="${title}" ${label ? "" : raw('aria-label="Official filing"')}>${icon("file", { size: label ? 13 : 15 })}${label}</a>`;
}

/** Disclosure date with how long it took. */
export const disclosed = (row) => html`<span class="cell-stack"><span>${fmtDate(row.filed)}</span><small>${filed(row)}</small></span>`;

export function filed(row) {
  if (typeof row.delayDays !== "number") return html`<span class="delay">—</span>`;
  const title = `Filed ${fmtDate(row.filed)}: ${row.delayDays} days after the trade`;
  if (row.late) {
    return html`<span class="flag flag--late" title="${title}. The STOCK Act limit is ${RULES.lateFilingDays} days.">${icon("clock", { size: 12 })}${row.delayDays} days, late</span>`;
  }
  return html`<span class="delay" title="${title}">${plural(row.delayDays, "day")}</span>`;
}

/** Marks an option contract, which is a different bet from owning the shares. */
export const option = (row) =>
  row.option ? html`<span class="flag flag--option" title="Option contract: ${row.option}. Not included in performance.">${row.option.split(" ")[0]}</span>` : "";

export function overlap(row) {
  if (!row.overlap?.length) return "";
  const title = row.overlap.map((o) => `${o.name}: ${o.areas.map((a) => AREA_LABELS[a]).join(", ")}`).join("\n");
  return html`<span class="flag flag--overlap" title="${`Committee overlap\n${title}`}">${icon("scale", { size: 12 })}<span class="sr-only">Committee overlap</span></span>`;
}

export function perf(p, type) {
  if (!isBuy(type) && !isSell(type)) return html`<span class="is-muted">—</span>`;
  if (p === undefined) return html`<span class="skel" data-css="width:58px;height:12px;margin-left:auto"></span>`;
  if (p === null) return html`<span class="is-muted" title="Not scored: options, and stocks with no price history">n/a</span>`;
  return html`<span class="perf" title="Stock ${fmtPct(p.ret)} since they ${isSell(type) ? "sold" : "bought"}; S&P 500 ${fmtPct(p.bench)} over the same period">
    <span class="${signClass(p.ret)}">${fmtPct(p.ret)}</span>
    <small class="${signClass(p.edge)}">${fmtPts(p.edge)} vs S&P</small>
  </span>`;
}

export function zscore(z) {
  const hot = z >= RULES.outlierZ;
  const pct = Math.max(4, Math.min(100, ((z + 2) / 5) * 100));
  return html`<span class="zscore ${hot ? "is-hot" : ""}" title="Trade size vs all filings (z-score of log amount)${hot ? ": unusually large" : ""}">
    <span class="zscore__bar"><span data-css="width:${pct.toFixed(0)}%"></span></span>${z.toFixed(1)}σ</span>`;
}

export function empty({ iconName = "search", title, text = "", small = false, action = null }) {
  return html`<div class="empty ${small ? "empty--sm" : ""}">${icon(iconName, { size: small ? 20 : 26 })}<strong>${title}</strong>${text ? html`<span>${text}</span>` : ""}${action ?? ""}</div>`;
}

export function kpi({ label, iconName, value, sub = "", meter = null, tone = "" }) {
  return html`<div class="card kpi">
    <div class="kpi__label">${iconName ? icon(iconName, { size: 15 }) : ""}${label}</div>
    <div class="kpi__value ${tone}">${value}</div>
    ${sub ? html`<div class="kpi__sub">${sub}</div>` : ""}
    ${meter ? html`<div class="kpi__meter" aria-hidden="true">${meter.map((m) => html`<span data-css="width:${(m.share * 100).toFixed(1)}%;background:${raw(m.color)}"></span>`)}</div>` : ""}
  </div>`;
}

export function skeletonRows(cols, rows = 8) {
  return Array.from({ length: rows }, (_, r) =>
    html`<tr>${Array.from({ length: cols }, (_, c) => html`<td><span class="skel" data-css="width:${40 + ((r * 7 + c * 13) % 50)}%;height:12px"></span></td>`)}</tr>`);
}

/**
 * Sortable data table.
 * columns: [{key, label, num?, sortable?, render(row), className?}]
 * sort: {key, dir}; sortAction: data-action used on header buttons.
 */
export function table({ columns, rows, sort, sortAction, caption, rowClass = () => "", emptyState = null, loading = false, layout = "" }) {
  const head = columns.map((c) => {
    const sorted = sort && sort.key === c.key;
    const ariaSort = sorted ? (sort.dir === 1 ? "ascending" : "descending") : null;
    const inner = c.sortable === false || !sortAction
      ? c.label
      : html`<button type="button" class="th-btn" data-action="${sortAction}" data-key="${c.key}">${c.label}${icon(sorted ? (sort.dir === 1 ? "arrowUp" : "arrowDown") : "sort", { size: 12 })}</button>`;
    return html`<th scope="col" role="columnheader" class="${c.key ? `col-${c.key}` : ""} ${c.num ? "num" : ""}" ${ariaSort ? raw(`aria-sort="${ariaSort}"`) : ""} ${c.title ? raw(`title="${c.title.replace(/"/g, "&quot;")}"`) : ""}>${inner}</th>`;
  });
  let body;
  if (loading) body = skeletonRows(columns.length);
  else if (!rows.length) body = html`<tr><td colspan="${columns.length}">${emptyState ?? empty({ title: "Nothing matches these filters" })}</td></tr>`;
  else body = rows.map((r) => html`<tr role="row" class="${rowClass(r)}">${columns.map((c) => html`<td role="cell" class="${c.key ? `col-${c.key}` : ""} ${c.num ? "num" : ""}">${c.render(r)}</td>`)}</tr>`);
  return html`<div class="table-wrap ${layout ? `table-wrap--${layout}` : ""}"><table class="data ${layout && rows.length ? `data--${layout}` : ""}" role="table">${caption ? html`<caption class="sr-only">${caption}</caption>` : ""}<thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">${body}</tbody></table></div>`;
}

export function initials(name) {
  const parts = String(name).split(" ").filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
