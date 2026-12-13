// test-wall-frame.mjs — proof that lib-wall-io finds the robot-check checkbox / image grid in a NESTED frame (CAPTCHA-1, owner 2026-12-13:
// on Google's /sorry/ page the reCAPTCHA anchor iframe sits inside another iframe; a top-document-only lookup never saw it, so clearWall
// never clicked and hard-reloaded in a loop). The CDP is injected as io.send over a fake frame tree: no browser, no network. Exit 0 = all pass.
// Usage: node test-wall-frame.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
const ANCHOR = "https://www.google.com/recaptcha/api2/anchor?k=KEY&co=x";
const BFRAME = "https://www.google.com/recaptcha/api2/bframe?hl=en&k=KEY";
// live Google /sorry/ serves reCAPTCHA ENTERPRISE, not classic api2 (proof 2026-12-13, exit us5: /recaptcha/enterprise/anchor + /bframe)
const ANCHOR_ENT = "https://www.google.com/recaptcha/enterprise/anchor?k=KEY&co=x";
const BFRAME_ENT = "https://www.google.com/recaptcha/enterprise/bframe?hl=en&k=KEY";
// A fake page: frames = [{ id, url, parent, owner: {x,y,w,h,visible} }] (owner = this frame's <iframe> element, in its PARENT's viewport).
// The fake answers the CDP calls the lookup makes; `log` records every method called.
function fakePage(frames, { top = null } = {}) {
  const log = [], byOwner = new Map(frames.filter((f) => f.parent).map((f, i) => [100 + i, f]));
  const tree = (f) => ({ frame: { id: f.id, url: f.url, ...(f.parent ? { parentId: f.parent } : {}) }, childFrames: frames.filter((c) => c.parent === f.id).map(tree) });
  const send = async (method, p = {}) => {
    log.push(method);
    if (method === "Page.getFrameTree") return { frameTree: tree(frames.find((f) => !f.parent)) };
    if (method === "DOM.enable" || method === "DOM.getDocument") return {};
    if (method === "DOM.getFrameOwner") { const i = [...byOwner].find(([, f]) => f.id === p.frameId); if (!i) throw new Error("no owner"); return { backendNodeId: i[0] }; }
    if (method === "DOM.resolveNode") return { object: { objectId: "obj" + p.backendNodeId } };
    if (method === "Runtime.callFunctionOn") return { result: { value: byOwner.get(Number(String(p.objectId).slice(3))).owner } };
    throw new Error("unexpected " + method);
  };
  return { log, send, evalJS: async () => top };
}
const T = { id: "T", url: "https://www.google.com/sorry/index?continue=x" };
async function scenarios(dir) {
  const results = [], check = checker(results);
  const wio = await import(pathToFileURL(path.join(dir, "lib-wall-io.mjs")).href + "?" + Math.random());
  const { clearWall } = await import(pathToFileURL(path.join(dir, "lib-wall-clear.mjs")).href + "?" + Math.random());
  const eq = (a, b, m) => check(m, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + " want " + JSON.stringify(b));
  const mk = (page, extra = {}) => wio.wallIo({ readText: async () => "unusual traffic", evalJS: page.evalJS, send: page.send, reload: async () => {}, clickXY: async () => {}, sleep: async () => {}, ...extra });
  const vis = (x, y, w, h) => ({ x, y, w, h, visible: true });

  // 1: the checkbox one level down: its rect in the parent iframe PLUS the parent iframe's own offset in the top page
  { const pg = fakePage([T, { id: "S", url: "https://www.google.com/sorry/inner", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "A", url: ANCHOR, parent: "S", owner: vis(10, 20, 304, 78) }]);
    eq(await mk(pg).boxOf(), { x: 60, y: 100, w: 304, h: 78 }, "1: a checkbox nested one level deep gets the parent iframe's offset added (absolute viewport coords)"); }
  // 2: two levels down: every ancestor offset is summed
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "S2", url: "https://x/s2", parent: "S", owner: vis(5, 7, 580, 480) }, { id: "A", url: ANCHOR, parent: "S2", owner: vis(10, 20, 304, 78) }]);
    eq(await mk(pg).boxOf(), { x: 65, y: 107, w: 304, h: 78 }, "2: a checkbox nested two levels deep gets both ancestor offsets added"); }
  // 3: the top-document fast path comes first: a checkbox found there is returned as is and the frame tree is never read
  { const pg = fakePage([T], { top: { x: 7, y: 8, w: 300, h: 70 } });
    eq(await mk(pg).boxOf(), { x: 7, y: 8, w: 300, h: 70 }, "3: a checkbox in the top document is returned as found");
    eq(pg.log, [], "3: the frame tree is not read when the top document has the checkbox"); }
  // 4: no anchor frame anywhere -> null (a checkbox-less wall stays no-checkbox); an anchor that is hidden or has no size -> null
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }]);
    eq(await mk(pg).boxOf(), null, "4: no anchor frame in the tree -> null"); }
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "A", url: ANCHOR, parent: "S", owner: { x: 10, y: 20, w: 304, h: 78, visible: false } }]);
    eq(await mk(pg).boxOf(), null, "4b: a hidden anchor frame -> null"); }
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: { x: 50, y: 80, w: 600, h: 500, visible: false } }, { id: "A", url: ANCHOR, parent: "S", owner: vis(10, 20, 304, 78) }]);
    eq(await mk(pg).boxOf(), null, "4c: a visible anchor inside a hidden ancestor frame -> null"); }
  // 5: a grid frame is not a checkbox: a tree with only a bframe gives no checkbox box
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "B", url: BFRAME, parent: "S", owner: vis(10, 20, 400, 580) }]);
    eq(await mk(pg).boxOf(), null, "5: a bframe (grid) is never taken for the checkbox"); }
  // 6: imagePresent walks the frames too: a visible nested bframe is a grid; a hidden or missing one is not
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "B", url: BFRAME, parent: "S", owner: vis(10, 20, 400, 580) }]);
    eq(await mk(pg).imagePresent(), true, "6: a visible nested bframe is a grid"); }
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "B", url: BFRAME, parent: "S", owner: { x: 10, y: 20, w: 400, h: 580, visible: false } }]);
    eq(await mk(pg).imagePresent(), false, "6b: a hidden nested bframe (reCAPTCHA keeps it in the page from load) is no grid"); }
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "A", url: ANCHOR, parent: "S", owner: vis(10, 20, 304, 78) }]);
    eq(await mk(pg).imagePresent(), false, "6c: a nested checkbox alone is no grid"); }
  // 7: no CDP send, or a send that throws -> null / false, never a throw (the old callers pass no send)
  { const w = mk({ evalJS: async () => null, send: undefined }); eq([await w.boxOf(), await w.imagePresent()], [null, false], "7: no send -> null and false");
    const w2 = mk({ evalJS: async () => null, send: async () => { throw new Error("cdp gone"); } }); let got; try { got = [await w2.boxOf(), await w2.imagePresent()]; } catch (e) { got = "threw " + e.message; }
    eq(got, [null, false], "7b: a throwing send -> null and false"); }
  // 8: end to end on a nested sorry page: ONE click at the absolute checkbox spot, no hard reload (the owner's "keeps hard-refreshing" loop)
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "A", url: ANCHOR, parent: "S", owner: vis(10, 20, 304, 78) }]);
    let cleared = false; const clicks = []; let reloads = 0;
    const w = mk(pg, { readText: async () => (cleared ? "results" : "unusual traffic"), reload: async () => { reloads++; }, clickXY: async (x, y) => { clicks.push([x, y]); cleared = true; } });
    const r = await clearWall(w);
    eq([r.cleared, r.clicks, r.reloads, reloads], [true, 1, 0, 0], "8: the nested checkbox is clicked once and the wall clears with no hard refresh");
    eq(clicks, [[60 + 30, 100 + 39]], "8b: the click lands inside the checkbox at the absolute position"); }
  // 9: reCAPTCHA Enterprise anchor is found the same way (the live /sorry/ serves /recaptcha/enterprise/, not /api2/)
  { const pg = fakePage([T, { id: "S", url: "https://www.google.com/sorry/inner", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "A", url: ANCHOR_ENT, parent: "S", owner: vis(10, 20, 304, 78) }]);
    eq(await mk(pg).boxOf(), { x: 60, y: 100, w: 304, h: 78 }, "9: a nested reCAPTCHA ENTERPRISE anchor is found (enterprise, not api2)"); }
  // 10: an enterprise bframe is a grid too
  { const pg = fakePage([T, { id: "S", url: "https://x/s", parent: "T", owner: vis(50, 80, 600, 500) }, { id: "B", url: BFRAME_ENT, parent: "S", owner: vis(10, 20, 400, 580) }]);
    eq(await mk(pg).imagePresent(), true, "10: a visible nested reCAPTCHA ENTERPRISE bframe is a grid"); }
  return results;
}
const F = "lib-wall-io.mjs";
const MUTANTS = [
  { name: "m1 ancestor offsets ignored", patches: [{ file: F, from: "else { dx += r.x; dy += r.y; }", to: "else { dx += 0; dy += 0; }" }], expect: [/^1:/, /^2:/, /^8/] },
  { name: "m2 top-document-only lookup", patches: [{ file: F, from: "return await frameBox(io, ANCHOR_FRAME_RE);", to: "return null;" }], expect: [/^1:/, /^2:/, /^8/] },
  { name: "m3 top-document fast path dropped", patches: [{ file: F, from: "if (top) return top;", to: "" }], expect: [/^3:/] },
  { name: "m4 the y offset takes the ancestor's x", patches: [{ file: F, from: "else { dx += r.x; dy += r.y; }", to: "else { dx += r.x; dy += r.x; }" }], expect: [/^1:/, /^2:/, /^8b:/] },
  { name: "m5 hidden frames count", patches: [{ file: F, from: "if (!r || !r.visible) { ok = false; break; }", to: "if (!r) { ok = false; break; }" }], expect: [/^4b:/, /^4c:/, /^6b:/] },
  { name: "m6 the grid walk looks for the anchor frame", patches: [{ file: F, from: "return !!(await frameBox(io, BFRAME_RE));", to: "return !!(await frameBox(io, ANCHOR_FRAME_RE));" }], expect: [/^6:/, /^6c:/] },
  { name: "m7 the checkbox walk takes a bframe too", patches: [{ file: F, from: "const ANCHOR_FRAME_RE = /recaptcha\\/(api2|enterprise)\\/anchor/i;", to: "const ANCHOR_FRAME_RE = /recaptcha\\/(api2|enterprise)\\/(anchor|bframe)/i;" }], expect: [/^5:/] },
  { name: "m9 enterprise anchor not matched (api2-only)", patches: [{ file: F, from: "const ANCHOR_FRAME_RE = /recaptcha\\/(api2|enterprise)\\/anchor/i;", to: "const ANCHOR_FRAME_RE = /recaptcha\\/api2\\/anchor/i;" }], expect: [/^9:/] },
  { name: "m10 enterprise bframe not matched (api2-only)", patches: [{ file: F, from: "const BFRAME_RE = /recaptcha\\/(api2|enterprise)\\/bframe|hcaptcha\\.com/i;", to: "const BFRAME_RE = /recaptcha\\/api2\\/bframe|hcaptcha\\.com/i;" }], expect: [/^10:/] },
  { name: "m8 a throwing send escapes", patches: [{ file: F, from: "    return null;\n  } catch { return null; }\n}\n\n/** io", to: "    return null;\n  } catch (e) { throw e; }\n}\n\n/** io" }], expect: [/^7b:/] },
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-wall-frame.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "WALL FRAME", scenarios, MUTANTS, scriptsDir, argv: A.filter((a) => a !== "--mutants") }));
}
