// Desk: a simulator. Test trading ideas on a made-up market, with a judge that allows for luck.
import { html, raw } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { biggest, BUILD_DAYS, FASTS, gate, LIMITS, SLOWS } from "../../core/desk.js";
import { fmtInt, fmtUSD, plural } from "../../lib/format.js";
import { REPO_URL } from "../../config.js";

const pct = (x) => (x > 0.995 && x < 1 ? "over 99%" : x > 0 && x < 0.005 ? "under 1%" : `${Math.round(x * 100)}%`);

/** "momentum_5_-1" in words. */
export function ruleWords(name) {
  const [kind, a, b, c] = name.split("_");
  if (kind === "momentum") return `${b === "1" ? "Follow" : "Bet against"} the last ${a === "1" ? "day" : `${a} days`}`;
  return `${c === "1" ? "Follow" : "Bet against"} the ${a}-day over ${b}-day average`;
}

const select = (key, value, options, label) => html`<label class="whatif__field"><span>${label}</span><select class="input" data-change="desk" data-key="${key}">${options.map(([id, text]) =>
  String(id) === String(value) ? html`<option value="${id}" selected>${text}</option>` : html`<option value="${id}">${text}</option>`)}</select></label>`;

function picker({ kind, days, fast, slow, side }, over) {
  return html`<div class="whatif__controls desk__picker">
    ${select("side", side, [[1, "Follow it"], [-1, "Bet against it"]], "When there's a trend")}
    ${select("kind", kind, [["momentum", "Price against an earlier day"], ["cross", "Short against long average"]], "Spot the trend by")}
    ${kind === "momentum" ? html`<label class="whatif__field"><span>Days back (1 to 200)</span><input class="input" type="text" inputmode="numeric" maxlength="3" data-change="desk" data-key="days" value="${days}" autocomplete="off"></label>`
      : html`${select("fast", fast, FASTS.map((n) => [n, `${n} days`]), "Short average")}${select("slow", slow, SLOWS.map((n) => [n, `${n} days`]), "Long average")}`}
    <div class="desk__buttons">
      <button type="button" class="btn btn--primary" data-action="desk-test" ${over ? raw("disabled") : ""}>Test this idea</button>
      <button type="button" class="btn" data-action="desk-random" ${over ? raw("disabled") : ""}>${icon("dice", { size: 14 })}Random idea</button>
      <button type="button" class="btn" data-action="desk-all" ${over ? raw("disabled") : ""}>${icon("bolt", { size: 14 })}Try all 2,000</button>
    </div></div>`;
}

/** Growth of $10,000. The sealed years stay blank until an idea earns its look. */
function chart({ points, days, opened, label, width }) {
  const W = Math.max(300, Math.round(width)), H = 230, m = { l: 52, r: 8, t: 14, b: 26 };
  const x = (t) => m.l + (t / (days - 1)) * (W - m.l - m.r);
  const values = points.map((p) => p.value), low = Math.min(10000, ...values), high = Math.max(10000, ...values);
  const pad = (high - low || 1000) * 0.08, y = (v) => m.t + ((high + pad - v) / (high - low + 2 * pad)) * (H - m.t - m.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const cut = x(BUILD_DAYS), years = [2, 4, 6, 8, 10].filter((n) => W > 480 || n !== 8);
  const ticks = [low, 10000, high].filter((v, i, all) => all.findIndex((o) => Math.abs(y(o) - y(v)) < 16) === i);
  return html`<div class="chart-wrap">${raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}">
    <rect class="desk__sealed" x="${cut}" y="${m.t}" width="${W - m.r - cut}" height="${H - m.t - m.b}"/>
    <g class="grid">${ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">$${(v / 1000).toFixed(v < 1e5 ? 1 : 0)}k</text>`).join("")}
    ${years.map((n) => `<text x="${x(n * 252 - 1)}" y="${H - 8}" text-anchor="${n === 10 ? "end" : "middle"}">year ${n}</text>`).join("")}</g>
    <text class="desk__label" x="${(cut + W - m.r) / 2}" y="${H - m.b - 10}" text-anchor="middle">${opened ? "Opened" : "Sealed"}</text>
    ${line ? `<path class="line line-you" d="${line}"/>` : ""}</svg>`)}</div>`;
}

/** The idea's score next to what luck alone would reach. */
function meter(r) {
  const max = Math.max(r.score, r.bar) * 1.15 || 1, at = (v) => Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1);
  return html`<div class="desk__meter" role="img" aria-label="${`Score ${r.score.toFixed(2)}, luck bar ${r.bar.toFixed(2)}`}">
    <div class="desk__track"><span class="${r.sealed !== null ? "is-over" : ""}" data-css="width:${at(r.score)}%"></span><i data-css="left:${at(r.bar)}%"></i></div>
    <div class="desk__scale"><span>This idea: <strong>${r.score.toFixed(2)}</strong></span><span>Luck alone: <strong>${r.bar.toFixed(2)}</strong></span></div></div>`;
}

