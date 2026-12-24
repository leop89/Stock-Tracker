// "Latest": disclosures newest first, grouped by filing. This is the news: a trade only
// becomes public when it's disclosed, often weeks after it happened.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtMoney, fmtDate, fmtInt, plural } from "../../lib/format.js";
import { UI } from "../../config.js";

function disclosure(g, { open, isNew, following, watchlist, perfFor }) {
  const rows = open ? g.rows : g.rows.slice(0, UI.latestPreviewRows);
  const party = g.party.replace("/", "");
  return html`<article class="card disclosure ${isNew ? "is-new" : ""}">
    <header class="disclosure__head">
      <span class="drawer__avatar avatar--${party}" aria-hidden="true">${C.initials(g.member)}</span>
      <div class="disclosure__who">
        <h3>${C.member(g.member)}${C.party(g.party)}${C.follow(g.member, following.has(g.member))}${isNew ? html`<span class="flag flag--new">New</span>` : ""}</h3>
        <p>${g.chamber} · disclosed ${fmtDate(g.filed)} · ${plural(g.rows.length, "trade")} · about ${fmtMoney(g.volume)}</p>
      </div>
      <div class="disclosure__flags">
        ${g.late ? html`<span class="flag flag--late">${icon("clock", { size: 12 })}${g.late === g.rows.length ? "Late" : `${fmtInt(g.late)} late`}</span>` : ""}
        ${C.filingLink(g, { label: "Official filing" })}
      </div>
    </header>
    <ul class="disclosure__rows">${rows.map((t) => html`<li>
      ${C.side(t.type)}
      <span class="cell-row">${C.star(t.ticker, watchlist.has(t.ticker))}${C.ticker(t.ticker)}${C.option(t)}${C.overlap(t)}</span>
      <span class="asset" title="${t.company}">${t.company || "—"}</span>
      <span class="is-muted disclosure__date">${fmtDate(t.date)}</span>
      <span class="num">${fmtMoney(t.amount)}</span>
      <span class="num disclosure__perf">${C.perf(perfFor(t), t.type)}</span>
    </li>`)}</ul>
    ${g.rows.length > UI.latestPreviewRows ? html`<button type="button" class="btn btn--ghost btn--sm disclosure__more" data-action="toggle-disclosure" data-key="${g.key}" aria-expanded="${open ? "true" : "false"}">${open ? "Show less" : `Show all ${fmtInt(g.rows.length)} trades`}</button>` : ""}
  </article>`;
}

export function renderLatest({ groups, shown, open, isNew, newCount, loading, ...ctx }) {
  if (loading) return html`<div class="stack">${Array.from({ length: 4 }, () => html`<div class="card"><div class="card__body"><span class="skel" data-css="width:40%;height:16px"></span><span class="skel" data-css="width:85%;height:12px;margin-top:14px"></span><span class="skel" data-css="width:70%;height:12px;margin-top:10px"></span></div></div>`)}</div>`;
  return html`<div class="latest-head">
      <div><h2>Newly disclosed</h2><p>${newCount ? html`<strong>${plural(newCount, "new disclosure")}</strong> since your last visit.` : "Newest filings first. Trades often happened weeks earlier."}</p></div>
      <button type="button" class="btn" id="alertsBtn" data-action="open-menu" data-menu="alerts" aria-haspopup="menu" aria-expanded="false">${icon("bell", { size: 15 })}Get alerts</button>
    </div>
    ${groups.length ? html`<div class="stack">${groups.slice(0, shown).map((g) => disclosure(g, { ...ctx, open: open.includes(g.key), isNew: isNew(g) }))}</div>`
      : html`<section class="card">${C.empty({ iconName: "bell", title: "No disclosures match", text: "Loosen the filters above, or clear the search." })}</section>`}
    ${groups.length > shown ? html`<div class="latest-more"><button type="button" class="btn" data-action="more-latest">Show more</button><span class="pager__info">${fmtInt(shown)} of ${fmtInt(groups.length)}</span></div>` : ""}`;
}

/** Menu listing the alert feeds that fit what the visitor is looking at. */
export function alertsMenu({ feeds, canExport }) {
  return html`<div class="menu__label">Get alerts</div>
    <p class="menu__note">Paste a feed link into any feed reader app (Feedly, for example) and it tells you when there's something new. Updated once a day.</p>
    ${feeds.map((f) => html`<button type="button" role="menuitem" class="menu__item" data-action="copy-feed" data-value="${f.path}">${icon("bell", { size: 15 })}<span class="menu__text">${f.label}</span><span class="menu__hint">Copy link</span></button>`)}
    ${canExport ? html`<div class="menu__sep"></div>
      <button type="button" role="menuitem" class="menu__item" data-action="download-opml">${icon("download", { size: 15 })}<span class="menu__text">My whole watchlist</span><span class="menu__hint">File</span></button>
      <p class="menu__note">Import this file into your reader to follow everything you've starred.</p>`
      : html`<p class="menu__note">Star people or tickers to get feeds for just those.</p>`}`;
}
