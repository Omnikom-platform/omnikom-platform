// The view: what the machine hands to the templates (SEAMS section 7). Every key is always present (an empty string, false
// or an empty list when there is nothing), because a missing value throws in render.mjs.
import { fillArea } from './routes.mjs';
import { defaultSections, KINDS } from './types.mjs';
import { stop } from './stop.mjs';
import { dropRepeatedHeadings, tocFor, ledeIsLong } from './look.mjs';

export const val = (x) => (x && typeof x === 'object' && !Array.isArray(x) && 'value' in x ? x.value : x);
const str = (x) => { const v = val(x); return v == null ? '' : String(v); };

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
const ctaOf = (c) => (c && c.label && c.href ? { label: String(c.label), href: String(c.href) } : false);
const imageOf = (i) => (i && i.src ? { src: String(i.src), alt: i.alt == null ? '' : String(i.alt) } : false);

export function siteView(plan, { live = false, clientCss = false } = {}) {
  const c = plan.client || {}, contact = c.contact || {};
  const email = str(contact.email).trim();
  const a = val(contact.address) && typeof val(contact.address) === 'object' ? val(contact.address) : null;
  const legal = c.legal || {};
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
    badges: (legal.badges || []).map((id) => ({ id: String(id), label: badgeLabel(id) })),
    css: ['/assets/tokens.css', '/assets/site.css'].concat(clientCss ? ['/assets/client.css'] : []),
    js: '/assets/site.js',
    powered: { href: 'https://omnikom.io/', logo: '/assets/omnikom-logo.png', label: 'Powered by' },
  };
}

const isCurrent = (href, route) => href === route || (href !== '/' && href.endsWith('/') && route.startsWith(href));

export function menusFor(plan, route) {
  const m = plan.menus || {}, h = m.header || {}, f = m.footer || {};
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
      legal: (f.legal || []).map((i) => ({ label: String(i.label), href: String(i.href) })),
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
  return { serviceRoute, areaRoute, serviceAreaRoute };
}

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

export function pageView({ plan, entry, words = null, live = false, siteUrl = '', index, collections = new Map() }) {
  const area = entry.area;
  const pg = fillArea(entry.page, area);
  const route = entry.route, type = entry.type;
  const fm = (words && words.fm) || {};
  const title = fm.title || pg.title || '', description = fm.description || pg.description || '', h1 = fm.h1 || pg.h1 || title;
  const dropped = [];
  const drop = (section, item = '') => dropped.push({ route, section, item });
  const people = ((plan.client && plan.client.people) || []);
  const phone = phoneView(plan.client && plan.client.contact && plan.client.contact.phone);

  let list = Array.isArray(pg.sections) && pg.sections.length ? pg.sections : defaultSections(type);
  for (const s of list) if (!KINDS.includes(s.kind)) throw stop('G-KIND', route + ': unknown section kind "' + s.kind + '"');
  if (!list.some((s) => s.kind === 'hero')) list = [{ kind: 'hero' }].concat(list);
  const gap = !words && type !== 'notfound' && list.some((s) => s.kind === 'prose');
  let proseUsed = false, longLede = false;
  const coll = (s) => (collections.get(s.collection || pg.collection) || []).slice().sort(byDate);

  const fill = (s) => {
    switch (s.kind) {
      case 'hero': {
        const sub = (words && words.lede) || s.sub || '';
        if (ledeIsLong(sub)) longLede = true;
        return { eyebrow: s.eyebrow || '', heading: s.heading || h1, sub, image: s.image && s.image.src ? { src: String(s.image.src), alt: s.image.alt == null ? '' : String(s.image.alt), credit: s.image.credit == null ? '' : String(s.image.credit) } : false, cta: ctaOf(s.cta), cta2: ctaOf(s.cta2) };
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
        const items = s.items ? s.items.map((i) => ({ name: String(i.name), href: i.href || '' })) : (plan.areas || []).map((a) => ({
          name: a.name, href: (pg.service && index.serviceAreaRoute.get(pg.service + '|' + a.slug)) || index.areaRoute.get(a.slug) || '',
        }));
        return items.length ? { heading: s.heading || '', items } : (drop('areas'), null);
      }
      case 'faq': {
        const items = (s.items || []).map((i) => ({ q: String(i.q), a: String(i.a) }));
        return items.length ? { heading: s.heading || '', items } : (drop('faq'), null);
      }
      case 'reviews': {
        const items = [];
        for (const i of s.items || []) { if (i.source) items.push({ text: String(i.text), name: String(i.name || '') }); else drop('reviews', String(i.text || '')); }
        return items.length ? { heading: s.heading || '', items } : (drop('reviews'), null);
      }
      case 'posts': {
        const items = coll(s).map((c) => ({ title: c.title, href: c.route, date: c.date || '', excerpt: c.description || '' }));
        return items.length ? { heading: s.heading || '', items } : (drop('posts'), null);
      }
      case 'items': {
        const items = coll(s).map((c) => ({ title: c.title, href: c.route, image: c.image || false, meta: c.date ? [c.date] : [] }));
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
  const jsonld = faqs.length
    ? '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }).split('<').join('\\u003c') + '</script>'
    : '';

  const page = {
    route, type, bodyClass: 'page-' + type + (longLede ? ' has-long-lede' : ''), title: String(title), description: String(description), h1: String(h1),
    canonical: live && siteUrl && type !== 'notfound' ? siteUrl.replace(/\/+$/, '') + route : '',
    noindex: !live || type === 'notfound', jsonld,
    area: area ? { slug: area.slug, name: area.name, region: area.region } : false,
    draftNote: live ? '' : 'This is a draft. Forms on it do not send.',
  };
  return { page, sections, dropped, gap, longLede };
}