function result(r) {
  if (!r) return html`<p class="desk__said">Test an idea to see how it would have done. Every test counts, so the bar goes up each time.</p>`;
  const head = r.passed ? ["Paper trade it", "is-pos"] : r.sealed !== null ? ["Rejected after its one look", "is-neg"] : ["Rejected", "is-neg"];
  const why = r.passed ? `It beat luck, and scored ${r.sealed.toFixed(2)} on the sealed years. That's at least half its earlier score.`
    : r.sealed !== null ? `It beat luck, but only scored ${r.sealed.toFixed(2)} on the years it had never seen.`
      : r.score <= 0 ? "It lost money for its risk, before luck even comes into it." : `The judge is ${pct(r.confidence)} sure this is better than luck. It needs to be more than 95% sure, so the last three years stay sealed.`;
  return html`<div class="desk__result"><p class="desk__verdict ${head[1]}">${icon(r.passed ? "check" : "x", { size: 18 })}${head[0]}</p>
    <p class="desk__said"><strong>${ruleWords(r.name)}</strong>${r.searched > 1 ? ` was the best of ${fmtInt(r.searched)}` : ""}. ${why}</p>${meter(r)}</div>`;
}

function game({ desk, last, points, days, edge, width }) {
  const n = desk.record.length ? desk.record[desk.record.length - 1].tries : 0;
  const end = points.length ? points[points.length - 1].value : 0;
  return html`<section class="card whatif" aria-labelledby="desk-title"><h2 id="desk-title">Is it skill, or luck?</h2>
      <p>This made-up market has ten years of prices. Half of these markets hide a real pattern, and half are pure noise. Try trading ideas and see if the judge believes you.</p>
      ${picker(desk.idea, desk.revealed)}</section>
    <div class="grid-2 desk__grid">
      <section class="card" aria-labelledby="desk-chart"><div class="card__head"><div><h3 class="card__title" id="desk-chart">${icon("chart", { size: 15 })}Market ${desk.market}</h3>
        <p class="card__sub">${last ? `$10,000 became ${fmtUSD(end)}${last.sealed === null ? " in seven years" : " in ten years"}` : "What $10,000 would have become"}</p></div>
        <div class="card__actions"><button type="button" class="btn btn--sm" data-action="desk-reveal" ${desk.revealed || !n ? raw("disabled") : ""}>Reveal the answer</button><button type="button" class="btn btn--sm" data-action="desk-new">New market</button></div></div>
        <div class="card__body">${desk.revealed ? html`<p class="desk__answer" role="status">${icon(edge ? "check" : "info", { size: 16 })}<span>${edge
          ? html`<strong>There was a real pattern.</strong> A fifth of each day's move carried over to the next day, so "Follow the last day" works here.`
          : html`<strong>There was nothing to find.</strong> These prices are pure noise. Any idea that looked good was luck.`}</span></p>` : ""}
          ${chart({ points, days, opened: last !== undefined && last.sealed !== null, width, label: last ? `${ruleWords(last.name)}: $10,000 became ${fmtUSD(end)}` : "Empty until you test an idea" })}</div></section>
      <section class="card" aria-labelledby="desk-judge"><div class="card__head"><div><h3 class="card__title" id="desk-judge">${icon("scale", { size: 15 })}The judge</h3><p class="card__sub">${plural(n, "idea")} on the record</p></div></div>
        <div class="card__body" aria-live="polite">${result(last)}</div></section>
    </div>`;
}

const RECORD = [
  { key: "tries", label: "Tries so far", num: true, sortable: false, render: (r) => fmtInt(r.tries) },
  { key: "idea", label: "Idea", sortable: false, render: (r) => html`${ruleWords(r.name)}${r.searched > 1 ? html` <span class="is-muted">(best of ${fmtInt(r.searched)})</span>` : ""}` },
  { key: "score", label: "Score", num: true, sortable: false, title: "Sharpe ratio: average gain divided by how bumpy it is, per year", render: (r) => r.score.toFixed(2) },
  { key: "bar", label: "Luck alone", num: true, sortable: false, render: (r) => r.bar.toFixed(2) },
  { key: "sure", label: "Sure it's real", num: true, sortable: false, render: (r) => pct(r.confidence) },
  { key: "verdict", label: "Verdict", sortable: false, render: (r) => (r.passed ? html`<span class="is-pos">Paper trade</span>` : html`<span class="is-neg">Reject</span>`) }
];

