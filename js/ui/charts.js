// Hand-rolled SVG charts (no dependencies). Thin marks, recessive grid, hover layer,
// and a table alternative for every chart.
import { html, raw } from "../lib/html.js";
import { fmtMoney, fmtMonth, fmtInt } from "../lib/format.js";

function niceStep(max, targetTicks = 3) {
  if (max <= 0) return 1;
  const raw0 = max / targetTicks;
  const mag = 10 ** Math.floor(Math.log10(raw0));
  const n = raw0 / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

/** Bar anchored to the baseline at y0, rounded only at its free end. */
function bar(x, y0, w, h, up, cls) {
  if (h <= 0.5) return "";
  const r = Math.min(3, w / 2, h);
  const y1 = up ? y0 - h : y0 + h;
  const d = up
    ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
  return `<path class="${cls}" d="${d}"/>`;
}

/**
 * Mirrored monthly bars: buys above the baseline, sells below. One shared scale, so
 * heights are comparable in both directions.
 */
export function monthlyChart(data, { width = 760, height = 250 } = {}) {
  const m = { top: 14, right: 6, bottom: 26, left: 52 };
  const W = Math.max(320, Math.round(width));
  const H = height;
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const maxBuy = Math.max(0, ...data.map((d) => d.buy));
  const maxSell = Math.max(0, ...data.map((d) => d.sell));
  const step = niceStep(Math.max(maxBuy, maxSell, 1), 2);
  // Grid lines sit on round numbers, but the scale stops just past the tallest bar.
  const topMax = Math.max(maxBuy * 1.06, step / 2);
  const botMax = Math.max(maxSell * 1.06, step / 2);
  const axis = (v) => fmtMoney(v).replace(".0", "");
  const scale = ih / (topMax + botMax);
  const y0 = m.top + topMax * scale;
  const band = iw / data.length;
  const bw = Math.max(1.5, Math.min(26, band * 0.68));

  let grid = "";
  for (let v = step; v <= topMax + 1e-9; v += step) {
    const y = y0 - v * scale;
    grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${y}" y2="${y}"/><text x="${m.left - 8}" y="${y + 3.5}" text-anchor="end">${axis(v)}</text>`;
  }
  for (let v = step; v <= botMax + 1e-9; v += step) {
    const y = y0 + v * scale;
    grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${y}" y2="${y}"/><text x="${m.left - 8}" y="${y + 3.5}" text-anchor="end">−${axis(v)}</text>`;
  }

  // Long spans get a label each January ("2019"); short ones name the month.
  const room = Math.max(2, Math.floor(iw / 58));
  const byYear = data.length > 36;
  const every = Math.ceil((byYear ? data.length / 12 : data.length) / room);
  const labelAt = (d, i) => byYear
    ? (d.ym.endsWith("-01") && (+data[data.length - 1].ym.slice(0, 4) - +d.ym.slice(0, 4)) % every === 0 ? d.ym.slice(0, 4) : "")
    : ((data.length - 1 - i) % every === 0 ? fmtMonth(d.ym, { short: true }) : "");
  let cols = "";
  data.forEach((d, i) => {
    const cx = m.left + band * i + band / 2;
    const x = cx - bw / 2;
    cols += `<g class="col" data-i="${i}"><rect class="hit" x="${m.left + band * i}" y="${m.top}" width="${band}" height="${ih}"/>${bar(x, y0 - 1, bw, d.buy * scale - 1, true, "bar-buy")}${bar(x, y0 + 1, bw, d.sell * scale - 1, false, "bar-sell")}</g>`;
    const label = labelAt(d, i);
    if (label) cols += `<text x="${Math.min(cx, W - 20)}" y="${H - 7}" text-anchor="middle">${label}</text>`;
  });

  return raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Monthly buy and sell volume, ${data.length} months">
    <g class="grid">${grid}</g>
    <line class="zero" x1="${m.left}" x2="${W - m.right}" y1="${y0}" y2="${y0}"/>
    ${cols}
  </svg>`);
}

export function monthlyTip(d) {
  return html`<div class="chart-tip__title">${fmtMonth(d.ym)}</div>
    <div class="chart-tip__row"><span class="swatch swatch--buy"></span>Buys · ${fmtInt(d.nBuy)}<strong>${fmtMoney(d.buy)}</strong></div>
    <div class="chart-tip__row"><span class="swatch swatch--sell"></span>Sells · ${fmtInt(d.nSell)}<strong>${fmtMoney(d.sell)}</strong></div>`;
}

export function monthlyTable(data) {
  return html`<div class="table-wrap" style="max-height:250px;overflow:auto"><table class="data">
    <caption class="sr-only">Monthly buy and sell volume</caption>
    <thead><tr><th scope="col">Month</th><th scope="col" class="num">Buys</th><th scope="col" class="num">Buy $</th><th scope="col" class="num">Sells</th><th scope="col" class="num">Sell $</th></tr></thead>
    <tbody>${data.slice().reverse().map((d) => html`<tr><td>${fmtMonth(d.ym)}</td><td class="num">${fmtInt(d.nBuy)}</td><td class="num">${fmtMoney(d.buy)}</td><td class="num">${fmtInt(d.nSell)}</td><td class="num">${fmtMoney(d.sell)}</td></tr>`)}</tbody>
  </table></div>`;
}

/** Wire a hover tooltip onto a rendered chart container. */
export function attachChartTips(container, getDatum, renderTip) {
  const svg = container.querySelector("svg.chart");
  if (!svg) return;
  let tip = container.querySelector(".chart-tip");
  if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; tip.hidden = true; container.appendChild(tip); }
  let active = null;
  const clear = () => { tip.hidden = true; svg.classList.remove("is-hovering"); active?.classList.remove("is-active"); active = null; };
  svg.addEventListener("pointermove", (e) => {
    const col = e.target.closest?.("g.col");
    if (!col) return clear();
    if (col !== active) {
      active?.classList.remove("is-active");
      active = col;
      col.classList.add("is-active");
      svg.classList.add("is-hovering");
      tip.innerHTML = String(renderTip(getDatum(+col.dataset.i)));
      tip.hidden = false;
    }
    const box = container.getBoundingClientRect();
    const hit = col.querySelector(".hit").getBoundingClientRect();
    const x = Math.min(Math.max(hit.left + hit.width / 2 - box.left, 90), box.width - 90);
    tip.style.left = `${x}px`;
    tip.style.top = `${Math.max(0, e.clientY - box.top)}px`;
  });
  svg.addEventListener("pointerleave", clear);
}

/** Small area sparkline. */
export function sparkline(values, { width = 260, height = 44 } = {}) {
  if (!values || values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const sx = (width - 2) / (values.length - 1);
  const pts = values.map((v, i) => [1 + i * sx, 3 + (1 - (v - min) / range) * (height - 6)]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const up = values[values.length - 1] >= values[0];
  const color = up ? "var(--pos)" : "var(--neg)";
  const id = `sg${Math.random().toString(36).slice(2, 8)}`;
  return raw(`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${line}L${width - 1},${height}L1,${height}Z" fill="url(#${id})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="1.75" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
  </svg>`);
}
