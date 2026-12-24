import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtMoney, fmtInt, fmtDate, fmtPts } from "../../lib/format.js";
import { AREA_LABELS, areaLabel } from "../../data/areas.js";
import { byIndustry } from "../../core/explore.js";
import { ENDPOINTS, UI } from "../../config.js";
import { memberFeed } from "../../core/feeds.js";
import { median } from "../../core/analytics.js";
import { normName } from "../../data/roster.js";

const PARTY_NAME = { D: "Democrat", R: "Republican", I: "Independent" };

function profileHead({ name, title, rows, summary, leg, isFollowed }) {
  const p = rows[0]?.party ?? leg?.p ?? "N/A";
  const chamber = rows[0]?.chamber ?? leg?.c ?? "";
  const partyCls = ["D", "R", "I"].includes(p) ? p : "NA";
  const link = leg && !String(leg.b).startsWith("DEMO") ? ENDPOINTS.congressMember(normName(leg.o).replace(/\s+/g, "-"), leg.b) : null;
  return html`<div class="drawer__head">
      <div class="drawer__avatar avatar--${partyCls}" aria-hidden="true">${C.initials(name)}</div>
      <div data-css="min-width:0">
        <h2 class="drawer__title" id="drawer-title">${name}</h2>
        <div class="drawer__meta">
          ${C.party(p)}<span>${PARTY_NAME[p] ?? "Party unknown"}</span><span class="sep"></span>
          <span>${title || chamber}${leg?.s && !title ? html` · ${leg.s}${leg.c === "House" && typeof leg.d === "number" ? `-${leg.d || "AL"}` : ""}` : ""}</span>
          ${link ? html`<span class="sep"></span><a href="${link}" target="_blank" rel="noopener noreferrer">Congress.gov ${icon("external", { size: 12 })}</a>` : ""}
        </div>
      </div>
      <div class="drawer__actions">
        <button type="button" class="btn btn--sm" data-action="toggle-follow" data-member="${name}" aria-pressed="${isFollowed ? "true" : "false"}">${icon("star", { size: 13 })}${isFollowed ? "Following" : "Follow"}</button>
        ${summary.buys ? html`<button type="button" class="btn btn--sm" data-action="copy-member" data-member="${name}">${icon("trend", { size: 13 })}What if I'd copied them?</button>` : ""}
        ${rows.length ? html`<button type="button" class="btn btn--sm" data-action="compare-with" data-member="${name}">${icon("versus", { size: 13 })}Compare</button>` : ""}
        ${rows.length ? html`<button type="button" class="btn btn--sm" data-action="copy-feed" data-value="${memberFeed(name)}" title="Copy a feed link for ${name}">${icon("bell", { size: 13 })}Alerts</button>` : ""}
      </div>
      <button type="button" class="icon-btn drawer__close" data-action="close-drawer" aria-label="Close profile">${icon("x", { size: 18 })}</button>
    </div>`;
}

function profileStats({ rows, summary, topTickers, hasCommittees, perfSummary }, executive) {
  return html`<div class="kpis">
        ${C.kpi({ label: "Trades", value: fmtInt(summary.count), sub: `${fmtDate(summary.first)} – ${fmtDate(summary.last)}` })}
        ${C.kpi({ label: "Est. volume", value: fmtMoney(summary.volume), sub: `${fmtInt(summary.buys)} buys · ${fmtInt(summary.sells)} sells`,
          meter: summary.volume ? [{ share: summary.buyVol / summary.volume, color: "var(--buy)" }, { share: summary.sellVol / summary.volume, color: "var(--sell)" }] : null })}
        ${C.kpi({ label: "Buys vs S&P 500", value: perfSummary.value, tone: perfSummary.tone, sub: perfSummary.sub })}
        ${C.kpi({ label: "Disclosed late", value: summary.known ? `${fmtInt(summary.late)} / ${fmtInt(summary.known)}` : "—", sub: summary.medianDelay === null ? "No disclosure dates" : `Median ${summary.medianDelay} days` })}
        ${C.kpi({ label: "Committee overlap", value: hasCommittees ? fmtInt(summary.overlap) : "—", sub: executive ? "Congress only" : "trades in overseen areas" })}
        ${C.kpi({ label: "Tickers", value: fmtInt(new Set(rows.map((r) => r.ticker)).size), sub: `Most traded: ${topTickers[0]?.ticker ?? "—"}` })}
      </div>`;
}

function committeeList({ leg, committees, hasCommittees }) {
  return !hasCommittees ? html`<span class="is-muted">Committee data didn't load.</span>`
    : !leg ? html`<span class="is-muted">Couldn't be matched to a member of Congress, so committee data isn't available.</span>`
    : leg.x ? html`<span class="is-muted">Former member of Congress. Committee data covers current members only.</span>`
    : !committees.length ? html`<span class="is-muted">No full-committee assignments listed.</span>`
    : html`<div class="committee-list">${committees.map((c) => html`<span class="committee">${c.name}${c.areas.length ? html`<small>${c.areas.map((a) => AREA_LABELS[a]).join(" · ")}</small>` : ""}</span>`)}</div>`;
}

