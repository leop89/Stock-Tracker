// Keeps the address bar and the screen in step, so links, Back and Forward work.
import { decodeState, encodeState } from "../core/filters.js";
import { $ } from "./dom.js";
import { initial, newMarket, store } from "./state.js";

let lastHash = location.hash.replace(/^#/, "");
let shownPlace = { tab: initial.tab, panel: initial.member || initial.stock };
export function syncURL(s) {
  const hash = encodeState(s);
  const panel = s.member || s.stock;
  const opened = panel && panel !== shownPlace.panel;
  const moved = opened || s.tab !== shownPlace.tab; // a new place, so Back should return from it
  shownPlace = { tab: s.tab, panel };
  if (hash === lastHash) return;
  lastHash = hash;
  const url = hash ? `#${hash}` : location.pathname + location.search;
  try {
    if (moved) history.pushState({ panel: !!panel }, "", url);
    else history.replaceState(history.state, "", url);
  } catch { /* sandboxed */ }
}

/** Close the profile or stock page; if opening it added a history entry, step back over it. */
export function closePanel() {
  if (history.state?.panel) history.back();
  else store.set({ member: "", stock: "" });
}

function followURL() {
  const next = location.hash.replace(/^#/, "");
  if (next === lastHash) return;
  lastHash = next;
  const d = decodeState(next);
  store.set((s) => ({ ...d, trades: { ...d.trades, sort: s.trades.sort }, whatif: { ...s.whatif, ...d.whatif }, local: { ...s.local, ...d.local }, desk: { ...s.desk, ...(d.desk.market && d.desk.market !== s.desk.market ? newMarket(d.desk.market) : {}) } }));
  shownPlace = { tab: d.tab, panel: d.member || d.stock };
  $("searchInput").value = d.filters.q;
}
window.addEventListener("popstate", followURL);
window.addEventListener("hashchange", followURL);
