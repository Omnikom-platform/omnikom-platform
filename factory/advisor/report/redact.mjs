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
// Job C4 (held-out measure 1: a name with a postal address, and a licence number with a date of birth, left the browser in a report). By KIND:
// - date of birth: any date after a birth word (dob, born, birthday, date of birth), a bare year too; with no birth word, a full date whose
//   year is a birth year (1900 to 2012, or two digits 30 to 99) -> [dob]. A recent date or one with no year ("12/1", "June 1, 2021") stays.
// - licence or ID number: a number with 4+ digits after an ID word (licence, lic, DL, passport, ID, SSN, NMLS, DRE, tax ID, account number,
//   routing, IBAN...), letters and dashes included; an upper-case letter prefix with 5+ digits ("X1234567") -> [id].
// - postal address: a street address with a house letter (221B), an ordinal street (57th), a direction (NW), a unit (Apt 4B, Suite 1200);
//   a PO box; a flat, apartment or suite number; a number after an address word ("address:", "live at", "ship to"); a UK or Canadian postcode.
// - a name next to any of them: 2 or 3 capitalised words (or a title and a name) right before or after an [address], [id], [dob], [phone],
//   [email] or [postcode], with only link words between ("at", "license", "dob", "for"); two lower-case words before ", [address]".
const UNIT = String.raw`(?:apt|apartment|unit|suite|ste|flat|floor|fl|room|rm|bldg|building)\.?\s*#?\s*[\p{L}\p{N}-]*\d[\p{L}\p{N}-]*`;
const ADDRESS = new RegExp(String.raw`\b\d{1,6}[a-z]?(?:-\d{1,6})?\s+(?:${NOT_STREET}[\p{L}\p{N}'.-]+\s+){1,3}(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy|highway|ter|terrace|cir|circle|row|square|sq|trail|trl|crescent|cres|close|walk|loop|plaza|pike|grove|mews|alley)\b\.?(?:\s+(?:n|s|e|w|ne|nw|se|sw)\b\.?)?(?:\s*,?\s*${UNIT})?`, 'giu');
const ADDR_WORD = String.raw`(\b(?:(?:my|our|the|home|mailing|postal|street|shipping)\s+)*address(?:\s+is)?\s*[:=-]?\s*|\b(?:live|lives|living|reside|resides|residing|located)\s+at\s+|\b(?:ship|shipping|mail|mailing|deliver|delivery)\s+to\s+)`;
const ADDR_KEYED = new RegExp(String.raw`${ADDR_WORD}(${NOT_STREET}\d{1,6}[a-z]?\b(?:\s+${NOT_STREET}[\p{L}\p{N}'.-]+){1,5}?)(?=\s*(?:[,.;!?]|$|\s+(?:in|and|but|please|for|with)\b))`, 'giu');
const PO_BOX = /\b(?:p\.?\s?o\.?\s*box|post\s+office\s+box)\s*#?\s*\d+\b/giu;
const UNIT_ALONE = /\b(?:apt|apartment|suite|ste|flat|unit)\.?\s*#?\s*\d+[a-z]?\b/giu;
const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/g;
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const ORD = '(?:st|nd|rd|th)?';
const DATE = String.raw`(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|${MONTH}\s+\d{1,2}${ORD},?\s+\d{2,4}|\d{1,2}${ORD}\s+(?:of\s+)?${MONTH},?\s+\d{2,4})`;
const DOB_WORD = String.raw`(?:\bd\.?o\.?b\b\.?|\bdate\s+of\s+birth\b|\bbirth\s*(?:date|day)\b|\bb-?day\b|\bborn(?:\s+(?:on|in))?\b)`;
const DOB_KEYED = new RegExp(String.raw`(${DOB_WORD}(?:\s*(?:is|was|:|-|=|,))*\s*)(?:${DATE}|${MONTH}\s+\d{4}|\b(?:19|20)\d{2}\b)`, 'giu');
const DATE_ALONE = new RegExp(String.raw`\b${DATE}(?!\d)`, 'giu');
const birthYear = (d) => { const y = d.match(/(\d+)\D*$/)?.[1] ?? ''; const n = Number(y); return y.length === 4 ? n >= 1900 && n <= 2012 : y.length === 2 && n >= 30; };
const ID_WORD = String.raw`(?:driver'?s?\s+licen[cs]e|licen[cs]e|lic|dl|passport|nmls|dre|bre|ssn|sin|itin|ein|tin|tax\s+id|social\s+security|id|routing|iban|swift|(?:account|acct)\s*(?:number|num|no|#)|member(?:ship)?\s+id|permit)`;
const ID_KEYED = new RegExp(String.raw`(\b${ID_WORD}\b\.?(?:[\s:#.=]|\b(?:number|num|no|nr|is|id)\b)*)((?:[A-Za-z]{1,3}[\s-]?)?[A-Za-z0-9]*\d[A-Za-z0-9]*(?:-[A-Za-z0-9]+)*)`, 'giu');
const ID_SHAPE = /\b[A-Z]{1,3}-?\d{5,}[A-Z]?\b|\b[A-Z]\d{3}-\d{3,4}-\d{3,4}\b/g;
const PRIV = String.raw`\[(?:address|id|dob|phone|email|postcode)\]`;
const NOT_CAP = String.raw`(?!(?:My|The|Our|We|Hi|Hello|Hey|Dear|Please|Send|Mail|Call|Email|Text|Address|Born|Date|License|Licence|Passport|Ship|Office|Home|Main|Street|Account|Routing|And|Or|At|For|From|In|On|Of|To|Phone|Cell|Is|It|This|That|Here|There|Yes|No|Ok|Okay|Thanks|Thank|Sorry|Real|Estate|Post|Code|Mr|Mrs|Ms|Dr|January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b)`;
const CAP_WORD = String.raw`${NOT_CAP}\p{Lu}[\p{Ll}'-]+`;
const CAP_NAME = String.raw`(?:(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+${CAP_WORD}(?:\s+${CAP_WORD}){0,2}|${CAP_WORD}(?:\s+${CAP_WORD}){1,2})`;
const LINK = String.raw`(?:[\s,:;#-]+(?:at|of|from|lives|living|resides|located|address|is|dob|d\.o\.b\.?|born|on|date|birth|license|licence|lic|number|no|dl|id|ssn|passport|phone|tel|cell|email|mail)\b\.?){0,3}[\s,:;#-]*`;
const NAME_BEFORE = new RegExp(String.raw`${CAP_NAME}(?=${LINK}${PRIV})`, 'gu');
const NAME_AFTER = new RegExp(String.raw`(${PRIV}[\s,;:-]*(?:(?:for|of|holder|owner|name|named|is)\s*:?\s+)?)${CAP_NAME}`, 'gu');
const NOT_LOW = String.raw`(?!(?:hi|hello|hey|there|my|our|your|the|a|an|this|that|it|is|and|or|so|ok|okay|yes|no|please|thanks|office|home|address|mail|send|ship|to|at|in|on|of|for|from|we|i|you|me|us|here|live|new|old|main|street|work|call|text|email|now|then|also|just)\b)`;
const NAME_LOWER = new RegExp(String.raw`(^|[.!?]\s+|\b(?:to|for|name|named|is)\s+)${NOT_LOW}[\p{Ll}'-]{2,}\s+${NOT_LOW}[\p{Ll}'-]{2,}(?=\s*,\s*\[address\])`, 'gu');
const PHONE = /\+?\(?\d[\d\s().-]{5,}\d/g;
const DIGITS = /\d{5,}/g;
export const TEXT_MAX = 200;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redact(text, name) {
  let t = String(text ?? '');
  t = t.replace(EMAIL, '[email]');
  t = t.replace(SPELLED_EMAIL, '[email]');
  t = t.replace(HANDLE, '[handle]');
  t = t.replace(DOB_KEYED, (m, intro) => intro + '[dob]');
  t = t.replace(DATE_ALONE, (m) => (birthYear(m) ? '[dob]' : m));
  t = t.replace(ID_KEYED, (m, intro, id) => ((id.match(/\d/g) || []).length >= 4 && !/^[a-z]+\s/.test(id) ? intro + '[id]' : m));
  t = t.replace(ID_SHAPE, '[id]');
  t = t.replace(PO_BOX, '[address]');
  t = t.replace(ADDRESS, '[address]');
  t = t.replace(ADDR_KEYED, (m, intro) => intro + '[address]');
  t = t.replace(UNIT_ALONE, '[address]');
  t = t.replace(POSTCODE, '[postcode]');
  t = t.replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 7 ? '[phone]' : m));
  t = t.replace(DIGITS, '[digits]');
  t = t.replace(NUMBER_WORDS, '[digits]');
  t = t.replace(GIVEN_NAME, (m, intro) => intro + "[name]");
  t = t.replace(INTRO_NAME, (m, intro) => intro + "[name]");
  t = t.replace(NAME_BEFORE, '[name]');
  t = t.replace(NAME_AFTER, (m, intro) => intro + '[name]');
  t = t.replace(NAME_LOWER, (m, intro) => intro + '[name]');
  const n = typeof name === 'string' ? name.trim() : '';
  if (n.length >= 2) t = t.replace(new RegExp('(?<![\\p{L}\\p{N}])' + escapeRe(n) + '(?![\\p{L}\\p{N}])', 'giu'), '[name]');
  return t.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}
