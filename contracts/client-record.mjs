// The client's own facts (PLAN-TO-SITE): name, agent, phone, email, address and licences, each read from its named field of the client record.
// Never found by shape in another file: a sold listing's row holds a school district's phone, and it looks the same.
// The record: { date, name: {value, from}, agent?: {value, from}, phone: {value, from}, email: {value, from},
//   address?: {value: {street, city, region, postalCode, country}, from}, licences?: [{authority, number, from}] }; "from" = the file and field it was read from.
// strangers() reads a built page and names every phone, email, licence number and street address that is not the record's. Pure.
const FIELDS = ['name', 'agent', 'phone', 'email', 'address', 'licences', 'date'];
// the fact keys a facts row may not carry: the record is their only source
export const CLIENT_KEYS = new Set(['businessName', 'name', 'agentName', 'agent', 'phone', 'email', 'address', 'licence', 'licences', 'license', 'licenses']);
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';

export function readClient(rec) {
  const problems = [], r = rec && typeof rec === 'object' && !Array.isArray(rec) ? rec : {};
  for (const k of Object.keys(r)) if (!FIELDS.includes(k)) problems.push(`the client record has an unknown field "${k}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) problems.push('the client record has no date (YYYY-MM-DD)');
  for (const k of ['name', 'phone', 'email']) if (!r[k] || !filled(r[k].value)) problems.push(`the client record has no ${k}`);
  for (const k of ['name', 'agent', 'phone', 'email', 'address']) if (r[k] && !filled(r[k].from)) problems.push(`the client record's ${k} does not say which field it was read from`);
  for (const [i, l] of (r.licences || []).entries()) for (const k of ['authority', 'number', 'from']) if (!l || !filled(l[k])) problems.push(`the client record's licence ${i + 1} has no ${k}`);
  if (problems.length) return { problems, business: null, agent: null };
  const business = { businessName: r.name.value, phone: r.phone.value, email: r.email.value };
  if (r.address) business.address = r.address.value;
  if (r.licences) business.licences = r.licences.map(({ authority, number }) => ({ authority, number }));
  return { problems, business, agent: r.agent ? r.agent.value : null };
}

const digits = (v) => String(v).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const plain = (v) => String(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
const PHONES = [
  /(?<!\w)(?:\+?1[ .\u2013-]?)?(?:\(\d{3}\)|\d{3})[ .\u2013-]*\d{3}[ .\u2013-]?\d{4}(?!\w)/g,   // ten digits
  /(?<![\w.$-])(?<![\d)] ?)\d{3}-\d{4}(?![\w-])/g,                                           // seven, no area code
  /\+\d[\d ().-]{6,}\d/g,                                                                 // international
  /(?<=(?:tel|sms):)[^"'\s<>?]+/gi,
];
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const LICENCE = [/\b(?:licen[cs]e|lic|(?:cal)?[db]re|nmls)\b[^\d\n]{0,60}?(?<![\w$-])([A-Z-]*\d[\w-]{3,})/gi, /(?<!&)#\s?(\d{5,})/g];
const STREET = /\b\d{1,6} (?:[A-Z][\w'.]* ){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Parkway|Pkwy|Highway|Hwy|Circle|Cir|Terrace|Ter)\b/g;

// what a reader, a link or a machine gets from the page: its text (a block ends a line), its attribute values and its JSON-LD; web addresses are left out
function readable(html) {
  const doc = html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/https?:\/\/[^\s"'<>]+/g, '').replace(/(?:src|href)="\/[^"]*"/g, '');
  const values = [...doc.matchAll(/=\s*"([^"]*)"/g)].map((m) => m[1]).join('\n');
  const text = doc.replace(/<\/?(?:a|b|strong|i|em|span|small)\b[^>]*>/gi, '').replace(/<[^>]*>/g, '\n');
  return `${text}\n${values}`.replace(/&nbsp;|\u00a0/g, ' ').replace(/[\u2010\u2011]/g, '-').replace(/[ \t]+/g, ' ');
}

export function strangers(html, business) {
  const text = readable(html), out = new Set();
  const look = (what, res, mine) => { for (const re of res) for (const m of text.matchAll(re)) { const v = (m[1] || m[0]).trim(); if (!mine(v)) out.add(`the ${what} "${v}" is not in the client record`); } };
  look('phone', PHONES, (v) => digits(v) === digits(business.phone));
  look('email', [EMAIL], (v) => v.toLowerCase() === String(business.email).toLowerCase());
  const numbers = (business.licences || []).map((l) => plain(l.number));
  look('licence', LICENCE, (v) => /^(?:19|20)\d\d$/.test(v) || numbers.includes(plain(v)));
  look('address', [STREET], (v) => plain((business.address || {}).street || '').startsWith(plain(v)));
  return [...out];
}
