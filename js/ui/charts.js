// Hand-rolled SVG charts (no dependencies). Thin marks, recessive grid, hover layer,
// and a table alternative for every chart.
import { html, raw, mount } from "../lib/html.js";
import { fmtMoney, fmtMonth, fmtInt, fmtUSD, plural } from "../lib/format.js";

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

/** x-axis labels: each January ("2019") on long spans, month names on short ones. */
function monthLabels(data, iw) {
  const room = Math.max(2, Math.floor(iw / 58));
  const byYear = data.length > 36;
  const every = Math.ceil((byYear ? data.length / 12 : data.length) / room);
  return (d, i) => byYear
    ? (d.ym.endsWith("-01") && (+data[data.length - 1].ym.slice(0, 4) - +d.ym.slice(0, 4)) % every === 0 ? d.ym.slice(0, 4) : "")
    : ((data.length - 1 - i) % every === 0 ? fmtMonth(d.ym, { short: true }) : "");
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

  const labelAt = monthLabels(data, iw);
  let cols = "";
  data.forEach((d, i) => {
    const cx = m.left + band * i + band / 2;
    const x = cx - bw / 2;
    cols += `<g class="col" data-i="${i}"><rect class="hit" x="${m.left + band * i}" y="${m.top}" width="${band}" height="${ih}"/>${bar(x, y0 - 1, bw, d.buy * scale - 1, true, "bar-buy")}${bar(x, y0 + 1, bw, d.sell * scale - 1, false, "bar-sell")}</g>`;
    const label = labelAt(d, i);
    if (label) cols += `<text x="${Math.min(cx, W - 20)}" y="${H - 7}" text-anchor="middle">${label}</text>`;
  });

  return raw(`<svg class="chart" tabindex="0" data-key="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Monthly buy and sell volume, ${data.length} months">
    <g class="grid">${grid}</g>
    <line class="zero" x1="${m.left}" x2="${W - m.right}" y1="${y0}" y2="${y0}"/>
    ${cols}
  </svg>`);
}

export function monthlyTip(d) {
  return html`<div class="chart-tip__title">${fmtMonth(d.ym)}</div>
    <div class="chart-tip__row"><span class="swatch swatch--buy"></span>Buys · ${fmtInt(d.nBuy)}<strong>${fmtMoney(d.buy)}</strong></div>
    <div class="chart-tip__row"><span class="swatch swatch--sell"></span>Sells · ${fmtInt(d.nSell)}<strong>${fmtMoney(d.sell)}</strong></div>
    <div class="chart-tip__hint">Select to zoom in</div>`;
}

export function monthlyTable(data) {
  return html`<div class="table-wrap" data-css="max-height:250px;overflow:auto"><table class="data">
    <caption class="sr-only">Monthly buy and sell volume</caption>
    <thead><tr><th scope="col">Month</th><th scope="col" class="num">Buys</th><th scope="col" class="num">Buy $</th><th scope="col" class="num">Sells</th><th scope="col" class="num">Sell $</th></tr></thead>
    <tbody>${data.slice().reverse().map((d) => html`<tr><td>${fmtMonth(d.ym)}</td><td class="num">${fmtInt(d.nBuy)}</td><td class="num">${fmtMoney(d.buy)}</td><td class="num">${fmtInt(d.nSell)}</td><td class="num">${fmtMoney(d.sell)}</td></tr>`)}</tbody>
  </table></div>`;
}

