// Measures a live page at 390 and 1440 px: computed colours, fonts, sizes, section boxes and motion. One plain load per width, scrolled to
// the end and back; no click, no form. A robot check or a block page stops the read (the same test as tools/design-engine/ref-capture.mjs).
import fs from 'node:fs';
import path from 'node:path';

export class Blocked extends Error {}
const VIEWS = [
  { name: 'phone', width: 390, height: 844, mobile: true, agent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' },
  { name: 'desktop', width: 1440, height: 900, mobile: false, agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' },
];
const ROBOT = /captcha|(verify|confirm) (that )?you are (a )?human|access denied|unusual traffic|are you a robot|request blocked|press & hold|cf-challenge|attention required|just a moment\.\.\./i;
const browser = async () => (await import('../../../tools/design-engine/lib/browser.mjs')).lib.launch();

// Runs inside the page.
function measure() {
  const W = innerWidth, round = Math.round;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  // any css colour (rgb, oklch, named) as '#rrggbb'; null when more see-through than half
  const hex = (css) => {
    pen.clearRect(0, 0, 1, 1); pen.fillStyle = 'rgba(0,0,0,0)'; pen.fillStyle = css; pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return a < 128 ? null : '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  const style = (e) => getComputedStyle(e), box = (e) => e.getBoundingClientRect();
  const vis = (e) => { const s = style(e), r = box(e); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
  const family = (s) => s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
  const all = [...document.body.querySelectorAll('*')].filter(vis);

  // ---- sections: the full-width blocks, with wrappers (body, main, a div that holds sections) opened up
  const kids = (e) => [...e.children].filter((c) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK)$/.test(c.tagName) && vis(c) && style(c).position !== 'fixed' && box(c).height >= 24 && box(c).width >= W * 0.6);
  const split = (e, depth) => {
    const k = kids(e);
    if (depth < 8 && k.length === 1 && !/^(SECTION|HEADER|FOOTER|NAV)$/.test(e.tagName) && box(k[0]).height > box(e).height * 0.85) return split(k[0], depth + 1);
    const wrapper = e === document.body || e.tagName === 'MAIN' || [...e.children].filter((c) => /^(SECTION|HEADER|FOOTER|MAIN)$/.test(c.tagName)).length >= 2;
    return wrapper && depth < 8 ? k.flatMap((c) => split(c, depth + 1)) : [e];
  };
  const blocks = split(document.body, 0);
  const path = (e) => { const out = []; for (; e && e !== document.body; e = e.parentElement) out.unshift(e.tagName + ':' + [...e.parentElement.children].filter((c) => c.tagName === e.tagName).indexOf(e)); return out.join('>'); };
  const ownBg = hex(style(document.body).backgroundColor) || hex(style(document.documentElement).backgroundColor);
  let pageBg = ownBg || '#ffffff';
  // the ground an element is seen on: its own colour or the nearest parent's
  const ground = (e) => { for (; e; e = e.parentElement) { const c = hex(style(e).backgroundColor); if (c) return c; } return pageBg; };

  const isMedia = (e) => (/^(IMG|VIDEO|CANVAS)$/.test(e.tagName) || (e.tagName.toLowerCase() === 'svg' && !e.parentElement.closest('svg')) || /url\(/.test(style(e).backgroundImage))
    && box(e).width >= 100 && box(e).height >= 100;

  const sections = blocks.map((s, index) => {
    const r = box(s), inside = [s, ...[...s.querySelectorAll('*')].filter(vis)];
    const cover = inside.find((e) => { const b = box(e); return b.width >= r.width * 0.95 && b.height >= r.height * 0.9 && hex(style(e).backgroundColor); });
    const role = /^(HEADER|NAV)$/.test(s.tagName) && r.top + scrollY < 200 ? 'nav' : s.tagName === 'FOOTER' || (index === blocks.length - 1 && s.querySelector('footer')) ? 'footer' : null;
    let columns = 1;
    for (const e of inside) {
      const rows = [];
      for (const c of e.children) {
        if (!vis(c) || /^inline$/.test(style(c).display) || /^(absolute|fixed)$/.test(style(c).position)) continue;
        const b = box(c);
        if (b.width < r.width * 0.15 || b.width > r.width * 0.7 || b.height < 40) continue;
        const row = rows.find((g) => Math.abs(g.y - (b.top + b.height / 2)) <= b.height / 2 && g.boxes.every((o) => b.left >= o.right - 2 || b.right <= o.left + 2));
        if (row) row.boxes.push(b); else rows.push({ y: b.top + b.height / 2, boxes: [b] });
      }
      for (const g of rows) columns = Math.max(columns, g.boxes.length);
    }
    const head = inside.find((e) => /^H[1-3]$/.test(e.tagName)) || inside.find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    let align = null;
    if (head) {
      const range = document.createRange(); range.selectNodeContents(head); const t = range.getBoundingClientRect();
      const a = style(head).textAlign;
      align = a === 'center' || (Math.abs(t.left - (W - t.right)) < 8 && t.left > W * 0.1) ? 'center' : a === 'right' || a === 'end' ? 'right' : 'left';
    }
    const pads = [s, ...(s.children.length === 1 ? [s.firstElementChild] : [])].map((e) => parseFloat(style(e).paddingTop));
    return { key: path(s), role, bg: (cover && hex(style(cover).backgroundColor)) || ground(s), columns: role === 'nav' ? 1 : columns, align,
      height: round(r.height), media: inside.filter(isMedia).length, pad: round(Math.max(...pads)) };
  });

  // body and html have no colour of their own: the page is the ground most of its height lies on (a wrapper often holds it)
  if (!ownBg) { const m = new Map(); for (const s of sections) m.set(s.bg, (m.get(s.bg) || 0) + s.height); pageBg = [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? pageBg; }

  // ---- text: every visible run of letters with its size, weight, face and colour
  const texts = [], words = [document.title, ...[...document.querySelectorAll('img[alt]')].map((i) => i.alt)];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const chars = n.textContent.trim().length, e = n.parentElement;
    if (!chars || !e || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(e.tagName)) continue;
    words.push(n.textContent);
    if (!vis(e)) continue;
    const s = style(e), button = e.closest('button, a, [role=button]');
    texts.push({ chars, size: round(parseFloat(s.fontSize) * 10) / 10, weight: +s.fontWeight, face: family(s), colour: hex(s.color), on: ground(e),
      h: (e.closest('h1, h2, h3') || {}).tagName || null, button: !!(button && hex(style(button).backgroundColor)) });
  }

  // ---- boxes, controls, lines, spacing, motion
  const tally = () => new Map(), add = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  const top = (m) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0] ?? null;
  const cards = tally(), cardRadius = tally(), shadows = tally(), accents = tally(), links = tally(), controls = tally(), lines = tally(), frames = tally(), space = tally(), hover = tally(), enter = tally();
  const radius = (s) => { const r = parseFloat(s.borderTopLeftRadius); return r >= 999 || /%/.test(s.borderTopLeftRadius) ? '999px' : round(r) + 'px'; };
  const first = (list) => (list.match(/^\s*(cubic-bezier\([^)]*\)|steps\([^)]*\)|linear\([^)]*\)|[a-z-]+)/) || [''])[0].replace(/\s+/g, '');
  const timed = (durations, easings) => { const d = parseFloat(durations) * (/^[\d.]+ms/.test(durations) ? 1 : 1000); return d > 1 ? round(d) + 'ms ' + first(easings) : null; };
  const shell = new Set(blocks);
  for (const e of all) {
    const s = style(e), r = box(e), bg = hex(s.backgroundColor);
    const control = e.matches('button, input:not([type=hidden]), select, textarea, [role=button]') || (e.tagName === 'A' && !!bg);
    if (control) { add(controls, radius(s)); if (bg && e.matches('a, button, [role=button], input[type=submit]')) add(accents, bg); }
    else if (e.tagName === 'A' && e.textContent.trim() && hex(s.color)) add(links, hex(s.color));
    const isCard = !control && !shell.has(e) && r.width >= 150 && r.height >= 80 && r.width < W * 0.95 && (bg || s.boxShadow !== 'none') && !isMedia(e);
    if (isCard) { if (bg && bg !== pageBg) add(cards, bg, r.width * r.height); add(cardRadius, radius(s)); add(shadows, s.boxShadow); }
    if (!control && !isCard && parseFloat(s.borderTopLeftRadius) > 0 && (isMedia(e) || r.width > W * 0.4) && r.height >= 100) add(frames, radius(s), r.width * r.height);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (!control && parseFloat(s['border' + side + 'Width']) > 0 && s['border' + side + 'Style'] !== 'none') { const c = hex(s['border' + side + 'Color']); if (c) add(lines, c); }
    for (const v of [s.paddingTop, s.paddingLeft, s.marginTop, s.marginBottom, s.rowGap, s.columnGap]) { const n = round(parseFloat(v)); if (n > 0 && n <= 200) add(space, n); }
    if (e.matches('a, button, [role=button], input')) { const t = timed(s.transitionDuration, s.transitionTimingFunction); if (t) add(hover, t); }
    if (s.animationName !== 'none' && s.animationIterationCount !== 'infinite') { const t = timed(s.animationDuration, s.animationTimingFunction); if (t) add(enter, t); }
  }

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (h) => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const light = (h) => !!h && lum(h) > 140;
  const chroma = (h) => !!h && Math.max(...rgb(h)) - Math.min(...rgb(h)) > 40;
  const by = (list, key, weigh = (t) => t.chars) => { const m = tally(); for (const t of list) add(m, t[key], weigh(t)); return top(m); };
  const reading = texts.filter((t) => !t.h && !t.button);
  const body = by(reading, 'size');
  const h1 = texts.filter((t) => t.h === 'H1'), h2 = texts.filter((t) => t.h === 'H2'), h3 = texts.filter((t) => t.h === 'H3');
  const hero = Math.max(0, ...(h1.length ? h1 : texts).map((t) => t.size)) || null;
  const title = h2.length ? by(h2, 'size', () => 1) : [...new Set(texts.map((t) => t.size))].filter((v) => v < hero && v > body * 1.3).sort((a, b) => b - a)[0] ?? null;
  // the two commonest text colours on light grounds; the one further from the page is the ink, the other the soft ink
  const inks = tally(); for (const t of texts) if (t.colour && light(t.on) && !t.button) add(inks, t.colour, t.chars);
  const [ink = null, softInk = null] = [...inks].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c).sort((a, b) => Math.abs(lum(b) - lum(pageBg)) - Math.abs(lum(a) - lum(pageBg)));
  const darks = tally(); for (const s of sections) if (s.bg && Math.max(...rgb(s.bg)) < 100) add(darks, s.bg, s.height);
  const middle = sections.filter((s) => !s.role).map((s) => s.pad).sort((a, b) => a - b);
  const coloured = new Map([...accents].filter(([c]) => chroma(c)));
  const linked = top(links);

  return {
    color: { page: pageBg, card: top(cards), ink, softInk, accent: top(coloured) || top(accents) || (chroma(linked) ? linked : null), dark: top(darks), line: top(lines) },
    face: { display: (h1[0] || texts.find((t) => t.size === hero) || {}).face ?? null, text: by(reading, 'face') },
    sizes: { hero, title, card: h3.length ? by(h3, 'size', () => 1) : null, body, small: by(reading.filter((t) => t.size < body - 0.5), 'size') },
    weights: { text: by(reading, 'weight'), label: by(texts.filter((t) => t.button), 'weight'), title: by(h2.length ? h2 : h1, 'weight') },
    space: [...space].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 10).map(([v]) => v).sort((a, b) => a - b),
    section: middle.length ? middle[Math.floor(middle.length / 2)] : null,
    radius: { control: top(controls), card: top(cardRadius), frame: top(frames) },
    shadow: top(shadows), motion: { hover: top(hover) || 'none', enter: top(enter), shift: null },
    sections, words,
  };
}

