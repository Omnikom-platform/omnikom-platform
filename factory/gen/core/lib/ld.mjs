// JSON-LD for a page (CORE-SEO): the nodes, the escaping and the gate check. Node built-ins only; nothing here knows a client.
// A page writes ONE script holding an @graph, so the layout slot page.jsonld stays one raw script (SEAMS section 7).
// Every value comes from the plan or the words file: no rating, review, price or opening hours is ever written (R17).

// escape so a value can never close the tag or start another: < > & and the two JS line separators leave as \uXXXX
export function ldJson(obj) {
  return JSON.stringify(obj).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function ldScript(graph) {
  if (!graph || !graph.length) return '';
  return '<script type="application/ld+json">' + ldJson({ '@context': 'https://schema.org', '@graph': graph }) + '</script>';
}

// client kind -> schema.org type; anything else is a LocalBusiness
const BUSINESS = {
  'real-estate-agent': 'RealEstateAgent', 'dental-practice': 'Dentist', dentist: 'Dentist', 'law-firm': 'LegalService',
  accountant: 'AccountingService', 'insurance-agent': 'InsuranceAgency', restaurant: 'Restaurant', plumber: 'Plumber', electrician: 'Electrician',
};
export const businessType = (kind) => (Object.hasOwn(BUSINESS, String(kind || '')) ? BUSINESS[String(kind || '')] : 'LocalBusiness');

export function breadcrumbNode(crumbs, base) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: base + c.route })),
  };
}

// only the keys the plan holds: a missing fact is a missing key
export function businessNode({ kind, name, base, phone, address, areas, social }) {
  const n = { '@type': businessType(kind), name };
  if (base) n.url = base + '/';
  if (phone) n.telephone = phone;
  if (address) {
    const a = { '@type': 'PostalAddress' };
    if (address.street) a.streetAddress = address.street;
    if (address.city) a.addressLocality = address.city;
    if (address.region) a.addressRegion = address.region;
    if (address.postal) a.postalCode = address.postal;
    n.address = a;
  }
  if (areas && areas.length) n.areaServed = areas.map((x) => ({ '@type': 'City', name: x }));
  if (social && social.length) n.sameAs = social;
  return n;
}

const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;
export function articleNode({ headline, description, author, url, published, modified }) {
  const n = { '@type': 'Article', headline, description, author: { '@type': 'Organization', name: author } };
  if (url) n.mainEntityOfPage = url;
  if (published && DATE.test(published)) n.datePublished = published;
  if (modified && DATE.test(modified)) n.dateModified = modified;
  return n;
}

export const faqNode = (items) => ({ '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });

// G-LD: every ld+json block of a built page must parse as JSON (an object or a list)
export function checkLd(page) {
  const probs = [];
  const re = /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(page.html))) {
    n++;
    let ok = true;
    try { const j = JSON.parse(m[1]); ok = j !== null && typeof j === 'object'; } catch { ok = false; }
    if (!ok) probs.push({ gate: 'G-LD', route: page.route, msg: page.route + ': JSON-LD block ' + n + ' does not parse as JSON' });
  }
  return probs;
}
