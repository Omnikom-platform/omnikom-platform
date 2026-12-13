// The view: what the machine hands to the templates (SEAMS section 7). Every key is always present (an empty string, false
// or an empty list when there is nothing), because a missing value throws in render.mjs.
import { fillArea } from './routes.mjs';
import { defaultSections, KINDS } from './types.mjs';
import { stop } from './stop.mjs';
import { esc } from './render.mjs';
import { dropRepeatedHeadings, tocFor, ledeIsLong } from './look.mjs';
import { emptyMedia, areaPicture, picture, relOf, creditLine } from './media.mjs';

export const val = (x) => (x && typeof x === 'object' && !Array.isArray(x) && 'value' in x ? x.value : x);
const str = (x) => { const v = val(x); return v == null ? '' : String(v); };
import { ldScript, breadcrumbNode, businessNode, articleNode, faqNode } from './ld.mjs';

const BADGES = { 'equal-housing': 'Equal Housing Opportunity' };
const badgeLabel = (id) => BADGES[id] || String(id).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

function phoneView(p) {
  const raw = str(p).trim();
  if (!raw) return false;
  const digits = raw.replace(/\D/g, '');
  const m = /^1?(\d{3})(\d{3})(\d{4})$/.exec(digits);
  if (m) return { display: '(' + m[1] + ') ' + m[2] + '-' + m[3], href: 'tel:+1' + m[1] + m[2] + m[3] };
  return { display: raw, href: 'tel:' + (raw.startsWith('+') ? '+' : '') + digits };
}
// CORE-TEL: the client's own phone number, printed as plain text in body text, becomes a tel: link (the same display and href as the footer,
// so the nowrap rule on tel: links keeps it on one line). The text between tags is the only place it links: never inside a link, a heading,
// a button, a label, a form control, a script or a style, and never inside a tag (an attribute). No number in the text: the same string back.
const NO_LINK = new Set(['a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'script', 'style', 'button', 'label', 'select', 'option', 'textarea', 'title']);
const reOf = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function phoneLinker(plan) {
  const raw = str(plan && plan.client && plan.client.contact && plan.client.contact.phone).trim();
  const p = phoneView(raw);
  if (!p) return (html) => html;
  const forms = [...new Set([p.display, raw].filter(Boolean).flatMap((t) => [esc(t), t]))].sort((x, y) => y.length - x.length);
  const re = new RegExp('(?<!\\d)(?:' + forms.map(reOf).join('|') + ')(?!\\d)', 'g');
  return (html) => {
    let skip = 0;
    return String(html).split(/(<[^>]*>)/).map((part, i) => {
      if (i % 2) {
        const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(part);
        if (m && NO_LINK.has(m[2].toLowerCase())) skip = Math.max(0, skip + (m[1] ? -1 : 1));
        return part;
      }
      return skip ? part : part.replace(re, (t) => '<a href="' + p.href + '">' + t + '</a>');
    }).join('');
  };
}
const ctaOf = (c) => (c && c.label && c.href ? { label: String(c.label), href: String(c.href) } : false);

export function siteView(plan, { live = false, clientCss = false } = {}) {
  const c = plan.client || {}, contact = c.contact || {};
  const email = str(contact.email).trim();
  const a = val(contact.address) && typeof val(contact.address) === 'object' ? val(contact.address) : null;
  const legal = c.legal || {};
  const lineTexts = (legal.lines || []).filter((l) => !l.missing).map((l) => str(l.text).trim().toLowerCase()).filter(Boolean);
  const sameAsLine = (label) => lineTexts.includes(String(label).trim().toLowerCase());
  return {
    name: str(c.name),
    lang: 'en',
    draft: !live,
    year: (/^\d{4}/.exec((plan.provenance && plan.provenance.writtenAt) || '') || [''])[0],
    phone: phoneView(contact.phone),
    email: email ? { display: email, href: 'mailto:' + email } : false,
    address: a ? { street: a.street || '', city: a.city || '', region: a.region || '', postal: a.postal || '', line: [a.street, a.city, [a.region, a.postal].filter(Boolean).join(' ')].filter(Boolean).join(', ') } : false,
    hours: str(contact.hours),
    social: (c.social || []).map((s) => ({ label: String(s.label), href: str(s.href) })),
    legalLines: (legal.lines || []).map((l) => {
      const text = l.missing ? '' : str(l.text);
      if (l.missing || !text) { const q = l.question || 'What is the text of the legal line "' + l.id + '"?'; return { id: String(l.id), text: 'MISSING: ' + q, missing: true, question: q }; }
      return { id: String(l.id), text, missing: false, question: '' };
    }),
    // a badge that says what a legal line already says is shown once: the line stays, the box goes
    badges: (legal.badges || []).map((id) => ({ id: String(id), label: badgeLabel(id) })).filter((b) => !sameAsLine(b.label)),
    css: ['/assets/tokens.css', '/assets/site.css'].concat(clientCss ? ['/assets/client.css'] : []),
    js: '/assets/site.js',
    powered: { href: 'https://omnikom.io/', logo: '/assets/omnikom-logo.png', label: 'Powered by' },
  };
}

const isCurrent = (href, route) => href === route || (href !== '/' && href.endsWith('/') && route.startsWith(href));

export function menusFor(plan, route, { credits = false } = {}) {
  const m = plan.menus || {}, h = m.header || {}, f = m.footer || {};
  const legal = (f.legal || []).map((i) => ({ label: String(i.label), href: String(i.href) }));
  if (credits && !legal.some((i) => i.href === '/photo-credits/')) legal.push({ label: 'Photo credits', href: '/photo-credits/' });
  return {
    header: {
      mega: h.kind === 'mega',
      items: (h.items || []).map((i) => {
        const kids = (i.children || []).map((k) => ({ label: String(k.label), href: String(k.href) }));
        return { label: String(i.label), href: String(i.href), current: isCurrent(String(i.href), route), hasChildren: kids.length > 0, children: kids };
      }),
      cta: ctaOf(h.cta),
    },
    footer: {
      columns: (f.columns || []).map((c) => ({ title: String(c.title), items: (c.items || []).map((i) => ({ label: String(i.label), href: String(i.href) })) })),
      legal,
    },
  };
}

// where a service, an area or a service in an area has its page
export function makeIndex(plan, entries) {
  const serviceRoute = new Map(), areaRoute = new Map(), serviceAreaRoute = new Map();
  for (const e of entries) {
    if (e.type === 'service' && !e.familyId && e.page.service) serviceRoute.set(e.page.service, e.route);
    else if (e.type === 'area' && e.area) areaRoute.set(e.area.slug, e.route);
    else if (e.type === 'service-area' && e.area && e.page.service) serviceAreaRoute.set(e.page.service + '|' + e.area.slug, e.route);
  }
  // every route and the name a breadcrumb gives it: the menu's label when a menu names it, else the page's h1 or title
  const routes = new Set(entries.map((e) => e.route)), labels = new Map();
  const m = plan.menus || {};
  const menuItems = ((m.header && m.header.items) || []).flatMap((i) => [i].concat(i.children || [])).concat(((m.footer && m.footer.columns) || []).flatMap((c) => c.items || []));
  for (const i of menuItems) if (i.href && i.label && !labels.has(String(i.href))) labels.set(String(i.href), String(i.label));
  for (const e of entries) {
    const p = fillArea(e.page, e.area);
    if (!labels.has(e.route) && (p.h1 || p.title)) labels.set(e.route, String(p.h1 || p.title));
  }
  return { serviceRoute, areaRoute, serviceAreaRoute, routes, labels };
}

// "/buy/union-city/" -> "/buy/"; "/404.html" -> "/"
const parentOf = (route) => route.replace(/\/+$/, '').replace(/\/[^/]*$/, '') + '/';
const BUSINESS_PAGES = new Set(['home', 'about', 'contact']), ARTICLE_PAGES = new Set(['guide', 'post']);

const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || a.route.localeCompare(b.route);

function formView(plan, id, route, channel, live) {
  const f = (plan.forms || []).find((x) => x.id === id);
  if (!f) throw stop('G-FORM', route + ': the page uses the form "' + id + '", which the plan does not have');
  return {
    id: String(f.id), action: '/api/lead', submit: f.submit || 'Send',
    fields: (f.fields || []).map((x) => ({
      name: String(x.name), type: String(x.type || 'text'), label: String(x.label || x.name), required: !!x.required,
      isSelect: x.type === 'select', isTextarea: x.type === 'textarea', isInput: x.type !== 'select' && x.type !== 'textarea',
      options: (x.options || []).map(String),
    })),
    consent: str(f.consent && f.consent.text),
    hidden: [{ name: 'form', value: String(f.id) }, { name: 'page', value: route }, { name: 'channel', value: channel ? String(channel) : '' }],
    draftNote: live ? '' : 'This draft does not send your message.',
  };
}

// A family member page (one page per place): a select of the form that has an option equal to the page's place (trimmed, any case)
// starts on that option. The template prints every option as <option>text</option>, so the first equal option of such a select gets its
// "selected" attribute here, on the printed html; anything else (no place, no equal option, other fields) is returned as it came.
export function markAreaOption(html, form, areaName) {
  const want = String(areaName || '').trim().toLowerCase();
  if (!want || !form || !Array.isArray(form.fields)) return html;
  let out = html;
  for (const f of form.fields) {
    if (!f.isSelect) continue;
    const at = f.options.findIndex((o) => String(o).trim().toLowerCase() === want);
    if (at < 0) continue;
    const head = '<select id="f-' + esc(form.id) + '-' + esc(f.name) + '"';
    const from = out.indexOf(head), to = from < 0 ? -1 : out.indexOf('</select>', from);
    if (to < 0) continue;
    const parts = out.slice(from, to).split('<option>');   // parts[0] is the select tag; option i is parts[i + 1]
    if (parts.length <= at + 1) continue;
    out = out.slice(0, from) + parts.map((p, i) => (i === 0 ? p : (i === at + 1 ? '<option selected>' : '<option>') + p)).join('') + out.slice(to);
  }
  return out;
}

export function pageView({ plan, entry, words = null, live = false, siteUrl = '', index, collections = new Map(), media = emptyMedia() }) {
  const area = entry.area;
  const pg = fillArea(entry.page, area);
  const route = entry.route, type = entry.type;
  const fm = (words && words.fm) || {};
  const title = fm.title || pg.title || '', description = fm.description || pg.description || '', h1 = fm.h1 || pg.h1 || title;
  const dropped = [], noSize = [];
  const drop = (section, item = '') => dropped.push({ route, section, item });
  const people = ((plan.client && plan.client.people) || []);
  const phone = phoneView(plan.client && plan.client.contact && plan.client.contact.phone);

  let list = Array.isArray(pg.sections) && pg.sections.length ? pg.sections : defaultSections(type);
  for (const s of list) if (!KINDS.includes(s.kind)) throw stop('G-KIND', route + ': unknown section kind "' + s.kind + '"');
  if (!list.some((s) => s.kind === 'hero')) list = [{ kind: 'hero' }].concat(list);
  // questions the words file carries (its "## Questions" block): an faq section is added when the page has none
  const wq = ((words && words.questions) || []).map((i) => ({ q: String(i.q), a: String(i.a) }));
  if (wq.length && !list.some((s) => s.kind === 'faq')) {
    const at = list.map((s) => s.kind).lastIndexOf('prose');
    list = list.slice(); list.splice(at < 0 ? list.length : at + 1, 0, { kind: 'faq', heading: 'Questions' });
  }
  let faqUsed = false;
  const gap = !words && type !== 'notfound' && list.some((s) => s.kind === 'prose');
  let proseUsed = false, longLede = false;
  const coll = (s) => (collections.get(s.collection || pg.collection) || []).slice().sort(byDate);
  // every picture the page writes carries its size; one whose size cannot be read is listed (build.json noSize; a live build stops)
  const sized = (p) => { if (p && p.width === '' && !noSize.some((x) => x.src === p.src)) noSize.push({ route, src: p.src }); return p; };
  const imageOf = (i) => (i && i.src ? sized(picture(media, i.src, i.alt == null ? '' : i.alt)) : false);
  // the picture of an area, with its alt from credits.json (the area's name when the row has none)
  const areaImage = (a) => {
    const rel = a && areaPicture(media, a.slug);
    if (!rel) return false;
    const row = media.credit(rel);
    return sized(picture(media, '/media/' + rel, (row && String(row.alt || '').trim()) || a.name));
  };
  let heroImage = false;

  const fill = (s) => {
    switch (s.kind) {
      case 'hero': {
        // an area page and a family member page take their area's picture; a plan image is the hero of any other page
        let image = false;
        const ap = areaImage(area);
        if (ap) image = { ...ap, credit: creditLine(media.credit(relOf(ap.src))) };
        else if (s.image && s.image.src) {
          const p = imageOf(s.image);
          image = { ...p, credit: s.image.credit == null ? creditLine(media.credit(relOf(s.image.src))) : String(s.image.credit) };
        }
        if (image && !heroImage) heroImage = image;
        const sub = (words && words.lede) || s.sub || '';
        if (ledeIsLong(sub)) longLede = true;
        return { eyebrow: s.eyebrow || '', heading: s.heading || h1, sub, image, cta: ctaOf(s.cta), cta2: ctaOf(s.cta2) };
      }
      case 'prose': {
        const body = !proseUsed && words ? dropRepeatedHeadings(words.html, [h1, s.heading]) : '';
        proseUsed = true;
        if (!body.trim()) { drop('prose'); return null; }
        return { heading: s.heading || '', html: tocFor(body) + body };
      }
      case 'services': {
        const src = s.items || ((plan.rhythm && plan.rhythm.services) || []);
        const items = src.map((i) => ({
          name: String(i.name || i.title || ''), text: String(i.text || i.how || ''),
          href: i.href || (i.id && index.serviceRoute.get(i.id)) || '',
          cta: typeof i.cta === 'string' ? i.cta : (i.cta && i.cta.label) || '',
        }));
        return items.length ? { heading: s.heading || '', items } : (drop('services'), null);
      }
      case 'steps': {
        const items = (s.items || []).map((i, n) => ({ n: n + 1, title: String(i.title || ''), text: String(i.text || '') }));
        return items.length ? { heading: s.heading || '', items } : (drop('steps'), null);
      }
      case 'cards': {
        const items = (s.items || []).map((i) => ({ title: String(i.title || ''), text: String(i.text || ''), href: i.href || '', image: imageOf(i.image) }));
        return items.length ? { heading: s.heading || '', items } : (drop('cards'), null);
      }
      case 'stats': {
        const items = [];
        for (const i of s.items || []) { if (i.source) items.push({ value: String(i.value), label: String(i.label || '') }); else drop('stats', String(i.label || '')); }
        return items.length ? { heading: s.heading || '', items } : (drop('stats'), null);
      }
      case 'areas': {
        const items = s.items ? s.items.map((i) => ({ name: String(i.name), href: i.href || '', image: areaImage((plan.areas || []).find((a) => a.slug === i.slug || a.name === i.name)) })) : (plan.areas || []).map((a) => ({
          name: a.name, href: (pg.service && index.serviceAreaRoute.get(pg.service + '|' + a.slug)) || index.areaRoute.get(a.slug) || '', image: areaImage(a),
        }));
        return items.length ? { heading: s.heading || '', items } : (drop('areas'), null);
      }
      case 'faq': {
        const items = (s.items || []).map((i) => ({ q: String(i.q), a: String(i.a) })).concat(faqUsed ? [] : wq);
        faqUsed = true;
        return items.length ? { heading: s.heading || '', items } : (drop('faq'), null);
      }
      case 'reviews': {
        const items = [];
        for (const i of s.items || []) { if (i.source) items.push({ text: String(i.text), name: String(i.name || '') }); else drop('reviews', String(i.text || '')); }
        return items.length ? { heading: s.heading || '', items } : (drop('reviews'), null);
      }
      case 'posts': {
        const items = coll(s).map((c) => ({ title: c.title, href: c.route, date: c.date || '', excerpt: c.description || '', image: sized(c.image || false) }));
        return items.length ? { heading: s.heading || '', items } : (drop('posts'), null);
      }
      case 'items': {
        const items = coll(s).map((c) => ({ title: c.title, href: c.route, image: sized(c.image || false), meta: c.date ? [c.date] : [] }));
        const empty = s.empty || '';
        return items.length || empty ? { heading: s.heading || '', items, empty } : (drop('items'), null);
      }
      case 'team': {
        const src = s.items || people;
        const items = src.map((i) => ({ name: str(i.name), role: str(i.role), licence: str(i.licence), image: imageOf(i.image), href: i.href || '' }));
        return items.length ? { heading: s.heading || '', items } : (drop('team'), null);
      }
      case 'form': {
        const id = s.form || pg.form;
        if (!id) { drop('form'); return null; }
        return { heading: s.heading || '', form: formView(plan, id, route, pg.channel, live) };
      }
      case 'calculator':
        return { heading: s.heading || '', calc: s.calc || 'mortgage' };
      case 'cta': {
        if (!s.heading && !s.text && !ctaOf(s.cta)) { drop('cta'); return null; }
        return { heading: s.heading || '', text: s.text || '', cta: ctaOf(s.cta), phone: s.phone === false ? false : phone };
      }
      default: throw stop('G-KIND', route + ': unknown section kind "' + s.kind + '"');
    }
  };

  const sections = [];
  for (const s of list) {
    const d = fill(s);
    if (d) sections.push({ kind: s.kind, id: '', first: false, ...d });
  }
  sections.forEach((s, i) => { s.id = s.kind + '-' + i; s.first = i === 0; });

  const faqs = sections.filter((s) => s.kind === 'faq').flatMap((s) => s.items);
  const base = siteUrl.replace(/\/+$/, '');
  const crumbs = [{ name: 'Home', route: '/' }];
  if (route !== '/') {
    const up = parentOf(route);
    if (up !== '/' && index.routes && index.routes.has(up)) crumbs.push({ name: index.labels.get(up) || up, route: up });
    crumbs.push({ name: String(h1), route });
  }
  const graph = [breadcrumbNode(crumbs, base)];
  if (BUSINESS_PAGES.has(type)) {
    const c = plan.client || {}, ad = val(c.contact && c.contact.address);
    graph.push(businessNode({
      kind: c.kind, name: str(c.name), base, phone: phone ? phone.href.replace(/^tel:/, '') : '',
      address: ad && typeof ad === 'object' ? ad : null, areas: (plan.areas || []).map((x) => x.name),
      social: (c.social || []).map((x) => str(x.href)).filter(Boolean),
    }));
  }
  if (ARTICLE_PAGES.has(type)) graph.push(articleNode({ headline: String(h1), description: String(description), author: str(plan.client && plan.client.name), url: base ? base + route : '', published: fm.date, modified: fm.modified || fm.updated }));
  if (faqs.length) graph.push(faqNode(faqs));
  const jsonld = ldScript(graph);

  const page = {
    route, type, bodyClass: 'page-' + type + (longLede ? ' has-long-lede' : ''), title: String(title), description: String(description), h1: String(h1),
    canonical: live && siteUrl && type !== 'notfound' ? siteUrl.replace(/\/+$/, '') + route : '',
    noindex: !live || type === 'notfound', jsonld,
    area: area ? { slug: area.slug, name: area.name, region: area.region } : false,
    draftNote: live ? '' : 'This is a draft. Forms on it do not send.',
  };
  return { page, sections, dropped, gap, longLede, noSize, noPicture: !!area && !heroImage };
}
