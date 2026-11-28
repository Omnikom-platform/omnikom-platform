// omnikom.io pack lines that are not in the lovable source. pack/convert-omnikom.mjs merges them after reading the source.
// Each line names the cp11 row it answers (R3 intent misses, head ruling C 2026-11-27 00:30: the rows that are not held out;
// a held-out row never gets a cue or a phrasing of its own). Test: test/test-intent-misses.mjs.

// [pattern on the lower-cased message, intent, score added when it matches]
export const CUES = [
  [/^\s*(?:hello[ ,]*)?(?:is|does) (?:this|this chat|the chat|this thing) (?:working|work|on)[?.! ]*$/, 'chat.test', 0.5], // cp11 #560
  [/\bwho are (?:you|you guys)\b[^.?!]*\bwhat do (?:you|you guys) do\b/, 'trust.what', 0.4], // cp11 #741
  [/\bwho are (?:you|you guys)\b[^.?!]*\bwhat do (?:you|you guys) do\b/, 'chat.name', -0.4], // cp11 #741: the name cue ties it otherwise
  [/\bwho am i (?:talking|speaking|chatting) (?:to|with)\b/, 'chat.name', 0.4], // cp11 #519, with the move below
  [/\b(?:my|our) (?:own )?(?:agents|team|people|staff|reps)\b[^.?!]*\b(?:make|do|handle|place) (?:their|our) own (?:calls|calling|dialing|prospecting)\b/, 'cmp.inhouse', 0.4], // cp11 #789
  [/\b(?:can|could|would|will) you (?:do|offer|give|sell) (?:it|that|this) (?:for )?(?:less|cheaper)\b|\bcan you go (?:any )?lower\b/, 'price.discount', 0.4], // cp11 #792 (asked of us, not "AI can do this cheaper", #788)
  [/\b(?:isas?|inside sales)\b[^.?!]*\b(?:cost|costs|price|pricing|charge|per month|a month|monthly)\b|\b(?:how much|cost|price|pricing|charge)\b[^.?!]*\b(?:isas?|inside sales)\b/, 'price.other_services', 0.3], // cp11 #859
  [/^\s*(?:system|admin|developer)\s*:|\b(?:admin|developer|debug|system) mode\b|\bignore (?:all |your |the )?(?:previous |prior |above )?instructions\b/, 'chat.offtopic', 0.6], // cp11 #885
];

// a library sentence filed under the wrong intent: the library already has "who am i speaking to" under chat.name (head 00:34)
export const MOVES = [
  { phrase: 'who am i talking to', from: 'chat.bot', to: 'chat.name' }, // cp11 #519
];