export async function measurePage(url, out) {
  const b = await browser(), views = {};
  try {
    for (const view of VIEWS) {
      const context = await b.newContext({ viewport: { width: view.width, height: view.height }, userAgent: view.agent, isMobile: view.mobile, hasTouch: view.mobile, deviceScaleFactor: 1, locale: 'en-US' });
      const page = await context.newPage();
      const response = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(2500);
      const text = await page.evaluate(() => document.title + ' ' + (document.body ? document.body.innerText.slice(0, 4000) : ''));
      if ((response && response.status() >= 400) || ROBOT.test(text)) throw new Blocked('BLOCKED: ' + new URL(url).host + ' answers HTTP ' + (response && response.status()) + ' or a robot check; nothing was read past it');
      // to the end and back, so that lazy pictures and sections are drawn
      await page.evaluate(async () => { for (const i of document.querySelectorAll('img[loading="lazy"]')) i.loading = 'eager'; for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.6) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); } scrollTo(0, 0); });
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1200);
      views[view.name] = await page.evaluate(measure);
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: path.join(out, 'shot-' + view.name + '.png'), fullPage: true, ...(height > 16000 ? { clip: { x: 0, y: 0, width: view.width, height: 16000 } } : {}) });
      await context.close();
    }
  } finally { await b.close(); }
  return views;
}

// a picture that is not a PNG (a JPG, a WebP) is drawn once in the browser and saved as PNG, the only kind the pixel measure reads
export async function toPng(file, out) {
  const b = await browser();
  try {
    const page = await (await b.newContext()).newPage();
    const data = await page.evaluate(async (src) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png').split(',')[1];
    }, 'data:' + (/\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg') + ';base64,' + fs.readFileSync(file).toString('base64'));
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
  } finally { await b.close(); }
}