// From desk/experiment.py table: 100 made-up markets for each number.
const FOUND = [["Medium pattern (15%)", 85, 28], ["Weak pattern (10%)", 28, 3], ["No pattern at all", 0, 0]];
const lesson = html`<section class="card" aria-labelledby="desk-lesson"><div class="card__head"><div><h3 class="card__title" id="desk-lesson">${icon("layers", { size: 15 })}Fewer ideas find more</h3>
    <p class="card__sub">How often the judge said "real", in 100 made-up markets each</p></div></div>
  <div class="card__body desk__found">${FOUND.map(([label, few, many]) => html`<div><strong>${label}</strong>
    ${[["20 ideas", few, "o"], ["2,000 ideas", many, "w"]].map(([who, v, tone]) => html`<div class="desk__bar"><span>${who}</span><span class="bars__track"><span class="${tone}" data-css="width:${v}%"></span></span><span>${v}%</span></div>`)}</div>`)}
    <p class="desk__said">In the first two rows the pattern was there every time. Trying 2,000 ideas mostly buried it, because each extra idea raises the bar for the good one.</p></div></section>`;

function money(g) {
  const n = Object.fromEntries(["equity", "entry", "stop", "qty", "open", "pnl"].map((k) => [k, g[k].trim() === "" ? NaN : Number(g[k].replace(/[$,]/g, ""))]));
  const why = gate({ ...n, kill: g.kill });
  const most = n.stop > 0 && n.stop < n.entry && n.equity > 0 ? biggest(n) : null;
  const field = (key, label) => html`<label class="whatif__field"><span>${label}</span><input class="input" type="text" inputmode="decimal" maxlength="12" data-input="gate" data-key="${key}" value="${g[key]}" autocomplete="off"></label>`;
  return html`<section class="card" aria-labelledby="desk-money"><div class="card__head"><div><h3 class="card__title" id="desk-money">${icon("sliders", { size: 15 })}The money gate</h3><p class="card__sub">Would the desk allow this order?</p></div></div>
    <div class="card__body"><div class="desk__fields">${field("equity", "Account ($)")}${field("entry", "Buy price ($)")}${field("stop", "Stop price ($)")}${field("qty", "Shares")}${field("open", "Positions already open")}${field("pnl", "Today's gain or loss ($)")}</div>
      <button type="button" class="btn desk__kill" data-action="desk-kill" aria-pressed="${g.kill ? "true" : "false"}">${icon("pause", { size: 14 })}KILL switch: ${g.kill ? "on" : "off"}</button>
      <div role="status"><p class="desk__verdict ${why ? "is-neg" : "is-pos"}">${icon(why ? "x" : "check", { size: 18 })}${why ? "Blocked" : "Allowed"}</p>
      <p class="desk__said">${why ? `${why[0].toUpperCase()}${why.slice(1)}.` : `${plural(n.qty, "share")} for ${fmtUSD(n.qty * n.entry)}. If the stop is hit you lose about ${fmtUSD(n.qty * (n.entry - n.stop))}.`}${most === null ? "" : ` The most you could buy here is ${plural(most, "share")}.`}</p></div>
      <ul class="desk__rules"><li>Risk ${LIMITS.risk * 100}% of the account at most</li><li>Put ${LIMITS.cap * 100}% in one stock at most</li><li>${LIMITS.open} positions at most</li><li>Stop for the day at ${LIMITS.dayStop * 100}% down</li></ul></div></section>`;
}

const real = html`<section class="card whatif__notes" aria-labelledby="desk-real"><h3 id="desk-real">Running the real desk</h3><ul>
  <li>This page is a simulator. It uses made-up prices and can't place any order.</li>
  <li>The full desk runs on your own computer with a free Alpaca paper account, which uses pretend money. <a href="${REPO_URL}/tree/main/desk" target="_blank" rel="noopener noreferrer">Code and setup steps</a></li>
  <li>At night an AI suggests up to three ideas. It gets no tools and no keys. You run the referee in the morning, and most mornings it says no.</li>
  <li>A pass means "worth trying with pretend money", not that it will make money. This isn't investment advice.</li>
  <li>The design comes from <a href="https://x.com/imryven/status/2136170259040133551" target="_blank" rel="noopener noreferrer">an article by Ryven</a>. The code here was written separately.</li>
</ul></section>`;

export function renderDesk(v) {
  const shown = [...v.desk.record].reverse().slice(0, 10);
  return html`${game(v)}
    ${shown.length ? html`<section class="card desk__record" aria-labelledby="desk-record"><div class="card__head"><div><h3 class="card__title" id="desk-record">${icon("list", { size: 15 })}The record</h3><p class="card__sub">Nothing gets erased. That's the point.</p></div>
      <div class="card__actions"><button type="button" class="btn btn--sm" data-action="export-view">${icon("download", { size: 14 })}Export</button></div></div>
      <div class="card__body--flush">${C.table({ columns: RECORD, rows: shown, caption: "Ideas tested on this market, newest first", layout: "desk" })}</div></section>` : ""}
    <div class="grid-even desk__grid">${lesson}${money(v.desk.gate)}</div>${real}`;
}
