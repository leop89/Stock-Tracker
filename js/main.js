// Starts the app.
//
//   data (load.js) ──► enrich (core/analytics.js) ──► rows
//   store (state.js) ──► selectors ──► views (pure template functions) ──► render.js
//   DOM events (events.js) ──► actions ──► store.set() ──► render on the next frame

import { $ } from "./app/dom.js";
import { ensureHistory, ensureLocal, load } from "./app/load.js";
import { render } from "./app/render.js";
import { data, store } from "./app/state.js";
import { syncURL } from "./app/url.js";
import { APP_VERSION } from "./config.js";
import { mount } from "./lib/html.js";
import { icon } from "./ui/icons.js";
import "./app/events.js";

mount($("refreshBtn"), icon("refresh", { size: 17 }));
mount($("shareBtn"), icon("link", { size: 17 }));
mount($("moreBtn"), icon("more", { size: 18 }));
$("footerVersion").textContent = `v${APP_VERSION} · MIT licensed`;

store.subscribe((s) => { render(s); syncURL(s); ensureHistory(s); ensureLocal(s); });
render(store.get());
load();

// Exposed for debugging in the console: window.cst.state()
window.cst = { state: () => store.get(), data, version: APP_VERSION };
