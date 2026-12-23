/** GET JSON with a timeout. `fresh` revalidates with the server instead of trusting the HTTP cache. */
export async function fetchJSON(url, { timeout = 30_000, fresh = false } = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), ...(fresh ? { cache: "no-cache" } : {}) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}
