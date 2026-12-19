// The static "writing gate" checks (WG-1, WG-5, WG-6, WG-7). build.mjs runs them on every build and stops with `BUILD STOPPED: WG-n ...`
// when one fails; the measured ones (coverage, image fit, reflow trace) live in tools/writing-check.mjs.
// Origin of the rules: the PageSpeed findings listed on the live preview (the client's own audit folder).

// ------------------------------------------------------------------ small HTML reader (start tags only)
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'col', 'base', 'embed', 'track', 'param']);
export function tags(html) {
  const out = [];
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    out.push({ tag: m[1].toLowerCase(), attrs, index: m.index, raw: m[0] });
  }
  return out;
}

// ------------------------------------------------------------------ WG-1 critical CSS inline, the rest deferred
export const WG1_INLINE_MAX = 14 * 1024;   // bytes of inline <style> per page, gzip (the first TCP window of a response); see tools/writing-check.mjs
// <link rel=stylesheet> in the head that blocks the first paint: not media=print, not inside <noscript>
export function blockingStylesheets(html) {
  const head = html.slice(0, html.indexOf('</head>')).replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  return tags(head).filter((t) => t.tag === 'link' && /\bstylesheet\b/i.test(t.attrs.rel || '') && !/^print$/i.test((t.attrs.media || '').trim())).map((t) => t.attrs.href || '(no href)');
}
export const inlineStyleBytes = (html) => [...html.slice(0, html.indexOf('</head>')).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].reduce((s, m) => s + Buffer.byteLength(m[1]), 0);

// ------------------------------------------------------------------ WG-5 ARIA roles only on elements that accept them
// "ARIA in HTML" (W3C) allowed-roles table for every element the site uses. '*' = any role. A role equal to the element's own implicit role
// is allowed (redundant). An element the table does not know that carries a role FAILS: add its row here after reading the spec.
const R = (s) => new Set(s.split(/\s+/).filter(Boolean));
const ANY = '*';
const DOC = 'doc-abstract doc-acknowledgments doc-afterword doc-appendix doc-backlink doc-biblioentry doc-bibliography doc-biblioref doc-chapter doc-colophon doc-conclusion doc-cover doc-credit doc-credits doc-dedication doc-endnote doc-endnotes doc-epigraph doc-epilogue doc-errata doc-example doc-footnote doc-foreword doc-glossary doc-glossref doc-index doc-introduction doc-noteref doc-notice doc-pagebreak doc-pagelist doc-part doc-preface doc-prologue doc-pullquote doc-qna doc-subtitle doc-tip doc-toc';
const TABLE = {
  div: ANY, span: ANY, p: ANY, b: ANY, i: ANY, em: ANY, strong: ANY, small: ANY, code: ANY, pre: ANY, blockquote: ANY, address: ANY, canvas: ANY, svg: ANY, figure: ANY, table: ANY, label: R('none'),
  form: R('search none presentation'),
  section: R('alert alertdialog application banner complementary contentinfo dialog document feed group log main marquee navigation none note presentation region search status tabpanel'),
  main: R('main'), header: R('group none presentation banner'), footer: R('group none presentation contentinfo'),
  nav: R('menu menubar navigation none presentation tablist'),
  aside: R('feed note presentation none region search complementary'),
  article: R('application document feed main none presentation region article'),
  ul: R('directory group listbox menu menubar none presentation radiogroup tablist toolbar tree list'),
  ol: R('directory group listbox menu menubar none presentation radiogroup tablist toolbar tree list'),
  li: R('menuitem menuitemcheckbox menuitemradio option none presentation radio separator tab treeitem listitem'),
  dl: R('group list none presentation'), dt: R('listitem'), dd: R(''),
  h1: R('none presentation tab heading'), h2: R('none presentation tab heading'), h3: R('none presentation tab heading'), h4: R('none presentation tab heading'), h5: R('none presentation tab heading'), h6: R('none presentation tab heading'),
  hr: R('none presentation separator'), details: R('group'), summary: R(''), fieldset: R('none presentation radiogroup group'), legend: R(''),
  figcaption: R('group none presentation'), iframe: R('application document img none presentation'), video: R('application'), audio: R('application'),
  select: R('menu'), textarea: R(''), dialog: R('alertdialog dialog'),
  a: R(`button checkbox menuitem menuitemcheckbox menuitemradio option radio switch tab treeitem link ${DOC}`),
  button: R('checkbox combobox link menuitem menuitemcheckbox menuitemradio option radio switch tab button'),
  img: R('button checkbox link math menuitem menuitemcheckbox menuitemradio meter option progressbar radio scrollbar separator slider switch tab treeitem img'),
};
const INPUT = {
  text: 'combobox searchbox spinbutton textbox', search: 'searchbox textbox combobox', tel: 'textbox combobox', url: 'textbox combobox', email: 'textbox combobox',
  checkbox: 'menuitemcheckbox option switch checkbox', radio: 'menuitemradio radio', button: 'link menuitem menuitemcheckbox menuitemradio option radio switch tab button',
  submit: 'button', reset: 'button', image: 'link menuitem menuitemcheckbox menuitemradio radio switch button', number: 'spinbutton', range: 'slider', hidden: '',
};
function allowed(t) {
  const role = (t.attrs.role || '').trim().split(/\s+/)[0].toLowerCase();
  if (!role) return null;
  let rule = TABLE[t.tag];
  if (t.tag === 'a' && !('href' in t.attrs)) rule = ANY;
  if (t.tag === 'img') rule = (t.attrs.alt === '' ) ? R('none presentation') : rule;
  if (t.tag === 'input') rule = R(INPUT[(t.attrs.type || 'text').toLowerCase()] ?? '');
  if (rule === undefined) return { role, ok: false, why: `no ARIA-in-HTML row for <${t.tag}> (add it to lib/wg.mjs)` };
  if (rule === ANY) return { role, ok: true };
  return { role, ok: rule.has(role) || role === 'none' && rule.has('presentation'), why: `role "${role}" is not allowed on <${t.tag}${t.tag === 'a' ? ' href' : ''}${t.tag === 'input' ? ' type=' + (t.attrs.type || 'text') : ''}> (allowed: ${[...rule].join(', ') || 'none'})` };
}
export function ariaViolations(html) {
  const bad = [];
  for (const t of tags(html)) { if (t.tag === 'script' || t.tag === 'style' || t.attrs.role === undefined) continue; const r = allowed(t); if (r && !r.ok) bad.push(`<${t.tag}${t.attrs.id ? ` id="${t.attrs.id}"` : ''}${t.attrs.class ? ` class="${t.attrs.class}"` : ''}>: ${r.why}`); }
  return bad;
}