/** Value of copied trades vs the same money in the S&P 500, with the money put in as a baseline. */
export function valueChart(data, { width = 1000, height = 280 } = {}) {
  const m = { top: 14, right: 12, bottom: 26, left: 58 };
  const W = Math.max(300, Math.round(width)), H = height;
  const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
  const max = Math.max(1, ...data.map((d) => Math.max(d.value, d.bench, d.invested))) * 1.05;
  const X = (i) => m.left + (data.length > 1 ? (i / (data.length - 1)) * iw : iw / 2);
  const Y = (v) => m.top + ih - (v / max) * ih;
  const step = niceStep(max, 4);
  let grid = "";
  for (let v = 0; v <= max; v += step) grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.left - 8}" y="${Y(v) + 3.5}" text-anchor="end">${v < 1e4 ? fmtUSD(v) : fmtMoney(v).replace(".0", "")}</text>`;
  const path = (k) => data.map((d, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(d[k]).toFixed(1)}`).join("");
  const labelAt = monthLabels(data, iw);
  const band = data.length > 1 ? iw / (data.length - 1) : iw;
  const cols = data.map((d, i) => {
    const label = labelAt(d, i);
    const dot = (k, cls) => `<circle class="${cls}" cx="${X(i)}" cy="${Y(d[k])}" r="4"/>`;
    return `<g class="col" data-i="${i}"><rect class="hit" x="${X(i) - band / 2}" y="${m.top}" width="${band}" height="${ih}"/><g class="cross"><line x1="${X(i)}" x2="${X(i)}" y1="${m.top}" y2="${m.top + ih}"/>${dot("bench", "dot-spy")}${dot("value", "dot-you")}</g>${label ? `<text x="${Math.min(Math.max(X(i), m.left), W - 22)}" y="${H - 7}" text-anchor="middle">${label}</text>` : ""}</g>`;
  }).join("");
  const last = data[data.length - 1];
  return raw(`<svg class="chart" tabindex="0" data-key="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Value over ${data.length} months. Now: copied trades ${fmtUSD(last.value)}, S&amp;P 500 ${fmtUSD(last.bench)}, money put in ${fmtUSD(last.invested)}">
    <g class="grid">${grid}</g>
    <path class="line line-in" d="${path("invested")}"/><path class="line line-spy" d="${path("bench")}"/><path class="line line-you" d="${path("value")}"/>
    ${cols}
  </svg>`);
}

/** Price line with a triangle for each month's buys (below, pointing up) and sells (above, pointing down). */
export function stockChart({ points, months }, { width = 640, height = 270 } = {}) {
  const m = { top: 20, right: 12, bottom: 26, left: 52 };
  const W = Math.max(300, Math.round(width)), H = height;
  const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
  const prices = points.map((p) => p.price);
  const hi = Math.max(...prices), lo = Math.min(...prices);
  const pad = (hi - lo || hi) * 0.09;
  const top = hi + pad, bottom = Math.max(0, lo - pad);
  const d0 = points[0].day, d1 = points[points.length - 1].day;
  const X = (day) => m.left + ((day - d0) / (d1 - d0)) * iw;
  const Y = (v) => m.top + ih - ((v - bottom) / (top - bottom)) * ih;
  const step = niceStep(top - bottom, 4);
  const usd = (v) => (step < 1 ? `$${v.toFixed(2)}` : fmtUSD(v));
  let grid = "";
  for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.left - 8}" y="${Y(v) + 3.5}" text-anchor="end">${usd(v)}</text>`;
  // One mark per month, or per few months when they'd otherwise overlap.
  const span = Math.ceil(15 / (iw / months.length));
  const marks = (key) => {
    const out = [];
    for (let i = 0; i < months.length; i += span) {
      const group = months.slice(i, i + span).map((x) => x[key]).filter(Boolean);
      if (group.length) out.push({ ...group[group.length >> 1], n: group.reduce((s, g) => s + g.n, 0) });
    }
    return out;
  };
  const bought = marks("buyAt"), sold = marks("sellAt");
  const most = Math.max(1, ...bought.map((x) => x.n), ...sold.map((x) => x.n));
  const tri = (at, up) => {
    const r = 4 + 4.5 * Math.sqrt(at.n / most);
    const x = X(at.day), y = Math.min(m.top + ih - r, Math.max(r, Y(at.price) + (up ? r + 5 : -r - 5)));
    const k = up ? -1 : 1;
    return `<path class="${up ? "tri-buy" : "tri-sell"}" d="M${x},${y + k * r}L${x - r},${y - k * r * 0.8}L${x + r},${y - k * r * 0.8}Z"/>`;
  };
  const labelAt = monthLabels(months, iw);
  const cols = months.map((x, i) => {
    const left = i ? (X(months[i - 1].day) + X(x.day)) / 2 : m.left;
    const right = i < months.length - 1 ? (X(x.day) + X(months[i + 1].day)) / 2 : W - m.right;
    const label = labelAt(x, i);
    return `<g class="col" data-i="${i}"><rect class="hit" x="${left}" y="${m.top}" width="${Math.max(0, right - left)}" height="${ih}"/><g class="cross"><line x1="${X(x.day)}" x2="${X(x.day)}" y1="${m.top}" y2="${m.top + ih}"/><circle class="dot-you" cx="${X(x.day)}" cy="${Y(x.price)}" r="4"/></g>${label ? `<text x="${Math.min(Math.max(X(x.day), m.left + 8), W - 22)}" y="${H - 7}" text-anchor="middle">${label}</text>` : ""}</g>`;
  }).join("");
  const n = (k) => months.reduce((s, x) => s + x[k].length, 0);
  return raw(`<svg class="chart" tabindex="0" data-key="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Price from ${usd(prices[0])} to ${usd(prices[prices.length - 1])}, with ${plural(n("buys"), "purchase")} and ${plural(n("sells"), "sale")} by members marked">
    <g class="grid">${grid}</g><path class="line line-you" d="${points.map((p, i) => `${i ? "L" : "M"}${X(p.day).toFixed(1)},${Y(p.price).toFixed(1)}`).join("")}"/>${sold.map((x) => tri(x, false)).join("")}${bought.map((x) => tri(x, true)).join("")}${cols}
  </svg>`);
}

