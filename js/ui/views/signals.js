// The "Top 5 buy signals" card, with its track record right beside it.
import { html } from "../../lib/html.js";
import { icon } from "../icons.js";
import * as C from "../components.js";
import { fmtDate, fmtInt, fmtMoney, fmtPct, fmtPts, plural, signClass } from "../../lib/format.js";
import { RULES } from "../../config.js";

const S = RULES.signals;
const pct = (x) => `${Math.round(x * 100)}%`;

function pick(p, i, watchlist) {
  const overlap = p.buyers.filter((b) => b.committees.length);
  return html`<li class="signal">
    <span class="signal__rank" aria-label="Number ${i + 1}">${i + 1}</span>
    <div class="signal__main">
      <div class="signal__name">${C.ticker(p.ticker)}<strong title="${p.company}">${p.company}</strong>${C.star(p.ticker, watchlist.has(p.ticker))}</div>
      <p class="signal__why"><strong>${plural(p.buyers.length, "member")} bought</strong>, ${p.sellers.length ? `${fmtInt(p.sellers.length)} sold` : "none sold"} · about ${fmtMoney(p.bought)}${overlap.length ? html` · <span class="flag flag--overlap" title="${overlap.map((b) => `${b.name}: ${b.committees.join(", ")}`).join("\n")}">${icon("scale", { size: 12 })}Committee overlap</span>` : ""}</p>
      <div class="signal__who">${p.buyers.map((b) => html`<span>${C.member(b.name)}${C.party(b.party)}${C.filingLink(b)}</span>`)}</div>
    </div>
    <div class="signal__price"><strong>$${p.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
      ${p.since === null ? "" : html`<span class="${signClass(p.since)}">${fmtPct(p.since)}</span><small>since first disclosed ${fmtDate(p.firstDisclosed, { year: false })}</small>`}</div>
  </li>`;
}

function trackRecord(record, live) {
  const r = record.find((x) => x.hold === S.mainHold) ?? record[0];
  if (!r) return "";
  const verdict = r.picksAhead < 0.45 ? "Most picks lost to the market" : r.picksAhead <= 0.55 ? "Each pick was about a coin flip" : "Most picks beat the market";
  return html`<aside class="signals__record" aria-labelledby="record-title">
    <h3 id="record-title">Has this list worked?</h3>
    <p class="signals__verdict">${verdict}.</p>
    <p>We tested the same rule on every month since ${S.testFromYear}, using only what was public then, against the S&amp;P 500.</p>
    <table><caption class="sr-only">Past results of the top 5 list</caption>
      <thead><tr><th scope="col">Held for</th><th scope="col">Picks that beat it</th><th scope="col">Average gap</th></tr></thead>
      <tbody>${record.map((x) => html`<tr><td>${x.hold} months</td><td>${pct(x.picksAhead)}</td><td class="${signClass(x.average)}">${fmtPts(x.average)}</td></tr>`)}</tbody></table>
    ${live ? html`<h3 class="signals__live-title">Live record</h3><p>${live.priced ? html`Since ${fmtDate(live.since)}, <strong>${fmtInt(live.ahead)} of ${plural(live.priced, "pick")}</strong> ${live.ahead === 1 && live.priced === 1 ? "is" : "are"} ahead of the S&amp;P 500, by <strong class="${signClass(live.average)}">${fmtPts(live.average)}</strong> on average.${live.priced < 20 ? " Too few to mean much yet." : ""}` : `Started ${fmtDate(live.since)}. Every list is saved, and results show here once there are new prices.`}</p>` : ""}
    <p class="signals__more"><a href="about.html#signals">How this works</a></p>
  </aside>`;
}

/** One very active trader can be behind most of the list, which makes it less of a consensus. */
function sameBuyer(picks) {
  const n = new Map();
  for (const p of picks) for (const b of p.buyers) n.set(b.name, (n.get(b.name) ?? 0) + 1);
  const [name, count] = [...n].sort((a, b) => b[1] - a[1])[0];
  return count >= 3 ? `${name} is one of the buyers in ${count === picks.length ? `all ${count}` : `${count} of the ${picks.length}`}. ` : "";
}

export function renderSignals({ signals, watchlist }) {
  if (!signals?.picks?.length) return "";
  return html`<section class="card signals" aria-labelledby="signals-title">
    <div class="card__head"><div><h2 class="card__title" id="signals-title">${icon("trend", { size: 15 })}Top ${signals.picks.length} buy signals from Congress</h2>
      <p class="card__sub">Stocks members are buying more than selling, in the ${S.windowDays} days of disclosures to ${fmtDate(signals.asOf)}. The more stocks a member trades, the less their vote counts. Not affected by the filters.</p></div></div>
    <div class="signals__body">
      <ol class="signals__list">${signals.picks.map((p, i) => pick(p, i, watchlist))}</ol>
      ${trackRecord(signals.record, signals.live)}
    </div>
    <p class="card__foot signals__note">${sameBuyer(signals.picks)}This is a summary of what members disclosed, not advice to buy. Some of these trades are over a month old, and prices have moved since.</p>
  </section>`;
}
