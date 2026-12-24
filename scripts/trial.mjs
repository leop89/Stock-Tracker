import { chromium } from "playwright";
const b=await chromium.launch(); let lost=0; const N=8;
for(let i=0;i<N;i++){const c=await b.newContext();const p=await c.newPage();const s=await c.newCDPSession(p);await s.send("Emulation.setCPUThrottlingRate",{rate:1});
await p.goto("http://127.0.0.1:8771/index.html#tab=local");await p.locator(".local__name").first().waitFor({timeout:60000});await p.locator(".bars__row--held").first().click();await p.waitForFunction(()=>/held=/.test(location.hash));await p.click("[data-action=reset-local]");
await p.locator("[data-input=local-find]").pressSequentially("superior court",{delay:60});await p.waitForTimeout(2500);const v=await p.inputValue("[data-input=local-find]"),h=await p.evaluate(()=>location.hash);if(v!=="superior court"||!/superior\+court/.test(h)){lost++;console.log(await p.evaluate(()=>JSON.stringify({f:document.activeElement?.outerHTML.slice(0,160),l:cst.state().local,load:cst.state().loading})));console.log(JSON.stringify(v),h)}await c.close()}
console.log("lost",lost,"of",N);await b.close();