const who = (list) => { const names = [...new Set(list.map((r) => r.member))]; return names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : ""); };

export function stockTip(d) {
  return html`<div class="chart-tip__title">${fmtMonth(d.ym)}</div>
    <div class="chart-tip__row"><span class="key key--you"></span>Price<strong>$${d.price.toFixed(2)}</strong></div>
    ${d.buys.length ? html`<div class="chart-tip__row"><span class="tri tri--buy"></span>${plural(d.buys.length, "buy")}</div><div class="chart-tip__names">${who(d.buys)}</div>` : ""}
    ${d.sells.length ? html`<div class="chart-tip__row"><span class="tri tri--sell"></span>${plural(d.sells.length, "sell")}</div><div class="chart-tip__names">${who(d.sells)}</div>` : ""}`;
}

export function valueTip(d) {
  return html`<div class="chart-tip__title">${fmtMonth(d.ym)}</div>
    <div class="chart-tip__row"><span class="key key--you"></span>Copied<strong>${fmtUSD(d.value)}</strong></div>
    <div class="chart-tip__row"><span class="key key--spy"></span>S&amp;P 500<strong>${fmtUSD(d.bench)}</strong></div>
    <div class="chart-tip__row"><span class="key key--in"></span>Put in<strong>${fmtUSD(d.invested)}</strong></div>`;
}

export function valueTable(data) {
  return html`<div class="table-wrap" data-css="max-height:280px;overflow:auto"><table class="data">
    <caption class="sr-only">Value of copied trades by month</caption>
    <thead><tr><th scope="col">Month</th><th scope="col" class="num">Copied trades</th><th scope="col" class="num">S&amp;P 500</th><th scope="col" class="num">Money put in</th></tr></thead>
    <tbody>${data.slice().reverse().map((d) => html`<tr><td>${fmtMonth(d.ym)}</td><td class="num">${fmtUSD(d.value)}</td><td class="num">${fmtUSD(d.bench)}</td><td class="num">${fmtUSD(d.invested)}</td></tr>`)}</tbody>
  </table></div>`;
}

/**
 * Tooltips for a rendered chart, by pointer or keyboard: arrow keys move along it, and Enter or
 * a click picks a column when there is something to pick.
 */
export function attachChartTips(container, getDatum, renderTip, onPick = null) {
  const svg = container.querySelector("svg.chart");
  if (!svg) return;
  const cols = [...svg.querySelectorAll("g.col")];
  let tip = container.querySelector(".chart-tip");
  if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; tip.hidden = true; tip.setAttribute("aria-live", "polite"); container.appendChild(tip); }
  let active = null;
  const clear = () => { tip.hidden = true; svg.classList.remove("is-hovering"); active?.classList.remove("is-active"); active = null; };
  const show = (col, clientY = null) => {
    if (col !== active) {
      active?.classList.remove("is-active");
      active = col;
      col.classList.add("is-active");
      svg.classList.add("is-hovering");
      mount(tip, renderTip(getDatum(+col.dataset.i)));
      tip.hidden = false;
    }
    const box = container.getBoundingClientRect();
    const hit = col.querySelector(".hit").getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(hit.left + hit.width / 2 - box.left, 90), box.width - 90)}px`;
    tip.style.top = `${Math.max(0, (clientY ?? hit.top + 40) - box.top)}px`;
  };
  svg.addEventListener("pointermove", (e) => { const col = e.target.closest?.("g.col"); if (col) show(col, e.clientY); else clear(); });
  svg.addEventListener("pointerleave", clear);

  svg.setAttribute("role", "application");
  svg.setAttribute("aria-roledescription", "chart");
  svg.setAttribute("aria-label", `${svg.getAttribute("aria-label")}. Use the arrow keys to read it${onPick ? ", and Enter to choose a month" : ""}.`);
  svg.addEventListener("blur", clear);
  svg.addEventListener("keydown", (e) => {
    const at = active ? cols.indexOf(active) : cols.length;
    const to = { ArrowLeft: at - 1, ArrowRight: active ? at + 1 : cols.length - 1, Home: 0, End: cols.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); show(cols[Math.max(0, Math.min(cols.length - 1, to))]); }
    else if ((e.key === "Enter" || e.key === " ") && active && onPick) { e.preventDefault(); onPick(getDatum(+active.dataset.i)); }
    else if (e.key === "Escape" && active) { e.preventDefault(); e.stopPropagation(); clear(); }
  });
  if (!onPick) return;
  svg.classList.add("is-pickable");
  // With a mouse, one click picks. On touch the first tap shows the tip and the second picks.
  let tapped = null;
  svg.addEventListener("click", (e) => {
    const col = e.target.closest?.("g.col");
    if (!col) return;
    if (e.pointerType === "touch" && tapped !== col) { tapped = col; return; }
    onPick(getDatum(+col.dataset.i));
  });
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
