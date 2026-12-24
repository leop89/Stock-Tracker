// Search box suggestions (WAI-ARIA combobox): jump to a member, stock, state or industry.
import { html, mount } from "../lib/html.js";
import { icon } from "./icons.js";
import { party, initials } from "./components.js";
import { plural } from "../lib/format.js";

const KIND = { member: "People", stock: "Stocks", state: "States", industry: "Industries", recent: "Recent" };

function option(x, i) {
  const lead = x.kind === "member" ? html`<span class="suggest__avatar avatar--${x.party.replace("/", "")}">${initials(x.label)}</span>`
    : x.kind === "stock" ? html`<span class="ticker">${x.label}</span>` : html`<span class="suggest__avatar">${icon(x.kind === "state" ? "pin" : "layers", { size: 14 })}</span>`;
  const main = x.kind === "stock" ? x.company || x.label : x.label;
  const note = x.kind === "member" ? [x.state || (x.chamber === "Executive" ? "Executive" : ""), plural(x.n, "trade")].filter(Boolean).join(" · ") : x.kind === "stock" ? plural(x.n, "trade") : "Filter";
  return html`<div role="option" id="suggest-${i}" class="suggest__item" data-i="${i}" aria-selected="false">${lead}<span class="suggest__main">${main}</span>${x.kind === "member" ? party(x.party) : ""}<span class="suggest__note">${note}</span></div>`;
}

/**
 * @param {{input:HTMLInputElement, find:(q:string)=>object[], recent:()=>object[], onPick:(item:object)=>void, onSubmit:()=>void}} o
 */
export function setupSearch({ input, find, recent, onPick, onSubmit }) {
  const list = document.createElement("div");
  list.id = "suggest"; list.className = "suggest"; list.hidden = true;
  list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Suggestions");
  input.closest(".search").append(list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "suggest");
  input.setAttribute("aria-expanded", "false");
  let items = [], at = -1;

  const close = () => { list.hidden = true; at = -1; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
  function open() {
    const q = input.value.trim();
    items = q ? find(q) : recent();
    if (!items.length) return close();
    let last = "";
    mount(list, html`${items.map((x, i) => { const g = q ? x.kind : "recent"; const head = g !== last ? html`<div class="suggest__label" role="presentation">${KIND[g]}</div>` : ""; last = g; return html`${head}${option(x, i)}`; })}
      ${q ? html`<div class="suggest__foot" role="presentation"><span class="kbd">Enter</span> shows trades matching “${q}”</div>` : ""}`);
    list.hidden = false; at = -1;
    input.setAttribute("aria-expanded", "true"); input.removeAttribute("aria-activedescendant");
  }
  function move(to) {
    const els = list.querySelectorAll('[role="option"]');
    els[at]?.setAttribute("aria-selected", "false");
    at = (to + els.length) % els.length;
    els[at].setAttribute("aria-selected", "true");
    els[at].scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", els[at].id);
  }
  const pick = (i) => { const x = items[i]; close(); input.blur(); onPick(x); };

  input.addEventListener("input", open);
  input.addEventListener("focus", open);
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden) open();
      if (!list.hidden) { e.preventDefault(); move(at === -1 && e.key === "ArrowUp" ? -1 : at + (e.key === "ArrowDown" ? 1 : -1)); }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (at >= 0) pick(at); else { close(); onSubmit(); }
    } else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  });
  list.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the box until the click lands
  list.addEventListener("click", (e) => { const el = e.target.closest("[data-i]"); if (el) pick(+el.dataset.i); });
}
