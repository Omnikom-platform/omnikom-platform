// lib-wall-io.mjs — builds clearWall()'s io from a CDP session, so the browser-capture scripts (vantage.mjs, read-bing.mjs)
// recover a robot check the owner's sanctioned way (2026-12-01: tick the checkbox and bypass). An image grid or a
// no-checkbox IP-reputation wall is reported by clearWall and the caller records BLOCKED with NO 24 h stop. An HTTP 429/403/503
// (read from the CDP Network domain via io.status) gets the hard refresh and, if that fails, io.restart reopens the tab (owner 2026-12-02).
// Pure orchestration: every CDP action is injected (unit-testable).
import { clearWall } from "./lib-wall-clear.mjs";

const CHECKBOX_SEL = 'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], iframe[title*="Cloudflare"], iframe[src*="recaptcha/api2/anchor"], iframe[title*="reCAPTCHA"]';
const IMAGE_SEL = 'iframe[src*="recaptcha/api2/bframe"], iframe[src*="hcaptcha.com"]';
const CHALLENGE_RE = /just a moment|checking your browser|verify you are (a )?human|are you a robot|attention required|unusual traffic|not a robot|\/sorry\//i;
const esc = (s) => s.replace(/'/g, "\\'");
// a challenge frame counts only when it is visible: reCAPTCHA keeps its bframe in the page, hidden, from load (rect of zero size, or a hidden ancestor)
const IMAGE_JS = "(function(){var l=document.querySelectorAll('" + esc(IMAGE_SEL) + "');for(var i=0;i<l.length;i++){var f=l[i],r=f.getBoundingClientRect();if(!(r.width>0&&r.height>0))continue;var ok=true;for(var e=f;e&&e.nodeType===1;e=e.parentElement){var s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden'){ok=false;break}}if(ok)return true}return false})()";

/** io = { readText()->string, evalJS(expr)->value, reload()->void, clickXY(x,y)->void, sleep()->void } */
export function wallIo(io) {
  return {
    look: async () => CHALLENGE_RE.test(String(await io.readText() || "")),
    imagePresent: async () => !!(await io.evalJS(IMAGE_JS)),
    boxOf: async () => io.evalJS("(function(){var f=document.querySelector('" + esc(CHECKBOX_SEL) + "');if(!f)return null;var r=f.getBoundingClientRect();if(!r.width||!r.height)return null;return {x:r.x,y:r.y,w:r.width,h:r.height}})()"),
    reload: io.reload, clickXY: io.clickXY, sleep: io.sleep,
    status: io.status, restart: io.restart,
  };
}
export async function recoverWall(io, opts = {}) { return clearWall(wallIo(io), opts); }
