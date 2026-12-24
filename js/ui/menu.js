// Accessible popover menus. One menu open at a time.
//   openMenu(trigger, renderFn) renders into a floating panel anchored to the trigger,
//   moves focus inside, supports ↑/↓/Home/End, closes on Esc / outside click / scroll,
//   and returns focus to the trigger.
import { mount } from "../lib/html.js";

let current = null;

function position(panel, trigger, align) {
  const r = trigger.getBoundingClientRect();
  const pw = panel.offsetWidth;
  const ph = panel.offsetHeight;
  let left = align === "end" ? r.right - pw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 8) top = r.top - ph - 6;
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.transformOrigin = `${align === "end" ? "right" : "left"} ${top < r.top ? "bottom" : "top"}`;
}

const focusables = (panel) => [...panel.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],input,select,button:not([disabled])')]
  .filter((el, i, arr) => arr.indexOf(el) === i);

export function closeMenu({ restoreFocus = true } = {}) {
  if (!current) return;
  const { panel, trigger, cleanup } = current;
  current = null;
  cleanup();
  panel.remove();
  trigger.setAttribute("aria-expanded", "false");
  if (restoreFocus && document.contains(trigger)) trigger.focus({ preventScroll: true });
}

export function isMenuOpen(id) { return current?.id === id; }

/** Re-render the open menu's contents in place (e.g. after a state change). */
export function refreshMenu() {
  if (!current) return;
  mount(current.panel, current.render());
}

export function openMenu(trigger, render, { id = trigger.id || "menu", align = "start", label = "", role = "menu" } = {}) {
  if (current?.trigger === trigger) { closeMenu(); return; }
  closeMenu({ restoreFocus: false });

  const panel = document.createElement("div");
  panel.className = "menu";
  panel.id = `${id}-panel`;
  panel.setAttribute("role", role);
  if (label) panel.setAttribute("aria-label", label);
  mount(panel, render());
  document.body.appendChild(panel);
  position(panel, trigger, align);
  trigger.setAttribute("aria-expanded", "true");
  trigger.setAttribute("aria-controls", panel.id);

  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeMenu(); return; }
    const items = focusables(panel);
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (document.activeElement?.tagName === "SELECT") return;
      if (document.activeElement?.tagName === "INPUT" && document.activeElement.type !== "checkbox") return;
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if ((e.key === "Home" || e.key === "End") && !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName)) {
      e.preventDefault();
      (e.key === "Home" ? items[0] : items[items.length - 1])?.focus();
    } else if (e.key === "Tab" && role === "dialog") {
      const next = i + (e.shiftKey ? -1 : 1); // a form: Tab goes round its fields
      e.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    } else if (e.key === "Tab") {
      closeMenu({ restoreFocus: false });
    }
  };
  const onDown = (e) => { if (!panel.contains(e.target) && !trigger.contains(e.target)) closeMenu({ restoreFocus: false }); };
  const onScroll = (e) => { if (!panel.contains(e.target)) closeMenu({ restoreFocus: false }); };
  const onResize = () => { if (document.contains(trigger)) position(panel, trigger, align); else closeMenu({ restoreFocus: false }); };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onDown, true);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);

  current = {
    id, panel, trigger, render,
    cleanup() {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    }
  };
  const first = panel.querySelector('[aria-checked="true"]') ?? focusables(panel)[0];
  first?.focus({ preventScroll: true });
}
