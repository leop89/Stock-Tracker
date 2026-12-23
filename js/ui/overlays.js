// Toasts, the ticker hover card, and the drawer's focus management.
import { html, mount } from "../lib/html.js";
import { icon } from "./icons.js";
import { UI } from "../config.js";

/* ---------- Toasts ---------- */
export function toast(message, iconName = "check") {
  const region = document.getElementById("toasts");
  if (!region) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  mount(el, html`${icon(iconName, { size: 15 })}<span>${message}</span>`);
  region.appendChild(el);
  setTimeout(() => { el.style.transition = "opacity 200ms"; el.style.opacity = "0"; }, 2400);
  setTimeout(() => el.remove(), 2700);
}

/* ---------- Hover card ---------- */
export function setupHoverCard({ render, onShow }) {
  const card = document.createElement("div");
  card.className = "hovercard";
  card.id = "hovercard";
  card.hidden = true;
  card.setAttribute("role", "tooltip");
  document.body.appendChild(card);

  let showTimer = 0;
  let hideTimer = 0;
  let anchor = null;

  const place = () => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  const show = (el) => {
    anchor = el;
    const t = el.dataset.hoverTicker;
    card.dataset.ticker = t;
    mount(card, render(t));
    card.hidden = false;
    el.setAttribute("aria-describedby", "hovercard");
    place();
    onShow?.(t, () => { if (card.dataset.ticker === t && !card.hidden) { mount(card, render(t)); place(); } });
  };
  const hide = () => {
    card.hidden = true;
    anchor?.removeAttribute("aria-describedby");
    anchor = null;
  };

  const enter = (el) => {
    clearTimeout(hideTimer);
    if (anchor === el) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => show(el), anchor ? 60 : UI.hoverDelayMs);
  };
  const leave = () => { clearTimeout(showTimer); hideTimer = setTimeout(hide, 140); };

  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const el = e.target.closest?.("[data-hover-ticker]");
    if (el) enter(el);
    else if (card.contains(e.target)) clearTimeout(hideTimer);
  });
  document.addEventListener("pointerout", (e) => {
    const from = e.target.closest?.("[data-hover-ticker]") ?? (card.contains(e.target) ? card : null);
    if (!from) return;
    const to = e.relatedTarget;
    if (to && (card.contains(to) || from.contains(to) || to.closest?.("[data-hover-ticker]") === anchor)) return;
    leave();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !card.hidden) hide(); });
  window.addEventListener("scroll", () => { if (!card.hidden && !card.matches(":hover")) hide(); }, true);

  return { hide, refresh: () => { if (!card.hidden && card.dataset.ticker) { mount(card, render(card.dataset.ticker)); place(); } } };
}

/* ---------- Drawer focus trap ---------- */
let lastFocus = null;
let trapHandler = null;

export function trapFocus(container) {
  lastFocus = document.activeElement;
  trapHandler = (e) => {
    if (e.key !== "Tab") return;
    const items = [...container.querySelectorAll('a[href],button:not([disabled]),input,select,[tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  container.addEventListener("keydown", trapHandler);
}

export function releaseFocus(container) {
  if (trapHandler) container.removeEventListener("keydown", trapHandler);
  trapHandler = null;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
}
