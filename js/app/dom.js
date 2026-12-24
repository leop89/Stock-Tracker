// Writing to the page: element lookup, and updates that skip unchanged markup and keep focus.
import { mount } from "../lib/html.js";

export const $ = (id) => document.getElementById(id);

export const lastHTML = new Map();

/** Mount only if the markup changed, and keep keyboard focus on the equivalent control. */
export function patch(el, template) {
  if (!el) return false;
  const markup = String(template);
  if (lastHTML.get(el) === markup) return false;
  const active = document.activeElement;
  let focusSel = null;
  if (active && el.contains(active) && active !== el) {
    const attrs = ["data-action", "data-key", "data-value", "data-ticker", "data-member"]
      .filter((a) => active.hasAttribute(a))
      .map((a) => `[${a}="${CSS.escape(active.getAttribute(a))}"]`).join("");
    focusSel = attrs || null;
  }
  mount(el, template);
  lastHTML.set(el, markup);
  if (focusSel) el.querySelector(focusSel)?.focus({ preventScroll: true });
  return true;
}
