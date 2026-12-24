// Small touches of movement. All of it is skipped for people who ask for reduced motion.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const shown = new Map(); // label → last text

/** Count KPI numbers up (or down) from what they showed before. */
export function countUp(root) {
  for (const card of root.querySelectorAll(".kpi")) {
    const el = card.querySelector(".kpi__value"), key = card.querySelector(".kpi__label")?.textContent;
    const text = el?.textContent ?? "", m = text.match(/^(\D*)([\d,]*\.?\d+)(.*)$/);
    const before = shown.get(key);
    shown.set(key, text);
    if (!m || before === text || calm.matches) continue;
    const to = +m[2].replace(/,/g, ""), prev = before?.match(/^(\D*)([\d,]*\.?\d+)(.*)$/);
    const from = prev && prev[1] === m[1] && prev[3] === m[3] ? +prev[2].replace(/,/g, "") : 0;
    const digits = (m[2].split(".")[1] ?? "").length, t0 = performance.now();
    const step = (t) => {
      if (!el.isConnected) return;
      const k = Math.min(1, (t - t0) / 600), v = from + (to - from) * (1 - (1 - k) ** 3);
      el.textContent = k === 1 ? text : m[1] + v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + m[3];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/** Play the entrance animation on a view once. */
export function enter(el) {
  if (calm.matches) return;
  el.classList.remove("is-entering");
  void el.offsetWidth; // restart
  el.classList.add("is-entering");
  clearTimeout(enter.timer);
  enter.timer = setTimeout(() => el.classList.remove("is-entering"), 900);
}