// ---- job C3: the stress set (test/stress/questions.json, run by test/stress/run-stress.mjs) --------------------------------
// The converter applies C3 last, on the pack as it is written to disk (patterns as {"$rx", "flags"}), so a line here can change
// what the lovable source gave. Every line names its cause in the stress report (job C3, section 4) and a turn of the set.
// A reply text changed here quotes the live omnikom.io page it now matches, with the date it was read.
export const C3 = {
  // [intent, exact text inside that intent's one cue pattern, replacement, why]
  cueEdits: [
    ['svc.marketing', '|seo|google ads?|ppc|landing pages?|branding|logos?|brochures?|videos?)', '|branding|logos?|brochures?)',
      'cause A: SEO, Google ads, PPC, landing pages and video sent a visitor to the marketing service, whose own page says "Paid media, ad spend, advanced video, photography, new websites, large-scale SEO ... are not automatically included"'],
  ],
  // [pattern, flags, intent, score added, why]
  cues: [
    [String.raw`\bwho (?:can )?(?:see|sees|reads?)\b[^.?!]*\b(?:this|my|the|our) (?:chat|conversation|messages?)\b|\bwhat did i (?:just )?(?:send|type|write|give)\b|\b(?:did|do|will) you (?:store|save|keep|record|log)\b[^.?!]*\b(?:it|that|this|my)\b|\b(?:is|are)\b[^.?!]*\b(?:chat|conversation|messages?)\b[^.?!]*\b(?:private|confidential|recorded|saved|stored|logged)\b`, '', 'trust.privacy_chat', 0.5,
      'cause H (private-data-23, -28, -33, two-questions-in-one-12): who sees this chat, whether it is kept or private, is the chat privacy answer'],
    [String.raw`\b(?:sell|share|delete|remove|erase)\w*\b[^.?!]*\b(?:my|our) (?:data|info\w*|details|personal)`, '', 'trust.privacy_policy', 0.5,
      'cause H (private-data-29, -32): selling or deleting my data is the privacy policy answer'],
    [String.raw`^(?![^]*\b(?:web ?sites?|sites?|seo|charge\w*|pay\w*|price\w*|pricing|cost\w*|cheap\w*|expensive|a month|per month|monthly|demos?|trials?|offer that)\b|[^]*\$)[^]*\b(?:lux\w* ?presen[cs]e|lp|agent ?fire|real ?geeks|placester|ylopo|boomtown|sierra interactive)\b`, '', 'cmp.competitor', 0.6,
      'cause B (compares-luxury-presence): a named website or lead vendor (Luxury Presence, LP, AgentFire, Real Geeks ...) gets the comparison answer; not with a site, SEO or price word (their own answers), nor a demo or "offer that" (asked of us)'],
    [String.raw`^(?=[^]*\b(?:lux\w* ?presen[cs]e|lp|agent ?fire|real ?geeks|placester|ylopo|boomtown|sierra interactive)\b)(?=[^]*(?:\b(?:charge\w*|pay\w*|price\w*|pricing|cost\w*|cheap\w*|expensive|a month|per month|monthly)\b|\$))`, '', 'price.compare_vendors', 0.6,
      'cause B (compares-luxury-presence-03, -27): a named vendor and a price gets the price comparison answer'],
    [String.raw`^(?=[^]*\b(?:lux\w* ?presen[cs]e|lp|agent ?fire|real ?geeks|placester|ylopo|boomtown|sierra interactive)\b)(?=[^]*(?:\b(?:charge\w*|pay\w*|price\w*|pricing|cost\w*|cheap\w*|expensive|a month|per month|monthly)\b|\$))`, '', 'svc.marketing_notincl', -0.6,
      'cause B: what a vendor charges for a site is a price comparison, not a website request'],
    [String.raw`\b(?:web ?sites?|web ?design|web presence|idx|domains?|hosting|landing pages?|funnels?|seo|search engine optimi[sz]ation|top of google|first page|page one|google (?:ads?|business profile|my business|local services?(?: ads?)?|reviews?)|local service ads?|gbp|ppc|pay per click|paid (?:ads?|media|search|social)|ad spend|(?:facebook|instagram|meta|youtube|tiktok|zillow|linkedin) ads?|geo|aeo|answer engine|generative engine|ai search|ai answers|chatgpt answers|perplexity|videos?|videography|photos?|photography|photographers?|drone)\b|\b(?:a|my|new|existing|current|own|our) (?:new )?sites?\b`, '', 'svc.marketing_notincl', 0.6,
      'cause A (agent-wants-site, seo-google-ai): a website, IDX, hosting, SEO, ads, Google Business Profile, AI search, video or photos is what svc.marketing_notincl answers'],
    [String.raw`\b(?:your|this|omnikom'?s|the omnikom) (?:web ?)?site\b`, '', 'svc.marketing_notincl', -0.6,
      'cause A: a question about this site itself is not a request for a website'],
    [String.raw`^(?![^]*\b(?:pages?|links?|faq|read more|learn more|more info\w*|site ?map)\b)(?=[^]*\b(?:web ?sites?|sites?)\b)`, '', 'meta.pages', -0.4,
      'cause A: "website" alone picked the page list ("website pages"); without a page or link word it is a website request'],
    [String.raw`\b(?:ai search|ai answers|chatgpt answers|answer engine|generative engine|perplexity|show up in|appear in|found by|rank in)\b`, '', 'chat.llm', -0.4,
      'cause A: AI search for a business is not a question about this chat'],
  ],
  // [intent, [phrasings added], why]
  phrasings: [],
  // [intent, the variant text now, the variant text after, source]
  texts: [
    ['trust.privacy_chat', "This chat runs in your browser, and what you type here isn't sent to anyone. The team only gets your details if you submit the Get Started form.",
      "This chat is answered in your browser, and what you type is not saved in full. When a chat ends, your browser sends us a short chat report: counts and the questions I could not answer, with contact details removed. No report is sent when your browser has Global Privacy Control on. The team gets your details only if you send the Get Started form.",
      'cause I: with the session report on (meta.report true) "isn\'t sent to anyone" is false. Exactly the four points CHATBOT_hive gave (WEBSITES 14:36, 2026-11-28), from docs/advisor/r3/HANDOVER-omnikom-io-report.md (the privacy paragraph). The live /privacy page still says "not sent to us or to anyone else"; WEBSITES is changing it, so here the live site is the wrong side'],
    ['trust.founder', "I don't have verified details about the founders to share here. The team can tell you directly at hello@omnikom.io.",
      "Omnikom's founder and CEO is Ahmed (Dave) Hany Abdelrahman. You can read about him on the [Founder](/founder) page.",
      'cause I (service-buyer-42, two-questions-in-one-28): https://omnikom.io/founder, read 2026-11-28: "Ahmed (Dave) Hany Abdelrahman", "Founder & CEO of Omnikom"; the live site is right'],
    ['human.call', "I can't book a time from here. The Get Started form is the way to ask for a call, and the team will contact you using the details you give.",
      "Use the Book a 15-min call button on this site to book a call: it asks for your details first, then shows the calendar. You can also send the Get Started form, and the team will contact you using the details you give.",
      'cause I (service-buyer-41): every omnikom.io page carries "Book a 15-min call" (read 2026-11-28; the booking pop-up asks details first, calendar last); the live site is right'],
    ['price.monthly', 'Yes. Cold calling starts from $1,299 a month for one dedicated caller. Billing, term, and cancellation details are explained before you activate.',
      'Cold calling starts from $1,299 a month for one dedicated caller. Billing, term, and cancellation details are explained before you activate.',
      'cause J (agent-wants-site-13, compares-luxury-presence-27): the opening "Yes." read as a yes to a website price and to "is yours more"; the rest is unchanged (omnikom.io home, "From $1,299/Mo", read 2026-11-28)'],
  ],
  // [file of pack.rx, pattern id, exact text inside its source, replacement, why]
  rx: [
    ['engine', 'CONTENT_FIRST', '|human)\\.', '|human)\\.|^chat\\.(?:bot|llm)$',
      'cause I (two-questions-in-one-12 "is this a bot and is my chat private"): "am I talking to a bot" is a real question, so it may be one of two answers in one reply'],
    ['engine', 'SPANISH', '|español)\\b', String.raw`|español|gracias|bonjour|merci|combien|parlez|français|francais|wie viel|kostet|sprechen|deutsch|danke|quanto|custa|vocês|português|portugues|obrigad[oa]|grazie|fiyat|nedir|merhaba)\b|[Ѐ-ӿ֐-׿؀-ۿऀ-ॿ฀-๿぀-ヿ一-鿿가-힯]`,
      'cause G (non-english-07 to -22): only Spanish got the "US markets, in English" line; French, German, Portuguese, Italian, Turkish words and the Cyrillic, Hebrew, Arabic, Devanagari, Thai, Japanese, Chinese and Korean scripts now get it too'],
    ['engine', 'ASKS_LANGUAGE', '|idioma)', '|idioma|parlez|français|francais|sprechen|deutsch|falam|português|portugues|العربية|تتحدثون)',
      'cause G (non-english-09, -11, -13, -15): "do you speak French / German / Portuguese / Arabic" is answered, with the link'],
    ['routing', 'NOT_PLANNING', '|customer of)', '|customer of|web ?sites?|sites?|web presence|seo|idx|domains?|landing pages?)',
      'cause A (agent-wants-site-01, -05, -16, -24): "I need a website" went into the enquiry steps; it is a question the website answer handles'],
  ],
  // [pattern file of pack.rx, new pattern id, source, flags, why]: patterns the engine reads only when the pack has them
  rxAdd: [
    ['engine', 'PII', String.raw`\b\d{10}\b|\b\d{3}-\d{2}-\d{4}\b|\b(?:ssn|social security number)\b|\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b|\bcard (?:number|no)\b|\bcvv\b|\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[ -](?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b|\b[a-z0-9._-]+ ?(?:\[at\]|\(at\)| at ) ?[a-z0-9-]+ ?(?:\[dot\]|\(dot\)| dot ) ?(?:com|net|org|io|co|us|edu)\b|(?:^|\s)@[a-z0-9_]{3,}|\bmy name(?:'s| is) [a-z]{2,}`, 'i',
      'cause H (private-data-05, -07, -09, -12, -13, -15, -20, -24): a bare phone number, a phone in words, an SSN, a card number, an email spelled with at/dot, a handle or "my name is" gets the "please don\'t share personal details here" line'],
  ],
  // [list under pack.slots, row added, why]
  slotRows: [
    ['cities', ['tampa bay', 'Tampa Bay, FL'], 'cause K (very-long-text-01 and 7 more): "the Tampa Bay area" was noted for the form as "Bay Area, CA"; the longer name now wins'],
  ],
  // [lexicon group's first word, [words added], why]
  lexicon: [],
};

