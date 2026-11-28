// Redaction of a visitor's line before it leaves the browser, applied again in the endpoint (docs/advisor/r3/HANDOVER-collector.md):
// email -> [email]; a phone (7+ digits with separators or a leading +) -> [phone]; any other run of 5+ digits -> [digits]; the name slot's
// value (2+ letters, whole word, any case) -> [name]; then lower case, spaces collapsed, cut to 200 characters.
// Job C3 (the stress set): also an email spelled out ("x dot y at z dot com", "[at]", "[dot]") -> [email]; a name the visitor gives in the
// line ("my name is ...", or "this is" / "I am" / "I'm" before capitalised words) -> [name]; 5+ number words in a row -> [digits];
// a social handle (@name) -> [handle]; a street address (number, words, street word) -> [address]. omnikom.io passes no name slot.
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const AT = String.raw`\s*[[(]?\s*\bat\b\s*[\])]?\s*`, DOT = String.raw`\s*[[(]?\s*\bdot\b\s*[\])]?\s*`;
const SPELLED_EMAIL = new RegExp(String.raw`[\p{L}\p{N}._%+-]+(?:${DOT}[\p{L}\p{N}_-]+)*${AT}[\p{L}\p{N}_-]+(?:(?:${DOT}|\.)[\p{L}\p{N}_-]+)*(?:${DOT}|\.)(?:com|net|org|io|co|us|edu|gov|biz|info|me|ai)\b`, 'giu');
const NAME_WORD = String.raw`\p{Lu}[\p{Ll}'-]+`;
const NOT_NAME = String.raw`(?!(?:and|but|or|from|with|at|in|of|i|im|here|calling|again|looking|interested)\b)`;
const GIVEN_NAME = new RegExp(String.raw`(\bmy name(?:\s+is|'s)\s+|\bname\s*:\s*)${NOT_NAME}[\p{L}'-]{2,}(?:\s+${NOT_NAME}[\p{L}'-]{2,})?`, 'giu');
// case-sensitive on purpose: only capitalised words after "this is" are a name ("this is too expensive" stays)
// a word a dictation tool capitalises after "I'm" or "it's" ("I'm Interested", "it's Monday") is not a name
const cap = (words) => words.map((w) => '[' + w[0].toUpperCase() + w[0] + ']' + w.slice(1)).join('|');
const NOT_INTRO_NAME = `(?!(?:${cap(['interested', 'looking', 'calling', 'trying', 'thinking', 'wondering', 'hoping', 'planning', 'asking', 'sorry', 'great', 'good', 'fine', 'ok', 'okay', 'not', 'too', 'just', 'still', 'very', 'really', 'ready', 'sure', 'free', 'new', 'also', 'now', 'here', 'there', 'the', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])})\\b)`;
const INTRO_NAME = new RegExp(String.raw`(\b(?:[Tt]his is|[Ii] am|[Ii]'m|[Ii]t'?s)\s+)${NOT_INTRO_NAME}${NAME_WORD}(?:\s+${NAME_WORD}){0,2}`, 'gu');
const NUMBER_WORDS = /\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[\s,-]+){4,}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi;
const HANDLE = /(?<![\p{L}\p{N}._])@[\p{L}\p{N}_.]{2,}/gu;
// the words between the number and the street word are a street's name: a count word or a small word means "10 agents by the way", not an address
const NOT_STREET = String.raw`(?!(?:agents?|callers?|people|persons?|reps?|isas?|members?|teams?|offices?|leads?|calls?|records?|markets?|states?|hours?|days?|weeks?|months?|years?|minutes?|more|less|other|to|by|in|on|at|of|and|or|for|the|a|an|my|our|your|their|with|per|from|is|are|we|i|you|it|that|this)\b)`;
const ADDRESS = new RegExp(String.raw`\b\d{1,6}\s+(?:${NOT_STREET}[\p{L}'.-]+\s+){1,3}(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy|highway|ter|terrace|cir|circle)\b\.?`, 'giu');
const PHONE = /\+?\(?\d[\d\s().-]{5,}\d/g;
const DIGITS = /\d{5,}/g;
export const TEXT_MAX = 200;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redact(text, name) {
  let t = String(text ?? '');
  t = t.replace(EMAIL, '[email]');
  t = t.replace(SPELLED_EMAIL, '[email]');
  t = t.replace(HANDLE, '[handle]');
  t = t.replace(ADDRESS, '[address]');
  t = t.replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 7 ? '[phone]' : m));
  t = t.replace(DIGITS, '[digits]');
  t = t.replace(NUMBER_WORDS, '[digits]');
  t = t.replace(GIVEN_NAME, (m, intro) => intro + "[name]");
  t = t.replace(INTRO_NAME, (m, intro) => intro + "[name]");
  const n = typeof name === 'string' ? name.trim() : '';
  if (n.length >= 2) t = t.replace(new RegExp('(?<![\\p{L}\\p{N}])' + escapeRe(n) + '(?![\\p{L}\\p{N}])', 'giu'), '[name]');
  return t.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}