// ------------------------------------------------------------------ WG-6 agent readiness: /llms.txt generated from the contract pages
// pages = [{ pth, title, description, section }] ; section in Pages | Areas | Team | Policies
export function llmsText({ name, blurb, origin, pages }) {
  const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sec = (h) => { const ps = pages.filter((p) => p.section === h); return ps.length ? `## ${h}\n\n${ps.map((p) => `- [${one(p.title)}](${origin}${p.pth}): ${one(p.description)}`).join('\n')}\n` : ''; };
  return `# ${name}\n\n> ${one(blurb)}\n\n${['Pages', 'Areas', 'Team', 'Policies'].map(sec).filter(Boolean).join('\n')}\n## Sitemap\n\n- [Sitemap](${origin}/sitemap.xml): every page of the site\n`;
}
export function llmsViolations(text, name, origin, builtPaths) {
  const bad = [];
  if (!text.startsWith(`# ${name}\n`)) bad.push(`llms.txt does not start with "# ${name}"`);
  const links = [...text.matchAll(/^- \[([^\]]+)\]\(([^)]+)\): (.+)$/gm)];
  if (links.length < 10) bad.push(`llms.txt lists only ${links.length} pages`);
  for (const l of links) {
    if (!l[2].startsWith(origin)) { bad.push(`llms.txt link outside the site: ${l[2]}`); continue; }
    const p = l[2].slice(origin.length) || '/';
    if (p !== '/sitemap.xml' && !builtPaths.has(p)) bad.push(`llms.txt links ${p}, which is not a built page`);
  }
  for (const h of ['## Pages', '## Areas', '## Team', '## Policies']) if (!text.includes(`\n${h}\n`)) bad.push(`llms.txt has no "${h}" section`);
  if (!/\(.*\/sitemap\.xml\)/.test(text)) bad.push('llms.txt has no sitemap link');
  return bad;
}

// ------------------------------------------------------------------ WG-7 security headers
export const WG7_LINES = ['Strict-Transport-Security: max-age=', 'Cross-Origin-Opener-Policy: same-origin'];
export const headerViolations = (text) => WG7_LINES.filter((l) => !text.split('\n').some((x) => x.trim().startsWith(l))).map((l) => `_headers has no "${l}" line`);
