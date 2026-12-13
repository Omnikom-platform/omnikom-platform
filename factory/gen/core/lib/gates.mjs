// The gates (SEAMS section 5), run on the built html before anything stays in out. Each returns stops
// [{gate, route, msg}]; G-LEGAL and G-GAP are only listed in a draft and stop a live build.

const decode = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&#x27;/gi, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const tags = (html, name) => html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || [];
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag); return m ? decode(m[1] !== undefined ? m[1] : m[2]) : null; };
const hasAttr = (tag, name) => new RegExp('\\s' + name + '(?:\\s*=|\\s|/?>)', 'i').test(tag);
const textOf = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const len = (s) => [...s].length;

// ---- G-MOTION: only transform and opacity are animated ----------------------------------------------------------
const MOTION_OK = new Set(['transform', 'opacity']);
const TIME = /^-?[\d.]+m?s$/, TIMING = /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$|^(cubic-bezier|steps|linear)\(/i;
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
  for (const p of c.pages) stops.push(...checkPage(p, c));
  stops.push(...checkMotion(c.css || []));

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
