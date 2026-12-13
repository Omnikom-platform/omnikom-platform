// Words files (client/words/ROUTE.md) and facts (SEAMS section 8): front matter, a small markdown renderer, fact tokens.
// The shape is the one the earlier hand-built search pages already use, so those files load unchanged.
import { stop } from './stop.mjs';
import { esc } from './render.mjs';
import { fillArea } from './routes.mjs';
import { figureHtml, emptyMedia } from './media.mjs';

// the file name of a route, without .md: "/" is index, "/buy/union-city/" is buy__union-city
export function wordsName(route) {
  if (route === '/') return 'index';
  return route.replace(/\.html$/, '').replace(/^\/+|\/+$/g, '').split('/').join('__');
}

// text with {{fact:KEY}} replaced from facts[route]; an unknown key stops the build (G-FACT)
function tokens(text, route, facts, name) {
  return text.replace(/\{\{fact:([\w.-]+)\}\}/g, (all, key) => {
    const own = facts && facts[route];
    if (!own || !Object.prototype.hasOwnProperty.call(own, key) || own[key] == null) throw stop('G-FACT', name + ' (' + route + '): no fact "' + key + '" in client/facts.json');
    return String(own[key]);
  });
}

// the "## Questions" block: "### question" lines, each followed by its answer lines. It is taken OUT of the prose; answers are flat text
// (links and bold are stripped) because the faq section renders them as text. Returns the body without the block and the questions.
const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1$2').trim();
function takeQuestions(body, name) {
  const L = body.split('\n'), s = L.findIndex((l) => /^##\s+Questions\s*$/i.test(l));
  if (s < 0) return { body, questions: [] };
  let e = L.length;
  for (let i = s + 1; i < L.length; i++) if (/^#{1,2}\s/.test(L[i])) { e = i; break; }
  const qs = [];
  for (const l of L.slice(s + 1, e)) {
    const h = /^###\s+(.+?)\s*$/.exec(l);
    if (h) qs.push({ q: plain(h[1]), lines: [] });
    else if (qs.length) qs[qs.length - 1].lines.push(l.trim());
    else if (l.trim()) throw stop('G-WORDS', name + ': text before the first question under "## Questions": ' + l.trim());
  }
  const questions = qs.map((x) => {
    const a = plain(x.lines.filter(Boolean).join(' '));
    if (!a) throw stop('G-WORDS', name + ': the question "' + x.q + '" has no answer');
    return { q: x.q, a };
  });
  return { body: L.slice(0, s).concat(L.slice(e)).join('\n'), questions };
}

export function parseWords(text, { route, facts = {}, name = route, area = null, media = emptyMedia() }) {
  const t = String(text).replace(/\r\n/g, '\n').replace(/^﻿/, '');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(t);
  if (!m) throw stop('G-WORDS', name + ': no front matter');
  const fm = {};
  for (const line of m[1].split('\n')) {
    const k = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!k) continue;
    let v = k[2].trim();
    if (/^(["']).*\1$/.test(v) && v.length > 1) v = v.slice(1, -1);
    fm[k[1]] = fillArea(tokens(v, route, facts, name), area);
  }
  if (fm.description === undefined && fm.meta !== undefined) fm.description = fm.meta;
  const rest = t.slice(m[0].length), end = rest.search(/^---$/m);
  const full = fillArea(tokens(end < 0 ? rest : rest.slice(0, end), route, facts, name), area);
  const { body, questions } = takeQuestions(full, name);
  const lede = (/^Hero lede: (.+)$/m.exec(body) || [])[1] || fm.hero_lede || '';
  return { fm, body, lede: lede.trim(), html: markdown(body, media), questions };
}

// ---- markdown: h2-h4, paragraphs, lists, tables, quotes, bold, italic, links, bare addresses ----------------------
const SAFE = /^(https?:|mailto:|tel:|\/|#)/i;
const fmt = (h) => h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>')
  .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');

function inline(s) {
  if (/!\[[^\]]*\]\(/.test(s)) throw stop('G-IMG', 'a picture must be on a line of its own: ![alt](media/NAME) (found inside a sentence, a list or a table)');
  const keep = [], hold = (h) => '\u0000' + (keep.push(h) - 1) + '\u0000';
  let t = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, u) => (SAFE.test(u) ? hold('<a href="' + esc(u) + '">' + fmt(esc(a)) + '</a>') : esc(a)));
  t = t.replace(/https?:\/\/[^\s<>()\u0000]+/g, (u) => {
    const tail = (u.match(/[.,;:]+$/) || [''])[0], v = u.slice(0, u.length - tail.length);
    return hold('<a href="' + esc(v) + '">' + esc(v.replace(/^https?:\/\/(?:www\.)?([^/]+).*$/, '$1')) + '</a>') + tail;
  });
  return fmt(esc(t)).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}

const START = /^(#{1,4} |- |\d+\. |\||> |!\[)/;
const SKIP = /^(# |Hero lede:|Placement:|Then:)/;

export function markdown(body, media = emptyMedia()) {
  const L = String(body).split('\n'), out = [], used = new Set();
  const idOf = (t) => {
    const s = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'part';
    let id = s, k = 2;
    while (used.has(id)) id = s + '-' + k++;
    used.add(id); return id;
  };
  for (let i = 0; i < L.length;) {
    const l = L[i];
    if (!l.trim() || SKIP.test(l)) { i++; continue; }
    const h = /^(#{2,4}) (.+)$/.exec(l);
    if (h) { out.push('<h' + h[1].length + ' id="' + idOf(h[2]) + '">' + inline(h[2]) + '</h' + h[1].length + '>'); i++; continue; }
    const img = /^!\[([^\]]*)\]\(([^)]*)\)\s*$/.exec(l);
    if (img) { out.push(figureHtml(img[1], img[2].trim(), media)); i++; continue; }
    const run = (re) => { const a = []; while (i < L.length && re.test(L[i])) a.push(L[i++]); return a; };
    if (/^- /.test(l)) { out.push('<ul>' + run(/^- /).map((x) => '<li>' + inline(x.slice(2)) + '</li>').join('') + '</ul>'); continue; }
    if (/^\d+\. /.test(l)) { out.push('<ol>' + run(/^\d+\. /).map((x) => '<li>' + inline(x.replace(/^\d+\. /, '')) + '</li>').join('') + '</ol>'); continue; }
    if (l.startsWith('|')) {
      const rows = run(/^\|/).map((x) => x.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      if (!rows[1] || !rows[1].every((c) => /^:?-+:?$/.test(c))) throw stop('G-WORDS', 'a table without its head line: ' + l);
      const head = rows[0];
      out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c) => '<th scope="col">' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.slice(2).map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    if (l.startsWith('>')) { out.push('<blockquote><p>' + inline(run(/^>/).map((x) => x.replace(/^> ?/, '')).join(' ')) + '</p></blockquote>'); continue; }
    const p = [l]; i++;
    while (i < L.length && L[i].trim() && !START.test(L[i]) && !SKIP.test(L[i])) p.push(L[i++]);
    out.push('<p' + (/^Sources?:/.test(p[0]) ? ' class="note"' : '') + '>' + inline(p.join(' ')) + '</p>');
  }
  return out.join('\n');
}
