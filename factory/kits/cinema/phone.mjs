import { T } from './pack.mjs';
// her ONE phone number. Every form the site shows, the schema, the proofs and the
// launch check are made from DIGITS here; no other file types the number (proof/phone-source.test.mjs). A new number is this one line.
export const DIGITS = T("phone.DIGITS.s01");
const [a, b, c] = [DIGITS.slice(0, 3), DIGITS.slice(3, 6), DIGITS.slice(6)];
export const PHONE = `(${a}) ${b}-${c}`;            // shown on the page
export const TEL = `tel:+1${DIGITS}`;               // the Call links
export const SMS = `sms:+1${DIGITS}`;               // the Text links
export const PHONE_LD = `+1-${a}-${b}-${c}`;        // schema.org telephone
export const PHONE_INTL = `+1 ${a} ${b} ${c}`;      // the international form some page text uses ({{phone-intl}})
// the number in page text in any usual form (launch-check P2-Q2#4: a number that is not a tap-to-call link)
export const PHONE_RE = new RegExp(`(?:\\+1[ .-]?)?\\(?${a}\\)?[ .-]?${b}[ .-]?${c}`);
