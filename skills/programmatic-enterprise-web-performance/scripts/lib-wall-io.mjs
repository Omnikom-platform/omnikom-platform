// lib-wall-io.mjs — builds clearWall()'s io from a CDP session, so the browser-capture scripts (vantage.mjs, read-bing.mjs)
// recover a robot check the owner's sanctioned way (2026-12-01: tick the checkbox and bypass). An image grid or a
// no-checkbox IP-reputation wall is reported by clearWall and the caller records BLOCKED with NO 24 h stop. An HTTP 429/403/503
// (read from the CDP Network domain via io.status) gets the hard refresh and, if that fails, io.restart reopens the tab (owner 2026-12-02).
// Pure orchestration: every CDP action is injected (unit-testable).
import { clearWall } from "./lib-wall-clear.mjs";

const CHECKBOX_SEL = 'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], iframe[title*="Cloudflare"], iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"], iframe[title*="reCAPTCHA"]';
const IMAGE_SEL = 'iframe[src*="recaptcha/api2/bframe"], iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="hcaptcha.com"]';
const CHALLENGE_RE = /just a moment|checking your browser|verify you are (a )?human|are you a robot|attention required|unusual traffic|not a robot|\/sorry\//i;
const esc = (s) => s.replace(/'/g, "\\'");
// a challenge frame counts only when it is visible: reCAPTCHA keeps its bframe in the page, hidden, from load (rect of zero size, or a hidden ancestor)
const IMAGE_JS = "(function(){var l=document.querySelectorAll('" + esc(IMAGE_SEL) + "');for(var i=0;i<l.length;i++){var f=l[i],r=f.getBoundingClientRect();if(!(r.width>0&&r.height>0))continue;var ok=true;for(var e=f;e&&e.nodeType===1;e=e.parentElement){var s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden'){ok=false;break}}if(ok)return true}return false})()";

// CAPTCHA-1 (owner 2026-12-13): on Google's /sorry/ page the reCAPTCHA anchor (checkbox) and bframe (grid) iframes can sit INSIDE another iframe, where the
// top-document query above never sees them (clearWall then never clicked and hard-reloaded in a loop). The fallback walks the CDP frame tree (io.send =
// the page session's send(method, params)): for the frame whose URL matches, it reads the <iframe> element that owns it, and each ancestor frame's owner,
// in its own parent's viewport, and sums their left/top = the absolute viewport rect. Visible = size > 0 and no display:none / visibility:hidden up the chain.
const ANCHOR_FRAME_RE = /recaptcha\/(api2|enterprise)\/anchor/i;   // live Google /sorry/ serves reCAPTCHA Enterprise (proof 2026-12-13, exit us5), not only classic api2
const BFRAME_RE = /recaptcha\/(api2|enterprise)\/bframe|hcaptcha\.com/i;
const OWNER_FN = "function(){var r=this.getBoundingClientRect(),v=r.width>0&&r.height>0;for(var e=this;v&&e&&e.nodeType===1;e=e.parentElement){var s=getComputedStyle(e);if(s.visibility==='hidden'||s.display==='none')v=false}return {x:r.x,y:r.y,w:r.width,h:r.height,visible:v}}";
async function ownerRect(io, frameId) {
  try {
    const o = await io.send("DOM.getFrameOwner", { frameId });
    const n = await io.send("DOM.resolveNode", { backendNodeId: o.backendNodeId });
    const c = await io.send("Runtime.callFunctionOn", { objectId: n.object.objectId, functionDeclaration: OWNER_FN, returnByValue: true });
    const v = c && c.result && c.result.value;
    return v && typeof v.x === "number" ? v : null;
  } catch { return null; }
}
async function frameBox(io, re) {
  if (typeof io.send !== "function") return null;
  try {
    const t = await io.send("Page.getFrameTree", {});
    const all = [], walk = (n, pid) => { all.push({ id: n.frame.id, url: n.frame.url || "", parentId: n.frame.parentId || pid }); for (const c of n.childFrames || []) walk(c, n.frame.id); };
    walk(t.frameTree, null);
    const byId = new Map(all.map((f) => [f.id, f]));
    try { await io.send("DOM.enable", {}); await io.send("DOM.getDocument", { depth: 0 }); } catch { /* getFrameOwner reports its own failure below */ }
    for (const f of all) {
      if (!f.parentId || !re.test(f.url)) continue;                                    // the top frame has no owner element; only a nested match counts
      let own = null, dx = 0, dy = 0, ok = true;
      for (let cur = f; cur && cur.parentId; cur = byId.get(cur.parentId)) {
        const r = await ownerRect(io, cur.id);
        if (!r || !r.visible) { ok = false; break; }
        if (!own) own = r; else { dx += r.x; dy += r.y; }                              // the match's own rect, then each ancestor iframe's left/top
      }
      if (ok && own) return { x: own.x + dx, y: own.y + dy, w: own.w, h: own.h };
    }
    return null;
  } catch { return null; }
}

/** io = { readText()->string, evalJS(expr)->value, reload()->void, clickXY(x,y)->void, sleep()->void, send?(method, params)->result (CDP of the page session: the nested-frame lookup) } */
export function wallIo(io) {
  return {
    look: async () => CHALLENGE_RE.test(String(await io.readText() || "")),
    imagePresent: async () => {
      if (await io.evalJS(IMAGE_JS)) return true;                                       // the top document first
      return !!(await frameBox(io, BFRAME_RE));                                           // then a grid nested in another frame
    },
    boxOf: async () => {
      const top = await io.evalJS("(function(){var f=document.querySelector('" + esc(CHECKBOX_SEL) + "');if(!f)return null;var r=f.getBoundingClientRect();if(!r.width||!r.height)return null;return {x:r.x,y:r.y,w:r.width,h:r.height}})()");
      if (top) return top;                                                                // the top document first
      return await frameBox(io, ANCHOR_FRAME_RE);                                         // then the anchor frame, wherever nested
    },
    reload: io.reload, clickXY: io.clickXY, sleep: io.sleep,
    status: io.status, restart: io.restart,
  };
}
export async function recoverWall(io, opts = {}) { return clearWall(wallIo(io), opts); }
