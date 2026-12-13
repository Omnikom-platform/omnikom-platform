// The module switches of the cinema kit (pack.json "modules": { terrainMap, film, marketData, calculator, chat }; a key absent or true = the module is in).
// A module that is off is not built: the page code leaves its markup out, and the client scripts and the style sheet are cut here:
//  - a script source marks a module with comments  /*@m <name>*/ ... /*@/m*/  (build.mjs removes the marked text of every module that is off;
//    when all are on the comments are minified away, so the bytes of the bundle do not change)
//  - a style rule is dropped when EVERY selector of its list names a class or attribute of an off module (cssDrop); keyframes of the module go too.
import { PACK } from './pack.mjs';

export const MODULE_NAMES = ['terrainMap', 'film', 'marketData', 'calculator', 'chat'];
const SW = PACK.modules === undefined ? {} : PACK.modules;
if (SW === null || typeof SW !== 'object' || Array.isArray(SW)) throw new Error('cinema kit: pack.json "modules" must be an object');
for (const [k, v] of Object.entries(SW)) {
  if (!MODULE_NAMES.includes(k)) throw new Error('cinema kit: pack.json modules.' + k + ' is not a module (' + MODULE_NAMES.join(', ') + ')');
  if (typeof v !== 'boolean') throw new Error('cinema kit: pack.json modules.' + k + ' must be true or false');
}
export const MOD = (name) => { if (!MODULE_NAMES.includes(name)) throw new Error('cinema kit: unknown module ' + name); return SW[name] !== false; };
export const OFF = MODULE_NAMES.filter((m) => !MOD(m));

// a marked region is removed when its module is off; a piece inside one string is written @@name{text}@@ (the text stays when the module is on)
export const stripModules = (s) => s.replace(/\/\*@m (\w+)\*\/[\s\S]*?\/\*@\/m\*\//g, (m, n) => (MOD(n) ? m : '')).replace(/@@(\w+)\{([\s\S]*?)\}@@/g, (m, n, t) => (MOD(n) ? t : ''));

// the pages each module owns: a link to one of them is not written when the module is off (text keeps its words, the link goes)
const PAGES = { calculator: ['mortgage-calculator/'], marketData: [/^home-valuation\/[a-z-]+\/$/] };
export const goneHref = (u) => { const p = String(u).replace(/^\/+/, '').replace(/[?#].*$/, ''); return OFF.some((m) => (PAGES[m] || []).some((x) => (x instanceof RegExp ? x.test(p) : x === p))); };

// the classes and attributes each module owns in the style sheet
const SEL = {
  chat: /\.chat(?![\w-])|\.chat-[\w-]+|\[data-chat/,
  calculator: /\.calc(?![\w-])|\.calc-(?!link\b)[\w-]+|\.pd-calc|\[data-calc/,
  film: /\.hero-video|\.hero-film|\.band-pause|\.bgvid|\.vid(?![\w-])|\.vid-play|\.profile-vid|\[data-(?:pause|vid)\b/,
  terrainMap: /\.v-(?!up\b|down\b)[\w-]+|\.valleys(?![\w-])|\[data-valleys/,
  marketData: /\.city-market|\.hv-(?:stats?|grid|group|k|v|n)\b/,
};
const KF = { chat: /^chat/, terrainMap: /^(valley|v-)/ };
export const cssDrop = (sel) => { const parts = []; let d = 0, cur = ''; for (const ch of sel) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; if (ch === ',' && !d) { parts.push(cur.trim()); cur = ''; } else cur += ch; } parts.push(cur.trim());
  const keep = parts.filter((p) => !OFF.some((m) => SEL[m] && SEL[m].test(p))); return keep.length === parts.length ? sel : keep.join(','); };
export const keyframesDrop = (sel) => { const m = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(sel); return !!m && OFF.some((o) => KF[o] && KF[o].test(m[1])); };
