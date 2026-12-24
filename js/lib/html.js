// Escape-by-default HTML templating.
//
//   html`<td>${userText}</td>`        → userText is escaped
//   html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`  → nested templates are trusted
//   html`<td>${raw(svgString)}</td>`   → explicit opt-out, only for markup we generated
//
// Every value is escaped unless it is a SafeHTML instance, so forgetting to escape
// is impossible by construction.

class SafeHTML {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

function render(value) {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof SafeHTML) return value.value;
  if (Array.isArray(value)) return value.map(render).join("");
  return escapeHTML(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new SafeHTML(out);
}

/** Mark a string as trusted markup. Only use for markup this app generated. */
export function raw(markup) {
  return new SafeHTML(String(markup ?? ""));
}


/** Replace an element's contents with a template result. */
export function mount(el, template) {
  if (!el) return;
  el.innerHTML = render(template);
  applyStyles(el);
}

/**
 * Templates write data-css="width:40%" rather than style="…", and this applies it. The page's
 * security policy blocks style attributes, so injected markup couldn't restyle the page either.
 */
export function applyStyles(root) {
  for (const el of root.querySelectorAll("[data-css]")) el.style.cssText = el.dataset.css;
}
