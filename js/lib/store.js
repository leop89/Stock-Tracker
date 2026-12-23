// Minimal observable store. One source of truth for UI state; views subscribe and
// re-render. Updates are batched into one notification per animation frame.

export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  let pending = null;
  let scheduled = false;

  const schedule = typeof requestAnimationFrame === "function"
    ? (fn) => requestAnimationFrame(fn)
    : (fn) => Promise.resolve().then(fn);

  function flush() {
    scheduled = false;
    const prev = pending;
    pending = null;
    listeners.forEach((fn) => fn(state, prev));
  }

  return {
    get: () => state,
    /** Shallow-merge a patch (object or function of state). */
    set(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      if (!next) return;
      if (!pending) pending = state;
      state = { ...state, ...next };
      if (!scheduled) { scheduled = true; schedule(flush); }
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
}

/** Memoize a function on reference-equality of its arguments (last call only). */
export function memoize(fn) {
  let lastArgs = null;
  let lastResult;
  return (...args) => {
    if (lastArgs && args.length === lastArgs.length && args.every((a, i) => a === lastArgs[i])) return lastResult;
    lastArgs = args;
    lastResult = fn(...args);
    return lastResult;
  };
}
