import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { monthlyChart, monthlyTable } from "../charts.js";
import { fmtMoney, fmtInt, fmtDate, fmtMonth, fmtPct, plural } from "../../lib/format.js";
import { RULES } from "../../config.js";

const PARTY_NAME = { D: "Democrats", R: "Republicans", I: "Independents", "N/A": "Unknown party" };

function kpis(s, { rosterReady, loading, parties }) {
  if (loading) {
    return html`<div class="kpis">${Array.from({ length: 5 }, () => html`<div class="card kpi"><span class="skel" style="width:60%;height:12px"></span><span class="skel" style="width:45%;height:24px;margin-top:10px"></span><span class="skel" style="width:70%;height:10px;margin-top:8px"></span></div>`)}</div>`;
  }
  const buyShare = s.volume ? s.buyVol / s.volume : 0;
  return html`<div class="kpis">
    ${C.kpi({ label: "Trades", iconName: "list", value: fmtInt(s.count), sub: s.count ? `${fmtInt(s.buys)} buys · ${fmtInt(s.sells)} sells` : "No trades" })}
    ${C.kpi({
      label: "Est. volume", iconName: "chart", value: fmtMoney(s.volume),
      sub: s.volume ? `${Math.round(buyShare * 100)}% buys · ${Math.round((1 - buyShare) * 100)}% sells` : "—",
      meter: s.volume ? [{ share: buyShare, color: "var(--buy)" }, { share: 1 - buyShare, color: "var(--sell)" }] : null
    })}
    ${C.kpi({ label: "Members", iconName: "users", value: fmtInt(s.members), sub: ["D", "R", "I"].map((k) => [parties.find((p) => p.party === k)?.memberCount, k]).filter(([n]) => n).map(([n, k]) => `${n} ${k}`).join(" · ") })}
    ${C.kpi({
      label: "Disclosed late", iconName: "clock", value: s.lateShare === null ? "—" : fmtPct(s.lateShare, 0).replace("+", ""),
      sub: s.known ? `${fmtInt(s.late)} trades · median ${s.medianDelay} days` : "This source has no filing dates",
      meter: s.known ? [{ share: s.late / s.known, color: "var(--warn)" }] : null
    })}
    ${C.kpi({
      label: "Committee overlap", iconName: "scale", value: rosterReady ? fmtInt(s.overlap) : "…",
      sub: rosterReady ? "trades in industries they oversee" : "Loading committee data…"
    })}
  </div>`;
}

function partyCard(parties) {
  const max = Math.max(1, ...parties.map((p) => p.buy + p.sell));
  const order = ["D", "R", "I", "N/A"];
  const sorted = parties.slice().sort((a, b) => order.indexOf(a.party) - order.indexOf(b.party));
  return html`<section class="card" aria-labelledby="party-title">
    <div class="card__head"><div><h2 class="card__title" id="party-title">${icon("users", { size: 15 })}By party</h2><p class="card__sub">Estimated buy and sell volume</p></div></div>
    <div class="card__body">
      ${sorted.length ? html`<div class="hbars">${sorted.map((p) => html`<div class="hbar">
        <div class="hbar__head">${C.party(p.party)}<span>${PARTY_NAME[p.party]}</span><span class="meta">${plural(p.memberCount, "member")} · ${plural(p.n, "trade")}</span></div>
        <div class="hbar__track" role="img" aria-label="${PARTY_NAME[p.party]}: ${fmtMoney(p.buy)} bought, ${fmtMoney(p.sell)} sold">
          <span class="b" style="width:${((p.buy / max) * 100).toFixed(2)}%"></span><span class="s" style="width:${((p.sell / max) * 100).toFixed(2)}%"></span>
        </div>
        <div class="hbar__vals"><span>${fmtMoney(p.buy)} bought</span><span>${fmtMoney(p.sell)} sold</span></div>
      </div>`)}</div>
      <div class="legend" style="margin-top:14px"><span class="legend__item"><span class="swatch swatch--buy"></span>Buys</span><span class="legend__item"><span class="swatch swatch--sell"></span>Sells</span></div>`
      : C.empty({ title: "No trades", small: true })}
    </div>
  </section>`;
}

