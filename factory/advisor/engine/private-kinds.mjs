// Job C4: the kinds of private data the chat steers to the "please don't share personal details here" line (privacy.pii), on top of the
// pack's PII pattern. Small on purpose: it ships in the chat bundle (test-budget.mjs). What leaves the browser in a report is redacted
// again, kind by kind, by factory/advisor/report/redact.mjs.
// - date of birth: a date or a year after a birth word (dob, born, birthday, date of birth); a full date with a birth year (1900 to 2012)
// - licence or ID number: 5+ digits after an ID word (licence, DL, passport, SSN, social, tax ID, account, routing, IBAN...); a capital
//   letter prefix and 5+ digits ("P4433221"); "my license in 2015" stays
// - postal address ("postal"): a street address, a PO box or a unit, counted only when it is the visitor's: a name next to it ("I'm Tom Reed",
//   "Jane Diaz, 12 Elm St") or an address word ("my address", "I live at", "ship it to"). "Write a listing for 123 Main St" stays.
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const DATE = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH},?\\s+\\d{4})`;
const DOB = new RegExp(`(?:\\bd\\.?o\\.?b\\b|\\bdate of birth\\b|\\bbirth ?(?:date|day)\\b|\\bborn\\b)[^\\d]{0,12}(?:${DATE}|\\b(?:19|20)\\d{2}\\b)`, "i");
const DATES = new RegExp(`\\b${DATE}(?!\\d)`, "gi");
const ID = /\b(?:licen[cs]e|lic|dl|passport|nmls|dre|ssn|social|tax id|id|account|acct|routing|iban)\b[\s\w:#.=-]{0,20}?\b([a-z]{0,3}[\s-]?\d[\d\s-]{2,}\d[a-z]?)\b/gi;
const ID_SHAPE = /\b[A-Z]{1,3}-?\d{5,}[A-Z]?\b/;
const ADDRESS = /\b\d{1,6}[a-z]?\s+(?!(?:agents?|callers?|people|leads?|calls?|records?|hours?|days?|weeks?|months?|years?|minutes?|of|in|to|by)\b)(?:[a-z'.-]+\s+){1,3}(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy|highway|ter|terrace|cir|circle|trail)\b|\bp\.?\s?o\.?\s*box\s*#?\s*\d+|\b(?:apt|apartment|suite|unit)\.?\s*#?\s*\d+/i;
const THEIRS = /\b(?:my|our) (?:home |mailing |street |postal )?address\b|\bi live\b|\blive (?:at|on)\b|\b(?:mail|send|ship) (?:it |them |this |that |the \w+ )?to\b|\bmy name\b/i;
const NAMED = /\b(?:I'm|I am|this is|[Ii]t's) [A-Z][a-z]+|\b[A-Z][a-z]+ [A-Z][a-z]+,?\s+\d/;
const birthYear = (d) => { const y = Number(d.match(/(\d{4})\D*$/)?.[1]); return y >= 1900 && y <= 2012; };

export function privateKinds(text) {
  const t = String(text ?? "").slice(0, 2000), kinds = [];
  if (DOB.test(t) || (t.match(DATES) ?? []).some(birthYear)) kinds.push("dob");
  if ([...t.matchAll(ID)].some((m) => m[1].replace(/\D/g, "").length >= 5) || ID_SHAPE.test(t)) kinds.push("id");
  if (ADDRESS.test(t) && (THEIRS.test(t) || NAMED.test(t))) kinds.push("postal");
  return kinds;
}
