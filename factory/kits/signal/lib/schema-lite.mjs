// A small JSON Schema reader: only what pack.schema.json uses. type (one name or a list), required, properties, additionalProperties (a schema),
// items (a schema), minItems, minLength, pattern, enum. Each fault is { key, msg }: the dotted key and what is wrong. A schema's "description"
// says what the value is, and is named in a "missing" fault so the person who fixes the pack knows what to write.
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const isType = (v, t) => (t === 'number' ? typeof v === 'number' : t === 'integer' ? Number.isInteger(v) : typeOf(v) === t);
const named = (p) => p.reduce((s, k) => (typeof k === 'number' ? `${s}[${k}]` : s ? `${s}.${k}` : String(k)), '');

export function validate(value, schema, p = [], out = []) {
  const types = [].concat(schema.type || []);
  if (types.length && !types.some((t) => isType(value, t))) { out.push({ key: named(p), msg: `must be ${types.join(' or ')}, found ${typeOf(value)}` }); return out; }
  if (schema.enum && !schema.enum.includes(value)) out.push({ key: named(p), msg: `must be one of ${schema.enum.map((x) => JSON.stringify(x)).join(', ')}` });
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) out.push({ key: named(p), msg: 'is empty' });
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push({ key: named(p), msg: `does not match ${schema.pattern}` });
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) out.push({ key: named(p), msg: `needs at least ${schema.minItems} item(s), has ${value.length}` });
    if (schema.items) value.forEach((x, i) => validate(x, schema.items, [...p, i], out));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required || []) if (!(k in value)) { const d = (schema.properties?.[k] || {}).description; out.push({ key: named([...p, k]), msg: 'is missing' + (d ? ` (${d})` : '') }); }
    for (const [k, v] of Object.entries(value)) {
      const sub = schema.properties?.[k] || (schema.additionalProperties && typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null);
      if (sub) validate(v, sub, [...p, k], out);
    }
  }
  return out;
}