function consensusCard(items, anchor) {
  return html`<section class="card" aria-labelledby="cons-title" style="margin-bottom:var(--space-4)">
    <div class="card__head"><div><h2 class="card__title" id="cons-title">${icon("trend", { size: 15 })}Consensus buys</h2>
      <p class="card__sub">Tickers bought by ${RULES.consensusMinMembers} or more members in the ${RULES.consensusWindowDays} days to ${anchor ? fmtDate(anchor) : "—"}</p></div></div>
    <div class="card__body">
      ${items.length ? html`<div class="tiles">${items.slice(0, 6).map((c) => html`<div class="tile">
        <div class="tile__top">${C.ticker(c.ticker)}<span class="tile__company" title="${c.company}">${c.company || ""}</span></div>
        <div class="tile__stat"><strong>${plural(c.memberCount, "member")}</strong><span>${fmtMoney(c.volume)} bought</span></div>
        <div class="tile__members">
          <div class="avatars" aria-hidden="true">${c.memberList.slice(0, 4).map((m) => html`<span class="avatar avatar--${m.party.replace("/", "")}" title="${m.name}">${C.initials(m.name)}</span>`)}${c.memberCount > 4 ? html`<span class="avatar avatar--more">+${c.memberCount - 4}</span>` : ""}</div>
          <span class="tile__names">${c.memberList.slice(0, 2).map((m) => m.name).join(", ")}${c.memberCount > 2 ? ` +${c.memberCount - 2}` : ""}</span>
        </div>
      </div>`)}</div>`
      : C.empty({ iconName: "trend", title: "No clusters in this window", text: "Try a wider date range or fewer filters.", small: true })}
    </div>
  </section>`;
}

function topTable(top, { watchlist, sort }) {
  const max = Math.max(1, ...top.map((t) => t.volume));
  const columns = [
    { key: "rank", label: "#", num: true, render: (t) => html`<span class="rank">${t.rank}</span>` },
    { key: "ticker", label: "Ticker", render: (t) => html`<span class="cell-row">${C.star(t.ticker, watchlist.has(t.ticker))}${C.ticker(t.ticker)}</span>` },
    { key: "company", label: "Asset", render: (t) => html`<span class="asset" title="${t.company}">${t.company || "—"}</span>` },
    { key: "memberCount", label: "Members", num: true, render: (t) => fmtInt(t.memberCount) },
    { key: "buys", label: "Buys / Sells", num: true, render: (t) => html`<span class="t-buy">${t.buys}</span> <span class="is-muted">/</span> <span class="t-sell">${t.sells}</span>` },
    { key: "net", label: "Net flow", num: true, title: "Estimated buy volume minus sell volume", render: (t) => html`<span class="${t.net >= 0 ? "is-pos" : "is-neg"}">${t.net >= 0 ? "+" : ""}${fmtMoney(t.net)}</span>` },
    { key: "volume", label: "Est. volume", num: true, render: (t) => html`<span class="volbar"><span class="volbar__track" aria-hidden="true"><span class="b" style="width:${((t.buyVol / max) * 100).toFixed(1)}%"></span><span class="s" style="width:${((t.sellVol / max) * 100).toFixed(1)}%"></span></span>${fmtMoney(t.volume)}</span>` },
    { key: "last", label: "Last trade", num: true, render: (t) => html`<span class="is-muted">${fmtDate(t.last)}</span>` }
  ];
  return C.table({ columns, rows: top, sort, sortAction: "sort-top", caption: "Most traded tickers", layout: "compact" });
}

export function renderOverview(ctx) {
  const { summary, monthly, parties, consensus, top, anchor, chartWidth, chartMode, loading } = ctx;
  return html`
    ${kpis(summary, ctx)}
    <div class="grid-2">
      <section class="card" aria-labelledby="activity-title">
        <div class="card__head">
          <div><h2 class="card__title" id="activity-title">${icon("chart", { size: 15 })}Trading activity</h2>
          <p class="card__sub">Estimated monthly volume · ${monthly.length ? `${fmtMonth(monthly[0].ym)} – ${fmtMonth(monthly[monthly.length - 1].ym)}` : "—"}</p></div>
          <div class="card__actions">
            <div class="legend header-hide-sm"><span class="legend__item"><span class="swatch swatch--buy"></span>Buys</span><span class="legend__item"><span class="swatch swatch--sell"></span>Sells</span></div>
            <button type="button" class="icon-btn" data-action="toggle-chart-mode" aria-pressed="${chartMode === "table" ? "true" : "false"}" title="${chartMode === "table" ? "Show chart" : "Show as table"}" aria-label="${chartMode === "table" ? "Show chart" : "Show as table"}">${icon(chartMode === "table" ? "chart" : "table", { size: 16 })}</button>
          </div>
        </div>
        <div class="card__body">
          ${loading ? html`<span class="skel" style="height:250px"></span>`
            : !monthly.some((m) => m.buy || m.sell) ? C.empty({ iconName: "chart", title: "No activity in this range" })
            : chartMode === "table" ? monthlyTable(monthly)
            : html`<div class="chart-wrap" id="monthlyChart">${monthlyChart(monthly, { width: chartWidth })}</div>`}
        </div>
      </section>
      ${partyCard(parties)}
    </div>
    ${consensusCard(consensus, anchor)}
    <section class="card" aria-labelledby="top-title">
      <div class="card__head"><div><h2 class="card__title" id="top-title">${icon("trophy", { size: 15 })}Most traded</h2>
        <p class="card__sub">Top 20 by estimated dollar volume. Select a ticker to see only its trades.</p></div></div>
      <div class="card__body--flush">${loading ? C.table({ columns: Array.from({ length: 8 }, () => ({ label: "" })), rows: [], loading: true }) : topTable(top, ctx)}</div>
    </section>`;
}