/** Bars for the most-traded tickers, each year and each industry. */
function profileCharts({ rows, topTickers, years }) {
  const industries = byIndustry(rows);
  const maxTick = Math.max(1, ...topTickers.map((t) => t.volume));
  const maxArea = Math.max(1, ...industries.map((g) => g.buy + g.sell));
  const maxYear = Math.max(1, ...years.map((y) => y.buy + y.sell));
  return html`<div class="drawer-grid">
        <section class="card"><div class="card__body"><div class="drawer__section"><h3>Top tickers by volume</h3>
          <div class="minibars">${topTickers.map((t) => html`<div class="minibar">${C.ticker(t.ticker)}<span class="minibar__track"><span class="a" data-css="width:${((t.volume / maxTick) * 100).toFixed(1)}%"></span></span><span class="minibar__val">${fmtMoney(t.volume)} · ${t.n}</span></div>`)}</div>
        </div></div></section>
        <section class="card"><div class="card__body"><div class="drawer__section"><h3>Volume by year</h3>
          <div class="minibars">${years.slice(0, 7).map((y) => html`<div class="minibar"><span class="tabular">${y.year}</span><span class="minibar__track"><span data-css="background:var(--buy);width:${((y.buy / maxYear) * 100).toFixed(1)}%"></span><span data-css="background:var(--sell);width:${((y.sell / maxYear) * 100).toFixed(1)}%"></span></span><span class="minibar__val">${fmtMoney(y.buy + y.sell)}</span></div>`)}</div>
          <div class="legend" data-css="margin-top:12px"><span class="legend__item"><span class="swatch swatch--buy"></span>Buys</span><span class="legend__item"><span class="swatch swatch--sell"></span>Sells</span></div>
        </div></div></section>
        <section class="card drawer-grid__wide"><div class="card__body"><div class="drawer__section"><h3>Industries</h3>
          <div class="minibars">${industries.slice(0, 6).map((g) => html`<div class="minibar minibar--wide"><span>${areaLabel(g.key)}</span><span class="minibar__track"><span data-css="background:var(--buy);width:${((g.buy / maxArea) * 100).toFixed(1)}%"></span><span data-css="background:var(--sell);width:${((g.sell / maxArea) * 100).toFixed(1)}%"></span></span><span class="minibar__val">${fmtMoney(g.buy + g.sell)}</span></div>`)}</div>
        </div></div></section>
      </div>`;
}

function recentTrades({ name, rows, perfFor }) {
  const shown = rows.slice(0, UI.profileTradeRows);
  return html`<section class="drawer__section">
        <h3>${icon("list", { size: 13 })}Recent trades${rows.length > shown.length ? ` · latest ${shown.length} of ${fmtInt(rows.length)}` : ""}</h3>
        <div class="card">${C.table({
          caption: `Recent trades by ${name}`,
          rows: shown, layout: "cards",
          columns: [
            { key: "date", label: "Traded", render: (r) => fmtDate(r.date) },
            { key: "ticker", label: "Ticker", render: (r) => html`<span class="cell-row">${C.ticker(r.ticker)}${C.option(r)}${C.overlap(r)}</span>` },
            { key: "type", label: "Type", render: (r) => C.side(r.type) },
            { key: "amount", label: "Amount", num: true, render: (r) => fmtMoney(r.amount) },
            { key: "filed", label: "Disclosed", render: (r) => html`<span class="cell-row">${C.disclosed(r)}${C.filingLink(r)}</span>` },
            { key: "perf", label: "Since trade", num: true, render: (r) => C.perf(perfFor(r), r.type) }
          ]
        })}</div>
      </section>`;
}

export function renderProfile(person) {
  const { name, rows, leg } = person;
  const executive = rows[0]?.chamber === "Executive";
  return html`${profileHead(person)}
    <div class="drawer__body">
      ${!rows.length ? C.empty({ iconName: "users", title: "No trades found for this person" }) : html`
      ${profileStats(person, executive)}
      ${executive ? html`<section class="drawer__section"><h3>${icon("info", { size: 13 })}About these reports</h3><p class="is-muted">Executive branch reports are mostly scanned pages, read by software and cross-checked. Open the official filing before relying on a trade. Trades listed only in a yearly report aren't marked late, because some kinds never had to be reported sooner.${name === "Donald Trump" ? " Bonds and trades whose company name couldn't be tied to one stock symbol are left out." : ""}</p></section>` : ""}
      ${executive && !leg ? "" : html`<section class="drawer__section"><h3>${icon("landmark", { size: 13 })}Committees</h3>${committeeList(person)}</section>`}
      ${profileCharts(person)}
      ${recentTrades(person)}`}
    </div>`;
}

/** @param {(object|null|undefined)[]} perfs undefined = prices still loading, null = can't be priced */
export function profilePerfSummary(perfs) {
  if (!perfs.length) return { value: "—", sub: "No purchases", tone: "" };
  if (perfs.includes(undefined)) return { value: "…", sub: "Loading prices", tone: "" };
  const edges = perfs.filter(Boolean).map((p) => p.edge);
  if (!edges.length) return { value: "n/a", sub: "Prices unavailable", tone: "" };
  const typical = median(edges);
  const wins = edges.filter((e) => e > 0).length;
  return { value: fmtPts(typical), tone: typical >= 0 ? "is-pos" : "is-neg", sub: `Typical of ${edges.length} · ${Math.round((wins / edges.length) * 100)}% beat it` };
}
