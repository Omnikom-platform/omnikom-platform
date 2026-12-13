// The gates (SEAMS section 5), run on the built html before anything stays in out. Each returns stops
// [{gate, route, msg}]; G-LEGAL and G-GAP are only listed in a draft and stop a live build.

import { checkLd } from './ld.mjs';

const decode = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&#x27;/gi, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const tags = (html, name) => html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || [];
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag); return m ? decode(m[1] !== undefined ? m[1] : m[2]) : null; };
const hasAttr = (tag, name) => new RegExp('\\s' + name + '(?:\\s*=|\\s|/?>)', 'i').test(tag);
const textOf = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const len = (s) => [...s].length;

// ---- G-MOTION: only transform and opacity are animated ----------------------------------------------------------
const MOTION_OK = new Set(['transform', 'opacity']);
// a var() token in a transition or animation value is a time or timing value (a token of the site's own), never a property name
const TIME = /^-?[\d.]+m?s$|^var\(/, TIMING = /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$|^(cubic-bezier|steps|linear)\(/i;
const ANIM_OTHER = /^(infinite|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused|-?[\d.]+)$/i;

function splitTop(v, sep) {
  const out = []; let depth = 0, cur = '';
  for (const ch of v) {
    if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (sep === ',' ? ch === ',' : /\s/.test(ch))) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) return i; }
  return text.length;
}

