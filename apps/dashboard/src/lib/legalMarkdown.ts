// The small Markdown of the site-legal drafts (apps/dashboard/legal/*.md): headings, bullets, a quote box, **bold**, [text](link). Text is escaped first,
// so a draft can never put markup on the page. Used by the /privacy and /terms routes and by the build (scripts/legal-pages.mjs): one renderer.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((\/[^)\s]*|https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');

export function legalHtml(md: string): string {
  const out: string[] = [];
  let list = false;
  let quote: string[] = [];
  const close = () => {
    if (list) out.push('</ul>');
    list = false;
    if (quote.length) out.push('<blockquote><p>' + inline(quote.join(' ')) + '</p></blockquote>');
    quote = [];
  };
  for (const line of md.split(/\r?\n/)) {
    const h = /^(#{1,3}) (.+)$/.exec(line);
    const b = /^- (.+)$/.exec(line);
    const q = /^> ?(.*)$/.exec(line);
    if (q) { if (list) close(); quote.push(q[1] ?? ''); continue; }
    if (b) { if (!list) { close(); out.push('<ul>'); list = true; } out.push('<li>' + inline(b[1] ?? '') + '</li>'); continue; }
    close();
    if (h) out.push('<h' + (h[1] ?? '').length + '>' + inline(h[2] ?? '') + '</h' + (h[1] ?? '').length + '>');
    else if (line.trim()) out.push('<p>' + inline(line) + '</p>');
  }
  close();
  return out.join('\n');
}
