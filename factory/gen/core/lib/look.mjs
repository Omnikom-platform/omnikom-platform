// The look rules that work on a page's words (CORE-LOOK): a heading is never said twice, a long page gets a contents list,
// a long lede is spotted. Pure functions on the html the markdown renderer wrote; nothing imported.

export const LONG_LEDE = 180;
export const ledeIsLong = (s) => String(s == null ? '' : s).trim().length > LONG_LEDE;

const plain = (h) => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().toLowerCase();

// drops every h2-h4 of the body whose text equals one of names (the page h1, the section heading), case-blind
export function dropRepeatedHeadings(html, names) {
  const seen = new Set((names || []).map(plain).filter(Boolean));
  if (!seen.size) return html;
  return String(html).replace(/<h([2-4])\b[^>]*>([\s\S]*?)<\/h\1>\n?/g, (all, n, inner) => (seen.has(plain(inner)) ? '' : all));
}

export const TOC_MIN = 4;

// "On this page": a closed details element above the body; from 960 px the stylesheet makes it an aside. Four or more h2, else nothing.
export function tocFor(html) {
  const hs = [...String(html).matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)];
  if (hs.length < TOC_MIN) return '';
  return '<details class="toc"><summary>On this page</summary><nav aria-label="On this page"><ul>' +
    hs.map((m) => '<li><a href="#' + m[1] + '">' + m[2].replace(/<[^>]*>/g, '') + '</a></li>').join('') + '</ul></nav></details>\n';
}