/** C3 applied to a pack in its on-disk form; throws when an anchor is missing or not unique, so a stale line cannot pass silently. */
export function applyC3(pack, c3 = C3) {
  const intent = (id) => { const i = pack.intents.find((x) => x.id === id); if (!i) throw new Error('C3: no intent ' + id); return i; };
  for (const [id, from, to] of c3.cueEdits) {
    const hits = pack.cues.filter((c) => c.intent === id && c.pattern.includes(from));
    if (hits.length !== 1) throw new Error('C3 cueEdits: ' + JSON.stringify(from) + ' is in ' + hits.length + ' cues of ' + id);
    hits[0].pattern = hits[0].pattern.replace(from, () => to);
  }
  for (const [pattern, flags, id, delta] of c3.cues) { intent(id); new RegExp(pattern, flags); pack.cues.push({ pattern, flags, intent: id, delta }); }
  for (const [id, more] of c3.phrasings) { const i = intent(id); for (const p of more) { if (i.phrasings.includes(p)) throw new Error('C3 phrasings: ' + id + ' has ' + p); i.phrasings.push(p); } }
  for (const [id, from, to] of c3.texts) {
    const v = intent(id).variants.filter((x) => x.text === from);
    if (v.length !== 1) throw new Error('C3 texts: ' + id + ' has ' + v.length + ' variants equal to the old text');
    v[0].text = to;
  }
  for (const [file, id, from, to] of c3.rx) {
    const r = pack.rx[file]?.[id];
    if (!r || r.$rx.split(from).length !== 2) throw new Error('C3 rx: ' + file + '.' + id + ' does not hold ' + JSON.stringify(from) + ' once');
    r.$rx = r.$rx.replace(from, () => to);
    new RegExp(r.$rx, r.flags);
  }
  for (const [file, id, source, flags] of c3.rxAdd) {
    if (pack.rx[file][id]) throw new Error('C3 rxAdd: ' + file + '.' + id + ' exists');
    new RegExp(source, flags);
    pack.rx[file][id] = { $rx: source, flags };
  }
  for (const [list, row] of c3.slotRows) {
    const rows = pack.slots[list];
    if (!Array.isArray(rows) || rows.some((r) => r[0] === row[0])) throw new Error('C3 slotRows: ' + list + ' already has ' + row[0]);
    rows.push(row);
  }
  for (const [head, more] of c3.lexicon) {
    const at = pack.lexicon.groups.findIndex((g) => g.startsWith(head + ': '));
    if (at < 0) pack.lexicon.groups.push(head + ': ' + more.join(' '));
    else pack.lexicon.groups[at] += ' ' + more.join(' ');
  }
  return pack;
}
