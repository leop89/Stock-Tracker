// Compare two people side by side.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { areaLabel } from "../../data/areas.js";
import { fmtInt, fmtMoney, fmtPct, fmtPts, plural } from "../../lib/format.js";

const width = (x, max) => `${max ? ((x / max) * 100).toFixed(1) : 0}%`;

function picker(side, value) {
  const n = side === "a" ? "First person" : "Second person";
  return html`<label class="versus__pick"><span class="sr-only">${n}</span><input class="input" id="compare-${side}" list="compareList" value="${value}" placeholder="${n} (type a name)" autocomplete="off" spellcheck="false" data-change="compare" data-side="${side}"></label>`;
}

function person(p, typed) {
  if (!p) return html`<div class="versus__person is-empty"><span class="drawer__avatar" aria-hidden="true">?</span><p>${typed ? `No one called “${typed}” has trades here. Check the spelling, or pick from the list.` : "Pick a person"}</p></div>`;
  return html`<div class="versus__person"><span class="drawer__avatar avatar--${p.party.replace("/", "")}" aria-hidden="true">${C.initials(p.name)}</span>
    <div>${C.member(p.name)} ${C.party(p.party)}<p>${p.title || [p.chamber, p.state].filter(Boolean).join(" · ")}</p></div></div>`;
}

/** Mirrored bars: A grows left from the middle, B grows right. */
function mirror(title, iconName, rows, label, format) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  return html`<section class="card" aria-label="${title}"><div class="card__head"><h3 class="card__title">${icon(iconName, { size: 15 })}${title}</h3></div>
    <div class="card__body mirror">${rows.map((r) => html`<div class="mirror__row"><span class="mirror__val">${r.a ? format(r.a) : "—"}</span><span class="mirror__bar mirror__bar--a"><span data-css="width:${width(r.a, max)}"></span></span><span class="mirror__label">${label(r.key)}</span><span class="mirror__bar mirror__bar--b"><span data-css="width:${width(r.b, max)}"></span></span><span class="mirror__val">${r.b ? format(r.b) : "—"}</span></div>`)}</div></section>`;
}

export function renderCompare({ loading, typed, names, a, b, cmp, ideas }) {
  if (loading) return html`<section class="card"><div class="card__body"><span class="skel" data-css="height:300px"></span></div></section>`;
  const head = html`<section class="card versus" aria-labelledby="versus-title">
    <h2 id="versus-title">Compare two people</h2>
    <div class="versus__row"><div class="versus__side versus__side--a">${picker("a", a?.name ?? "")}${person(a, typed.a)}</div>
      <button type="button" class="versus__badge" data-action="swap-compare" aria-label="VS, swap the two people" title="Swap">VS</button>
      <div class="versus__side versus__side--b">${picker("b", b?.name ?? "")}${person(b, typed.b)}</div></div>
    <datalist id="compareList">${names.map((n) => html`<option value="${n}"></option>`)}</datalist>
    <div class="versus__ideas"><span>Try</span>${ideas.map(([x, y]) => html`<button type="button" class="btn btn--sm" data-action="compare-pair" data-a="${x}" data-b="${y}">${x} vs ${y}</button>`)}<button type="button" class="btn btn--sm" data-action="compare-random">${icon("dice", { size: 14 })}Random pair</button></div>
  </section>`;
  if (!a || !b) return head;
  if (!a.s.count && !b.s.count) return html`${head}<section class="card">${C.empty({ iconName: "users", title: "No trades by either in this view", text: "Loosen the filters above." })}</section>`;

  const share = (x) => (x === null ? "—" : fmtPct(x, 0).replace("+", ""));
  const edge = (p) => (p === undefined ? "…" : p === null ? "—" : fmtPts(p));
  // [label, A text, B text, A number, B number]; the larger number is highlighted when that means something
  const facts = [
    ["Trades", fmtInt(a.s.count), fmtInt(b.s.count), a.s.count, b.s.count],
    ["Est. volume", fmtMoney(a.s.volume), fmtMoney(b.s.volume), a.s.volume, b.s.volume],
    ["Buys", fmtInt(a.s.buys), fmtInt(b.s.buys), a.s.buys, b.s.buys],
    ["Sells", fmtInt(a.s.sells), fmtInt(b.s.sells), a.s.sells, b.s.sells],
    ["Different stocks", fmtInt(cmp.stocksA), fmtInt(cmp.stocksB), cmp.stocksA, cmp.stocksB],
    ["Typical buy vs S&P 500", edge(a.edge), edge(b.edge), a.edge ?? null, b.edge ?? null],
    ["Typical days to disclose", a.s.medianDelay ?? "—", b.s.medianDelay ?? "—", null, null],
    ["Disclosed late", share(a.s.lateShare), share(b.s.lateShare), null, null],
    ["Committee overlap", fmtInt(a.s.overlap), fmtInt(b.s.overlap), null, null]
  ];
  const lead = (x, y) => (x !== null && y !== null && x > y ? "is-ahead" : "");
  return html`<div class="stack">${head}
    <section class="card" aria-label="Side by side"><table class="facts"><caption class="sr-only">${a.name} and ${b.name} side by side</caption>
      <thead class="sr-only"><tr><th scope="col">${a.name}</th><th scope="col">Measure</th><th scope="col">${b.name}</th></tr></thead>
      <tbody>${facts.map(([label, x, y, nx, ny]) => html`<tr><td class="${lead(nx, ny)}">${x}</td><th scope="row">${label}</th><td class="${lead(ny, nx)}">${y}</td></tr>`)}</tbody></table></section>
    <div class="grid-even">${mirror("Volume by year", "calendar", cmp.years, (k) => k, fmtMoney)}${mirror("Volume by industry", "layers", cmp.areas, areaLabel, fmtMoney)}</div>
    <section class="card" aria-labelledby="shared-title"><div class="card__head"><div><h3 class="card__title" id="shared-title">${icon("link", { size: 15 })}Stocks they've both traded</h3><p class="card__sub">${plural(cmp.shared.length, "stock")} in common${cmp.shared.length > 15 ? ", top 15 shown" : ""}</p></div></div>
      <div class="card__body--flush">${C.table({ caption: "Stocks both people traded", rows: cmp.shared.slice(0, 15), layout: "shared", emptyState: C.empty({ title: "Nothing in common", small: true }), columns: [
        { key: "ticker", label: "Ticker", render: (s) => C.ticker(s.ticker) },
        { key: "company", label: "Company", render: (s) => html`<span class="asset" title="${s.company}">${s.company || "—"}</span>` },
        ...[["a", a.name], ["b", b.name]].map(([k, name]) => ({ key: k, label: name, num: true, render: (s) => html`<span class="t-buy">${s[k].buys}</span> bought, <span class="t-sell">${s[k].sells}</span> sold` }))
      ] })}</div></section>
  </div>`;
}