export function checkMotion(files) {
  const probs = [], frames = new Map();
  const cleaned = files.map((f) => ({ name: f.name, text: String(f.text).replace(/\/\*[\s\S]*?\*\//g, '') }));
  for (const f of cleaned) {
    const re = /@keyframes\s+([\w-]+)\s*\{/g; let m;
    while ((m = re.exec(f.text))) {
      const open = m.index + m[0].length - 1, end = closeOf(f.text, open), body = f.text.slice(open + 1, end);
      frames.set(m[1], f.name);
      const seen = new Set();
      for (const blk of body.matchAll(/[^{}]+\{([^{}]*)\}/g)) {
        for (const d of blk[1].split(';')) {
          const p = d.split(':')[0].trim().toLowerCase();
          if (p && !MOTION_OK.has(p) && p !== 'animation-timing-function' && !seen.has(p) && seen.add(p)) probs.push({ gate: 'G-MOTION', route: f.name, msg: f.name + ': @keyframes ' + m[1] + ' changes "' + p + '" (only transform and opacity may change)' });
        }
      }
      re.lastIndex = end;
    }
  }
  for (const f of cleaned) {
    for (const m of f.text.matchAll(/(?:^|[;{}\s])(transition-property|transition|animation-name|animation)\s*:\s*([^;}]+)/gi)) {
      const prop = m[1].toLowerCase(), value = m[2].trim();
      for (const seg of splitTop(value, ',')) {
        const toks = splitTop(seg, ' ');
        if (prop === 'transition-property') {
          for (const t of toks) if (!MOTION_OK.has(t) && t !== 'none') probs.push({ gate: 'G-MOTION', route: f.name, msg: f.name + ': transition-property "' + t + '" (only transform and opacity may be animated)' });
        } else if (prop === 'transition') {
          const names = toks.filter((t) => !TIME.test(t) && !TIMING.test(t));
          if (!names.length) probs.push({ gate: 'G-MOTION', route: f.name, msg: f.name + ': transition "' + seg + '" names no property (it means all)' });
          for (const t of names) if (!MOTION_OK.has(t) && t !== 'none') probs.push({ gate: 'G-MOTION', route: f.name, msg: f.name + ': transition of "' + t + '" (only transform and opacity may be animated)' });
        } else {
          const names = prop === 'animation-name' ? toks : toks.filter((t) => !TIME.test(t) && !TIMING.test(t) && !ANIM_OTHER.test(t));
          for (const t of names) if (t !== 'none' && !frames.has(t)) probs.push({ gate: 'G-MOTION', route: f.name, msg: f.name + ': animation "' + t + '" has no @keyframes in the stylesheets' });
        }
      }
    }
  }
  return probs;
}

// ---- G-PHONE: the owner's phone rules (R18) as CSS facts on the built stylesheets ----------------------------------------
// Parsed rules: {media, sels: [selector], decl: {prop: value}}; at-rules other than @media are skipped.
function parseRules(text, media = null, out = []) {
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim(), close = closeOf(text, open), body = text.slice(open + 1, close);
    if (/^@media\b/i.test(head)) parseRules(body, head.slice(6).trim(), out);
    else if (!head.startsWith('@')) {
      const decl = {};
      for (const d of body.split(';')) { const k = d.indexOf(':'); if (k > 0) decl[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim().replace(/\s*!important$/i, ''); }
      out.push({ media, sels: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean), decl });
    }
    i = close + 1;
  }
  return out;
}
const phoneMedia = (m) => { const x = /\(\s*max-width\s*:\s*([\d.]+)px\s*\)/i.exec(m || ''); return !!x && Number(x[1]) <= 600; };
const minMedia = (m) => /\bmin-width\b/i.test(m || '');
const px = (v, big = 16) => { const m = /^(-?[\d.]+)(px|rem|em)$/.exec(String(v || '').trim()); return m ? Number(m[1]) * (m[2] === 'px' ? 1 : big) : null; };
const lastCompound = (s) => s.split(/\s*[>+~]\s*|\s+/).pop().replace(/::?[\w-]+(\([^)]*\))?/g, '');
const TAP = 24;   // px: stacked links sit at least this far apart

export function checkPhone(files) {
  const probs = [];
  const bad = (name, msg) => probs.push({ gate: 'G-PHONE', route: name, msg: name + ': ' + msg });
  const rules = [];
  for (const f of files) for (const r of parseRules(String(f.text).replace(/\/\*[\s\S]*?\*\//g, ''))) rules.push({ ...r, file: f.name });
  const where = files.length === 1 ? files[0].name : files.map((f) => f.name).join(' + ');
  const phone = rules.filter((r) => phoneMedia(r.media));

  for (const h of ['h1', 'h2', 'h3']) {
    const set = phone.filter((r) => r.sels.includes(h) && r.decl['text-align']);
    if (!set.length || set[set.length - 1].decl['text-align'] !== 'center') bad(where, h + ' is not centred (text-align: center) inside a max-width media rule of 600px or less');
  }
  for (const r of phone) {
    if (r.decl['text-align'] !== 'center') continue;
    for (const s of r.sels) { const l = lastCompound(s); if (/^(p|li)(?![\w-])/.test(l)) bad(where, 'body text is centred on a phone: "' + s + '" sets text-align: center (only headings are centred, p and li stay left)'); }
  }
  const btn = phone.filter((r) => r.sels.includes('.btn') && r.decl.width);
  if (!btn.length || btn[btn.length - 1].decl.width !== '100%') bad(where, '.btn is not width: 100% inside a max-width media rule of 600px or less');

  // tap targets: footer lists keep a gap (or margin) of 24px; the nav keeps its stacked links 24px apart (margin, or padding of the link)
  const foot = rules.filter((r) => r.sels.some((s) => /foot/.test(s) && /(^|[ >])ul\b|contact|social|links/.test(s)) && /^(grid|flex)$/.test(r.decl.display || ''));
  const gapOf = (r) => { const g = r.decl['row-gap'] || (r.decl.gap || '').split(/\s+/)[0]; return px(g); };
  if (!foot.length) bad(where, 'no footer list rule found: stacked footer links need a gap of 1.5rem or 24px');
  for (const r of foot) { const g = gapOf(r); if (g === null || g < TAP) bad(where, 'footer list "' + r.sels.join(', ') + '" keeps links ' + (g === null ? 'no gap' : g + 'px') + ' apart (24px or 1.5rem needed)'); }
  const sub = rules.filter((r) => r.sels.some((s) => /\.sub\b.*li \+ li/.test(s)));
  const mlist = rules.filter((r) => r.sels.some((s) => /\.m-list\b.*\ba$/.test(s)) && r.decl.padding);
  if (!sub.length) bad(where, 'no nav list spacing rule found (.sub li + li): stacked nav links need a margin of 1.5rem or 24px');
  for (const r of sub) { const m = px(r.decl['margin-top']); if (m === null || m < TAP) bad(where, 'nav list "' + r.sels.join(', ') + '" keeps links ' + (m === null ? 'no space' : m + 'px') + ' apart (24px or 1.5rem needed)'); }
  if (!mlist.length) bad(where, 'no mobile nav link rule found (.m-list a): stacked nav links need 24px between them');
  for (const r of mlist) {
    const p = r.decl.padding.split(/\s+/), v = px(p[0]), w = p.length > 2 ? px(p[2]) : v;
    if (v === null || w === null || v + w < TAP) bad(where, 'nav list "' + r.sels.join(', ') + '" keeps links ' + (v === null || w === null ? 'no space' : v + w + 'px') + ' apart (24px or 1.5rem needed)');
  }

  for (const r of rules) {
    if (minMedia(r.media)) continue;
    for (const k of ['width', 'min-width']) {   // a min-width forces the width just as hard
      const w = px(r.decl[k]);
      if (w !== null && w > 320) bad(where, 'a fixed width over 320px outside a min-width media rule: "' + r.sels.join(', ') + '" has ' + k + ' ' + r.decl[k]);
    }
  }
  return probs;
}

// ---- the page gates -----------------------------------------------------------------------------------------------
function checkPage(p, c) {
  const out = [];
  const stop = (gate, msg) => out.push({ gate, route: p.route, msg: p.route + ': ' + msg });
  const html = p.html;

  const h1 = (html.match(/<h1[\s>]/gi) || []).length;
  if (h1 !== 1) stop('G-H1', 'the page has ' + h1 + ' h1 (it needs exactly one)');

  const tm = /<title>([\s\S]*?)<\/title>/i.exec(html), title = tm ? decode(tm[1]).trim() : '';
  if (!title || len(title) > 60) stop('G-TITLE', !tm ? 'no title' : 'the title is ' + len(title) + ' characters (1 to 60): "' + title.slice(0, 70) + '"');

  const dm = tags(html, 'meta').find((t) => (attr(t, 'name') || '').toLowerCase() === 'description');
  const desc = dm ? (attr(dm, 'content') || '').trim() : '';
  if (!desc || len(desc) > 160) stop('G-DESC', !dm ? 'no meta description' : 'the description is ' + len(desc) + ' characters (1 to 160)');

  if (c.live && c.siteUrl && p.type !== 'notfound') {
    const want = c.siteUrl.replace(/\/+$/, '') + p.route;
    const cl = tags(html, 'link').filter((t) => (attr(t, 'rel') || '').toLowerCase() === 'canonical');
    if (cl.length !== 1 || attr(cl[0], 'href') !== want) stop('G-CANON', 'the canonical must be exactly one link to ' + want + (cl.length ? ', found ' + cl.map((t) => attr(t, 'href')).join(' and ') : ', found none'));
  }

  for (const t of tags(html, 'img')) {
    const alt = attr(t, 'alt');
    const decorative = /aria-hidden\s*=\s*"true"/i.test(t) || /role\s*=\s*"presentation"/i.test(t);
    if (alt === null || (alt.trim() === '' && !decorative)) stop('G-ALT', 'an image has ' + (alt === null ? 'no alt' : 'an empty alt') + ': ' + t.slice(0, 80));
  }

  for (const t of tags(html, 'form')) {
    if ((attr(t, 'method') || '').toLowerCase() !== 'post' || attr(t, 'action') !== '/api/lead') stop('G-FORM', 'a form does not post to /api/lead: ' + t.slice(0, 100));
  }

  const feet = html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi) || [];
  let powered = false;
  if (feet.length) {
    let inner = feet[feet.length - 1].replace(/^<footer\b[^>]*>/i, '').replace(/<\/footer>$/i, '').trim();
    for (let prev = ''; prev !== inner;) { prev = inner; inner = inner.replace(/<\/(p|div|small|span|li|ul)>\s*$/i, '').trim(); }
    if (/<\/a>$/i.test(inner)) {
      const start = inner.toLowerCase().lastIndexOf('<a ');
      const a = inner.slice(start), open = /^<a\b[^>]*>/i.exec(a);
      if (open) {
        const rel = (attr(open[0], 'rel') || '').toLowerCase().split(/\s+/);
        powered = attr(open[0], 'href') === 'https://omnikom.io/' && attr(open[0], 'target') === '_blank' && rel.includes('noopener') && /<img\b/i.test(a);
        const img = (/<img\b[^>]*>/i.exec(a) || [''])[0], src = attr(img, 'src') || '';
        if (!src.startsWith('/') || src.startsWith('//')) powered = false;   // the logo is served from the site's own assets (R10)
      }
    }
  }
  if (!powered) stop('G-POWERED', 'the last element of the footer is not the powered link (https://omnikom.io/, target _blank, rel noopener, an img)');

  const body = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  for (const [re, what] of [[/lorem ipsum/i, 'lorem ipsum'], [/\bTBC\b/, 'TBC'], [/\bTBD\b/, 'TBD'], [/\bTODO\b/, 'TODO'], [/\{\{|\}\}/, 'an unfilled {{token}}'], [/<h([1-6])\b[^>]*>(?:\s|&nbsp;)*<\/h\1>/i, 'an empty heading']]) {
    if (re.test(body)) stop('G-PLACEHOLDER', 'placeholder text: ' + what);
  }

  const bad = new Set();
  for (const m of html.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const u = decode(m[1] !== undefined ? m[1] : m[2]);
    if (!u.startsWith('/') || u.startsWith('//')) continue;
    const pth = u.split('#')[0].split('?')[0];
    if (!c.routes.has(pth) && !c.files.has(pth)) bad.add(u);
  }
  if (bad.size) stop('G-LINK', 'an internal link goes to nothing that was built: ' + [...bad].slice(0, 5).join(', '));

  return out;
}

export function runGates(c) {
  const stops = [], listed = { legal: [], gaps: [] };
  const global = (gate, msg) => stops.push({ gate, route: '', msg });

  if (c.lockProblems && c.lockProblems.length) global('G-LOCK', 'the core is not the locked core: ' + c.lockProblems.map((x) => x.file + ' (' + x.problem + ')').join(', '));
  if (c.live && !c.siteUrl) global('G-CANON', 'a live build needs the site url in client/site.json (site.url)');
  for (const p of c.pages) stops.push(...checkPage(p, c), ...checkLd(p));
  stops.push(...checkMotion(c.css || []));
  if (c.css && c.css.length) stops.push(...checkPhone(c.css));

  const unsourced = (c.claims || []).filter((x) => !x.source || !String(x.source).trim());
  if (unsourced.length) {
    for (const p of c.pages) {
      const t = textOf(p.html);
      for (const cl of unsourced) if (cl.text && t.includes(String(cl.text).replace(/\s+/g, ' ').trim())) stops.push({ gate: 'G-CLAIM', route: p.route, msg: p.route + ': the claim "' + cl.text + '" has no source' });
    }
  }

  const legal = (c.legalMissing || []).map((x) => ({ id: x.id, question: x.question }));
  const known = new Set(legal.map((x) => 'MISSING: ' + x.question));
  for (const p of c.pages) {
    for (const m of textOf(p.html).matchAll(/MISSING: [^.?!]*[.?!]?/g)) {
      if (![...known].some((k) => m[0].startsWith(k))) { legal.push({ id: 'page:' + p.route, question: m[0].trim() }); known.add(m[0].trim()); }
    }
  }
  const gaps = c.gaps || [];
  if (c.live) {
    if (legal.length) global('G-LEGAL', 'a legal line is MISSING: ' + legal.map((x) => x.id + ' - ' + x.question).join('; '));
    if (gaps.length) global('G-GAP', 'pages with prose and no words file: ' + gaps.join(', '));
  } else { listed.legal = legal; listed.gaps = gaps.slice(); }
  return { stops, listed };
}
