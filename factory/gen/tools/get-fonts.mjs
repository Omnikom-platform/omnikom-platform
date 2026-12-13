// node get-fonts.mjs --families "Lato:400,700;Other Face:400" --out DIR
// Asks the Google Fonts css2 endpoint for the latin woff2 file of each family and weight, saves them in DIR and writes DIR/fonts.json
// ([{family, weight, style, file, licence: "see source", source: the css2 url}]), the folder make-generator --fonts takes.
// One request per family, 2 s apart, a plain desktop browser User-Agent with no name or contact in it. A 429 or a 403 stops it at once.
// The network is injected (http), so every test uses a stand-in. Node built-ins only.
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ENDPOINT = 'https://fonts.googleapis.com/css2?family=';
export const GAP_MS = 2000;

// "Lato:400,700;Open Sans" -> [{name: 'Lato', weights: ['400', '700']}, {name: 'Open Sans', weights: ['400']}]
export function parseFamilies(s) {
  const bad = (why) => new Error('--families: ' + why + ' (write "Name:400,700;Other:400")');
  if (typeof s !== 'string' || !s.trim()) throw bad('is empty');
  return s.split(';').map((part) => {
    const [name, w, ...extra] = part.split(':');
    const weights = w === undefined ? ['400'] : w.split(',').map((x) => x.trim());
    if (extra.length || !name.trim() || !/^[A-Za-z0-9 ]+$/.test(name.trim()) || !weights.length || weights.some((x) => !/^\d{3}$/.test(x))) throw bad('cannot read "' + part + '"');
    return { name: name.trim(), weights };
  });
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// the latin blocks of a css2 answer: [{weight, style, url}]
export function parseCss2(body) {
  const out = [];
  for (const m of String(body).matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
    if (m[1] !== 'latin') continue;
    const get = (k) => { const x = new RegExp(k + '\\s*:\\s*([^;]+);').exec(m[2]); return x ? x[1].trim() : ''; };
    const url = /url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/.exec(get('src'));
    if (url) out.push({ weight: get('font-weight') || '400', style: get('font-style') || 'normal', url: url[1] });
  }
  return out;
}

function checkStatus(res, url) {
  if (res.status === 429 || res.status === 403) throw new Error('get-fonts stopped: HTTP ' + res.status + ' from ' + url + ' (it asks for nothing more)');
  if (res.status !== 200) throw new Error('get-fonts: HTTP ' + res.status + ' from ' + url);
}

export async function getFonts({ families, out, http, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const wanted = parseFamilies(families);
  const found = [];
  for (let i = 0; i < wanted.length; i++) {
    if (i) await sleep(GAP_MS);
    const f = wanted[i];
    const url = ENDPOINT + f.name.replace(/ /g, '+') + ':wght@' + f.weights.join(';') + '&display=swap';
    const res = await http.text(url, { 'User-Agent': UA });
    checkStatus(res, url);
    const blocks = parseCss2(res.body);
    if (!blocks.length) throw new Error('get-fonts: no latin file for ' + f.name + ' in ' + url);
    for (const w of f.weights) {
      const b = blocks.find((x) => x.weight === w || x.weight.split(' ').includes(w)) || (blocks.length === 1 ? blocks[0] : null);
      if (!b) throw new Error('get-fonts: no latin file for ' + f.name + ' weight ' + w + ' in ' + url);
      found.push({ family: f.name, weight: w, style: b.style, url: b.url, source: url });
    }
  }
  const bytes = new Map(), names = new Map();   // one download and one file per distinct url
  for (const r of found) {
    if (!names.has(r.url)) {
      const res = await http.bytes(r.url, { 'User-Agent': UA });
      checkStatus(res, r.url);
      bytes.set(r.url, res.body);
      names.set(r.url, slug(r.family) + '-' + r.weight + (r.style === 'normal' ? '' : '-' + r.style) + '.woff2');
    }
  }
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  for (const [u, buf] of bytes) writeFileSync(join(dir, names.get(u)), buf);
  const rows = found.map((r) => ({ family: r.family, weight: r.weight, style: r.style, file: names.get(r.url), licence: 'see source', source: r.source }));
  writeFileSync(join(dir, 'fonts.json'), JSON.stringify(rows, null, 2) + '\n');
  return rows;
}

export const realHttp = {
  async text(url, headers) { const r = await fetch(url, { headers, signal: AbortSignal.timeout(30000) }); return { status: r.status, body: await r.text() }; },
  async bytes(url, headers) { const r = await fetch(url, { headers, signal: AbortSignal.timeout(30000) }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; },
};

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const a = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) { if (!argv[i].startsWith('--') || argv[i + 1] === undefined) { a.bad = true; break; } a[argv[i].slice(2)] = argv[i + 1]; }
  if (a.bad || !a.families || !a.out) { console.error('usage: node get-fonts.mjs --families "Lato:400,700;Other:400" --out DIR'); process.exit(2); }
  try {
    const rows = await getFonts({ families: a.families, out: a.out, http: realHttp });
    console.log('saved ' + rows.length + ' font rows in ' + resolve(a.out) + ': ' + rows.map((r) => r.file).join(', '));
  } catch (e) {
    console.error(String(e.message).replace(/\s+/g, ' '));
    process.exit(1);
  }
}
