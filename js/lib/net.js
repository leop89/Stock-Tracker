// Network helpers: timeouts, proxy fallback, concurrency limiting.
import { PROXIES } from "../config.js";

export async function fetchJSON(url, { timeout = 10_000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Timed out")), timeout);
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Try the URL directly, then through each CORS proxy. Throws the last error. */
export async function fetchViaProxies(url, { signal } = {}) {
  const attempts = [{ label: "direct", build: (u) => u, timeout: 8000 }, ...PROXIES];
  let lastErr;
  for (const attempt of attempts) {
    if (signal?.aborted) throw signal.reason;
    try {
      return await fetchJSON(attempt.build(url), { timeout: attempt.timeout, signal });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error(`All fetch attempts failed for ${url}`);
}

/** Limit how many async jobs run at once. */
export function createLimiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
