// Clicks, typing, keyboard shortcuts and resizing, turned into actions.
import { STORAGE } from "../config.js";
import { suggest } from "../core/explore.js";
import { TABS } from "../core/filters.js";
import { closeMenu, isMenuOpen } from "../ui/menu.js";
import { setupSearch } from "../ui/search.js";
import { actions, memberFrom, setCompare, setDesk, setFilters, setIdea, setLocal, setWhatIf } from "./actions.js";
import { $, lastHTML } from "./dom.js";
import { render } from "./render.js";
import { selectBuyers, selectNames, selectSearch } from "./selectors.js";
import { prefs, store } from "./state.js";
import { closePanel } from "./url.js";

document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-action]");
  if (!el || el.matches("input[type=checkbox]")) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  if (el.tagName === "A") return;
  e.preventDefault();
  fn(el, e);
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset?.change === "copy-who") {
    const who = memberFrom(el.value, selectBuyers(store.get().rowsVersion));
    if (who === null) return;
    el.value = who;
    setWhatIf({ who, picksAll: false });
    return;
  }
  if (el.dataset?.change === "compare") {
    const who = memberFrom(el.value, selectNames(store.get().rowsVersion));
    if (who !== null) { el.value = who; setCompare({ [el.dataset.side]: who }); }
    return;
  }
  if (el.dataset?.change === "local") { setLocal({ [el.dataset.key]: el.value }); return; }
  if (el.dataset?.change === "desk") { setIdea({ [el.dataset.key]: el.dataset.key === "kind" ? el.value : +el.value }); return; }
  if (el.dataset?.change === "extra") { setFilters({ [el.dataset.key]: el.value }); return; }
  if (el.matches?.("input[type=checkbox][data-action]")) actions[el.dataset.action]?.(el, e);
});
let findTimer = 0;
document.addEventListener("input", (e) => {
  if (e.target.dataset?.input === "gate") { setDesk({ gate: { ...store.get().desk.gate, [e.target.dataset.key]: e.target.value } }); return; }
  if (e.target.dataset?.input !== "local-find") return;
  clearTimeout(findTimer);
  findTimer = setTimeout(() => setLocal({ find: e.target.value }), 200);
});
document.addEventListener("submit", (e) => {
  const form = e.target;
  if (form.dataset.form !== "custom-range") return;
  e.preventDefault();
  let from = form.elements.from.value;
  let to = form.elements.to.value;
  if (from && to && from > to) [from, to] = [to, from];
  setFilters({ range: from || to ? "custom" : "all", from, to });
  closeMenu();
});

// Tabs: arrow-key navigation per WAI-ARIA tabs pattern
$("tab-overview").parentElement.addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const ids = TABS;
  const i = ids.indexOf(store.get().tab);
  const next = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
  e.preventDefault();
  store.set({ tab: ids[next] });
  requestAnimationFrame(() => $(`tab-${ids[next]}`).focus());
});

// Search (debounced)
let searchTimer = 0;
$("searchInput").value = store.get().filters.q;
$("searchInput").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const value = e.target.value;
  // One letter matches almost everything, so it only brings up suggestions.
  searchTimer = setTimeout(() => { const q = value.trim(); if (q.length !== 1) setFilters({ q }); }, 200);
});
$("searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.target.value = ""; setFilters({ q: "" }); e.target.blur(); }
});

const pickKind = {
  member: (id) => store.set({ member: id, stock: "" }),
  stock: (id) => store.set({ stock: id, member: "" }),
  state: (id) => setFilters({ state: id }),
  industry: (id) => setFilters({ industry: id })
};
setupSearch({
  input: $("searchInput"),
  find: (q) => (store.get().loading ? [] : suggest(selectSearch(store.get().rowsVersion), q)),
  recent: () => {
    if (store.get().loading) return [];
    const ix = selectSearch(store.get().rowsVersion);
    return prefs.get(STORAGE.recent, []).map((r) => ix[r?.kind]?.find((x) => x.id === r.id)).filter(Boolean);
  },
  onPick: (x) => {
    prefs.set(STORAGE.recent, [{ kind: x.kind, id: x.id }, ...prefs.get(STORAGE.recent, []).filter((r) => r.id !== x.id)].slice(0, 6));
    clearTimeout(searchTimer);
    $("searchInput").value = "";
    setFilters({ q: "" });
    pickKind[x.kind](x.id);
  },
  onSubmit: () => { clearTimeout(searchTimer); setFilters({ q: $("searchInput").value.trim() }); store.set({ tab: "trades" }); }
});

// Global shortcuts
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
  if (e.key === "Escape" && (store.get().member || store.get().stock)) { closePanel(); return; }
  if (typing || isMenuOpen()) return;
  if (e.key === "/") { e.preventDefault(); $("searchInput").focus(); $("searchInput").select(); }
  else if (e.key === "r" && !store.get().loading && !store.get().member && !store.get().stock) actions.surprise();
  else if (e.key === "?") { e.preventDefault(); actions["show-shortcuts"](); }
  else if (TABS[+e.key - 1] && !store.get().member && !store.get().stock) store.set({ tab: TABS[+e.key - 1] });
});

// Re-render chart at the new width after resizes
let resizeTimer = 0;
let lastWidth = window.innerWidth;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (Math.abs(window.innerWidth - lastWidth) < 8) return;
    lastWidth = window.innerWidth;
    lastHTML.delete($("view-overview"));
    lastHTML.delete($("view-whatif"));
    lastHTML.delete($("view-explore"));
    lastHTML.delete($("view-desk"));
    lastHTML.delete($("drawerPanel"));
    render(store.get());
  }, 150);
});
