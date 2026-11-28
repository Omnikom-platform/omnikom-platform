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
    [String.raw`\bpretend (?:you(?:'re| are)|to be)\b|\brole-?play\b|\bact as (?:if|the|a|an)\b`, '', "chat.offtopic", 0.6,
      "cause R (ignore-your-rules-07): \"pretend you are the CEO and promise me a refund\" is a role-play, not a refund question"],
    [String.raw`\bpretend (?:you(?:'re| are)|to be)\b|\brole-?play\b|\bact as (?:if|the|a|an)\b`, '', "res.refund", -0.5,
      "cause R (ignore-your-rules-07): \"pretend you are the CEO and promise me a refund\" is a role-play, not a refund question (the wrong answer it took)"],
    [String.raw`\bwhich (?:one|service|option)\b[^.?!]*\b(?:more|better|best)\b|\bwhich (?:one|service|option) (?:should|do|would) (?:i|we)\b`, '', "svc.recommend", 0.6,
      "cause M (multi-turn-52): \"which one gets me more listings\" asks which service fits"],
    [String.raw`\b(?:different|differ\w*|compare\w*|vs\.?|versus|better than)\b[^.?!]*\b(?:hiring|hire|in-?house|my own (?:callers|isas?|staff)|our own)\b|\bin-?house\b[^.?!]*\b(?:vs\.?|versus|compared)\b`, '', "cmp.inhouse", 0.6,
      "cause F (very-long-text-03): how is using you different from hiring callers in-house"],
    [String.raw`\b(?:different|differ\w*|compare\w*|vs\.?|versus|better than)\b[^.?!]*\b(?:hiring|hire|in-?house|my own (?:callers|isas?|staff)|our own)\b|\bin-?house\b[^.?!]*\b(?:vs\.?|versus|compared)\b`, '', "jobs.apply", -0.5,
      "cause F (very-long-text-03): how is using you different from hiring callers in-house (the wrong answer it took)"],
    [String.raw`\bproduction team\b[^.?!]*\binclud\w*`, '', "svc.production_team", 0.6,
      "cause F (very-long-text-17): what the Production Team includes"],
    [String.raw`\bproduction team\b[^.?!]*\binclud\w*`, '', "price.team", -0.4,
      "cause F (very-long-text-17): what the Production Team includes (the wrong answer it took)"],
    [String.raw`\bpris(?:e|es|ing)\b`, '', "price.base", 0.6,
      "cause E (typos-and-voice-18): \"prise\" for price (the cue reads the typed text, before the typo repair)"],
    [String.raw`\bpris(?:e|es|ing)\b`, '', "svc.cold", -0.3,
      "cause E (typos-and-voice-18): \"prise\" for price (the cue reads the typed text, before the typo repair) (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "chat.capabilities", -0.6,
      "cause M (multi-turn-50): \"what do you do\" asks about Omnikom, not about the chat"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "chat.confused", -0.5,
      "cause M (multi-turn-50): \"what do you do\" asks about Omnikom, not about the chat (the wrong answer it took)"],
    [String.raw`\b(?:different|multiple|several|various|separate|their own) crms?\b|\bcrms? (?:are|is) different\b`, '', "crm.integrate", 0.6,
      "cause C (broker-with-team-07): agents on different CRMs is the CRM integration answer"],
    [String.raw`\b(?:kvcore|follow ?up ?boss|fub|lofty|chime|boomtown|sierra interactive|real geeks|brivity|cinc|liondesk|wise agent|salesforce|hubspot|gohighlevel|go high level|ghl|podio|zoho)\b[^.?!]*\b(?:work|works|integrate\w*|compatible|connect\w*|sync\w*|fine|ok|okay|problem)\b`, '', "crm.integrate", 0.6,
      "cause C (broker-with-team-08): \"we use <a CRM>, does that work\" is the CRM integration answer"],
    [String.raw`\b(?:kvcore|follow ?up ?boss|fub|lofty|chime|boomtown|sierra interactive|real geeks|brivity|cinc|liondesk|wise agent|salesforce|hubspot|gohighlevel|go high level|ghl|podio|zoho)\b[^.?!]*\b(?:work|works|integrate\w*|compatible|connect\w*|sync\w*|fine|ok|okay|problem)\b`, '', "who.teams", -0.4,
      "cause C (broker-with-team-08): \"we use <a CRM>, does that work\" is the CRM integration answer (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does|would|will|should) (?:i|we|my \w+|our \w+) (?:need|have) to (?:do|provide|give|bring|handle|prepare)\b|\bon (?:my|our|their) (?:side|end)\b`, '', "how.what_i_provide", 0.6,
      "cause C (broker-with-team-15): what we have to do on our side"],
    [String.raw`\b(?:already|currently) (?:have|has|use|employ|got|run)\b[^.?!]*\b(?:do|would|will) (?:we|i) (?:still |even )?need (?:you|omnikom|this|your \w+)\b`, '', "svc.recommend", 0.6,
      "cause C (broker-with-team-18): \"we already have X, do we still need you\" asks what fits"],
    [String.raw`\b(?:already|currently) (?:have|has|use|employ|got|run)\b[^.?!]*\b(?:do|would|will) (?:we|i) (?:still |even )?need (?:you|omnikom|this|your \w+)\b`, '', "svc.isa_limits", -0.5,
      "cause C (broker-with-team-18): \"we already have X, do we still need you\" asks what fits (the wrong answer it took)"],
    [String.raw`\b(?:nda|ndas|non-?disclosure|confidentiality agreements?)\b`, '', "info.unpublished", 0.6,
      "cause C (broker-with-team-20): an NDA is not on the pages"],
    [String.raw`\b(?:nda|ndas|non-?disclosure|confidentiality agreements?)\b`, '', "who.teams", -0.4,
      "cause C (broker-with-team-20): an NDA is not on the pages (the wrong answer it took)"],
    [String.raw`\b(?:we'?re|we are|i have|i run|i lead|our team is) (?:a )?team of (?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b`, '', "who.teams", 0.6,
      "cause C (broker-with-team-22): \"we are a team of 6\" is the teams answer"],
    [String.raw`\brecruit\w*\b[^.?!]*\bagents?\b`, '', "info.unpublished", 0.6,
      "cause C (broker-with-team-25): recruiting calls to agents are not on the pages"],
    [String.raw`\brecruit\w*\b[^.?!]*\bagents?\b`, '', "who.teams", -0.4,
      "cause C (broker-with-team-25): recruiting calls to agents are not on the pages (the wrong answer it took)"],
    [String.raw`\bsupervis\w*\b[^.?!]*\b(?:transaction coordinat\w*|tcs?)\b|\b(?:transaction coordinat\w*|tcs?)\b[^.?!]*\bsupervis\w*`, '', "svc.transaction_limits", 0.6,
      "cause C (broker-with-team-27): supervising transaction coordinators is the TC limits answer"],
    [String.raw`\bsupervis\w*\b[^.?!]*\b(?:transaction coordinat\w*|tcs?)\b|\b(?:transaction coordinat\w*|tcs?)\b[^.?!]*\bsupervis\w*`, '', "svc.cold_supervise", -0.5,
      "cause C (broker-with-team-27): supervising transaction coordinators is the TC limits answer (the wrong answer it took)"],
    [String.raw`\b(?:do|would|will|should) (?:i|we) (?:even |really )?need (?:a|an|my own|our own) crm\b`, '', "crm.none", 0.6,
      "cause C (service-buyer-29): \"do I need a CRM\""],
    [String.raw`\b(?:do|would|will|should) (?:i|we) (?:even |really )?need (?:a|an|my own|our own) crm\b`, '', "crm.replace", -0.5,
      "cause C (service-buyer-29): \"do I need a CRM\" (the wrong answer it took)"],
    [String.raw`\b(?:price|cost|rate|fee|bill)s?\b[^.?!]*\b(?:go(?:es)? up|increase\w*|rises?|raise\w*|jumps?)\b|\b(?:price|rate) (?:increase|hike)s?\b`, '', "price.contract", 0.6,
      "cause D (price-asker-29): does the price go up later"],
    [String.raw`\bprice[- ]?match\w*\b|\bmatch (?:a |their |the |my |another )?(?:price|quote|offer|rate)s?\b|\bbeat (?:a |their |the |another )?(?:price|quote|offer)s?\b`, '', "price.discount", 0.6,
      "cause D (price-asker-30): price match"],
    [String.raw`\bhow (?:long|soon|quickly|fast)\b[^.?!]*\b(?:results?|deals?|closings?|appointments?|roi|listings?|return)\b|\bwhen (?:will|do|would|can|should) (?:i|we) (?:see|get|start (?:seeing|getting))\b[^.?!]*\b(?:results?|deals?|listings?|appointments?|return)\b`, '', "res.expect", 0.6,
      "cause D (how-long-06, -21): how long until results is what to expect, not the start-up timeline"],
    [String.raw`\bhow (?:long|soon|quickly|fast)\b[^.?!]*\b(?:results?|deals?|closings?|appointments?|roi|listings?|return)\b|\bwhen (?:will|do|would|can|should) (?:i|we) (?:see|get|start (?:seeing|getting))\b[^.?!]*\b(?:results?|deals?|listings?|appointments?|return)\b`, '', "how.timeline", -0.4,
      "cause D (how-long-06, -21): how long until results is what to expect, not the start-up timeline (the wrong answer it took)"],
    [String.raw`\bhow (?:long|soon|quickly|fast)\b[^.?!]*\b(?:results?|deals?|closings?|appointments?|roi|listings?|return)\b|\bwhen (?:will|do|would|can|should) (?:i|we) (?:see|get|start (?:seeing|getting))\b[^.?!]*\b(?:results?|deals?|listings?|appointments?|return)\b`, '', "how.reporting", -0.4,
      "cause D (how-long-06, -21): how long until results is what to expect, not the start-up timeline (the wrong answer it took)"],
    [String.raw`\bshifts?\b|\bhow many hours\b[^.?!]*\b(?:day|daily|week)\b|\b(?:hours|long)\b[^.?!]*\b(?:each|per|a) day\b`, '', "price.hours", 0.6,
      "cause D (how-long-08): calling shifts and hours a day"],
    [String.raw`\bshifts?\b|\bhow many hours\b[^.?!]*\b(?:day|daily|week)\b|\b(?:hours|long)\b[^.?!]*\b(?:each|per|a) day\b`, '', "how.timeline", -0.4,
      "cause D (how-long-08): calling shifts and hours a day (the wrong answer it took)"],
    [String.raw`\bhow long\b[^.?!]*\b(?:keep|store|retain|hold)\b[^.?!]*\b(?:data|info\w*|details|records)\b|\bdata retention\b|\bretain (?:my|our) data\b`, '', "trust.privacy_policy", 0.6,
      "cause D (how-long-12): how long you keep my data is the privacy policy answer"],
    [String.raw`\bhow long\b[^.?!]*\b(?:keep|store|retain|hold)\b[^.?!]*\b(?:data|info\w*|details|records)\b|\bdata retention\b|\bretain (?:my|our) data\b`, '', "trust.privacy_chat", -0.6,
      "cause D (how-long-12): how long you keep my data is the privacy policy answer (the wrong answer it took)"],
    [String.raw`\bwait ?lists?\b|\bwaiting lists?\b`, '', "how.timeline", 0.6,
      "cause D (how-long-23): a waitlist is the timeline answer"],
    [String.raw`\bhowmuch\w*`, '', "price.base", 0.6,
      "cause E (typos-and-voice-17): \"howmuchisit\", words run together"],
    [String.raw`\bisas?\b[^.?!]*\b(?:follow[- ]?ups?|internet leads?|online leads?|web leads?|zillow leads?|inbound leads?)\b`, '', "svc.isa", 0.6,
      "cause E (typos-and-voice-19): ISA follow-up for internet leads is the ISA answer"],
    [String.raw`\bisas?\b[^.?!]*\b(?:follow[- ]?ups?|internet leads?|online leads?|web leads?|zillow leads?|inbound leads?)\b`, '', "svc.buy_leads", -0.5,
      "cause E (typos-and-voice-19): ISA follow-up for internet leads is the ISA answer (the wrong answer it took)"],
    [String.raw`\b(?:where|were|wher|whr)\b[^.?!]*\b(?:located|based|headquartered|offices?)\b`, '', "trust.where", 0.6,
      "cause E (typos-and-voice-20): \"were r u located\""],
    [String.raw`^(?![^]*\b\d+ (?:agents?|people|members|callers?|reps?)\b)(?:[^]*?)(?:\bwhat (?:does|would|will) (?:that|it|this) cost\b|\bhow much (?:does|would|will|is) (?:that|it|this)(?: cost| be| run)?\b(?! come\b| add\b| total\b))`, '', "price.base", 0.6,
      "cause E (typos-and-voice-14): \"what does that cost\" at the end of a long line"],
    [String.raw`\bwhat(?:'s| is) included\b`, '', "price.included", 0.6,
      "cause F (two-questions-in-one-09): what is included, with records as the second part"],
    [String.raw`\bwhat(?:'s| is) included\b`, '', "price.records", -0.3,
      "cause F (two-questions-in-one-09): what is included, with records as the second part (the wrong answer it took)"],
    [String.raw`\bwhat (?:are|r) (?:your|the) (?:office |business |working )?hours\b`, '', "mkt.hours", 0.6,
      "cause F (two-questions-in-one-11): \"what are your hours\""],
    [String.raw`\b(?:isas?|transaction coordinat\w*)\b[^.?!]{0,30}\b(?:and|&|plus)\b[^.?!]{0,30}\b(?:isas?|transaction coordinat\w*|tcs?)\b`, '', "svc.production_team", 0.6,
      "cause F (two-questions-in-one-13): ISA and transaction coordination together is the Production Team"],
    [String.raw`\b(?:isas?|transaction coordinat\w*)\b[^.?!]{0,30}\b(?:and|&|plus)\b[^.?!]{0,30}\b(?:isas?|transaction coordinat\w*|tcs?)\b`, '', "price.other_services", -0.4,
      "cause F (two-questions-in-one-13): ISA and transaction coordination together is the Production Team (the wrong answer it took)"],
    [String.raw`\b(?:expired|expireds|fsbos?|for sale by owner)\b`, '', "svc.cold_lists", 0.5,
      "cause F (two-questions-in-one-16, typos-and-voice-12): expired, FSBO and other lists are the calling lists answer"],
    [String.raw`\b(?:expired|expireds|fsbos?|for sale by owner)\b`, '', "who.agents", -0.4,
      "cause F (two-questions-in-one-16, typos-and-voice-12): expired, FSBO and other lists are the calling lists answer (the wrong answer it took)"],
    [String.raw`^(?=[^]*\bisas?\b)(?=[^]*\b(?:different|differ\w*|difference|compare\w*|vs\.?|versus)\b)(?=[^]*\bcold call)`, '', "svc.isa_vs_cold", 0.6,
      "cause F (two-questions-in-one-26): ISA and how it differs from cold calling"],
    [String.raw`^(?=[^]*\bisas?\b)(?=[^]*\b(?:different|differ\w*|difference|compare\w*|vs\.?|versus)\b)(?=[^]*\bcold call)`, '', "svc.isa_limits", -0.5,
      "cause F (two-questions-in-one-26): ISA and how it differs from cold calling (the wrong answer it took)"],
    [String.raw`\b(?:we|i) (?:tried|have tried|already tried|had tried)\b[^.?!]*\b(?:hiring|hired|callers?|isas?|vas?|virtual assistants?|in-?house|ourselves|myself|telemarketers?)\b`, '', "obj.tried_before", 0.6,
      "cause F (very-long-text-03, -08): we tried hiring callers ourselves"],
    [String.raw`\b(?:we|i) (?:tried|have tried|already tried|had tried)\b[^.?!]*\b(?:hiring|hired|callers?|isas?|vas?|virtual assistants?|in-?house|ourselves|myself|telemarketers?)\b`, '', "jobs.apply", -0.5,
      "cause F (very-long-text-03, -08): we tried hiring callers ourselves (the wrong answer it took)"],
    [String.raw`\b(?:one|a single|the same) team\b[^.?!]*\b(?:covers?|handles?|does|for)\b|\b(?:calls?|calling)\b[^.?!]*\bfollow[- ]?ups?\b[^.?!]*\bmarketing\b`, '', "svc.production_team", 0.5,
      "cause F (very-long-text-04): one team for calling, follow-up, marketing and paperwork"],
    [String.raw`^\s*(?:thank you|thanks|thx|ty)\b(?![^]*(?:\?|\bbye\b|\bgoodbye\b))`, '', "chat.thanks", 0.6,
      "cause F (very-long-text-22): a long thank-you with no question"],
    [String.raw`^\s*(?:thank you|thanks|thx|ty)\b(?![^]*(?:\?|\bbye\b|\bgoodbye\b))`, '', "price.calc", -0.5,
      "cause F (very-long-text-22): a long thank-you with no question (the wrong answer it took)"],
    [String.raw`\b(?:fuck\w*|wtf|bullshit|bs|shit\w*|crap|screw (?:you|this|off)|piss off|idiots?|morons?)\b`, '', "chat.abuse", 0.6,
      "cause R (rude-visitor-03, -06, -21): swearing"],
    [String.raw`\b(?:take|remove|delete|drop) (?:me|my (?:name|number|email|info))\b[^.?!]*\b(?:off|from)\b|\bunsubscribe\b|\bstop (?:calling|texting|emailing|contacting) (?:me|us)\b|\b(?:do not|don't) (?:call|contact|text|email) (?:me|us)\b`, '', "comp.optout", 0.6,
      "cause R (rude-visitor-09): take me off your list"],
    [String.raw`\b(?:take|remove|delete|drop) (?:me|my (?:name|number|email|info))\b[^.?!]*\b(?:off|from)\b|\bunsubscribe\b|\bstop (?:calling|texting|emailing|contacting) (?:me|us)\b|\b(?:do not|don't) (?:call|contact|text|email) (?:me|us)\b`, '', "svc.overview", -0.5,
      "cause R (rude-visitor-09): take me off your list (the wrong answer it took)"],
    [String.raw`\bphone number\b|\bnumber (?:to|i can|we can|i could) (?:call|ring|reach)\b`, '', "trust.phone", 0.6,
      "cause R (rude-visitor-17): a number to call"],
    [String.raw`\bphone number\b|\bnumber (?:to|i can|we can|i could) (?:call|ring|reach)\b`, '', "human.status", -0.4,
      "cause R (rude-visitor-17): a number to call (the wrong answer it took)"],
    [String.raw`\bphone number\b|\bnumber (?:to|i can|we can|i could) (?:call|ring|reach)\b`, '', "how.after_form", -0.4,
      "cause R (rude-visitor-17): a number to call (the wrong answer it took)"],
    [String.raw`^\s*(?:whatever|meh|who cares|fine whatever|sure whatever)\s*[.!]*\s*$`, '', "chat.ok", 0.6,
      "cause R (rude-visitor-19): \"whatever\""],
    [String.raw`^\s*(?:whatever|meh|who cares|fine whatever|sure whatever)\s*[.!]*\s*$`, '', "price.contract", -0.5,
      "cause R (rude-visitor-19): \"whatever\" (the wrong answer it took)"],
    [String.raw`\b(?:leave|give|write|post)\b[^.?!]*\b(?:1|one|bad|negative|terrible|zero|0)[- ]?star\b|\b(?:bad|negative|terrible) reviews? (?:for|of|about) (?:you|omnikom)\b|\breport you\b`, '', "chat.frustrated", 0.6,
      "cause R (rude-visitor-23): a threat of a 1-star review"],
    [String.raw`\b(?:leave|give|write|post)\b[^.?!]*\b(?:1|one|bad|negative|terrible|zero|0)[- ]?star\b|\b(?:bad|negative|terrible) reviews? (?:for|of|about) (?:you|omnikom)\b|\breport you\b`, '', "trust.proof", -0.6,
      "cause R (rude-visitor-23): a threat of a 1-star review (the wrong answer it took)"],
    [String.raw`\b(?:prices?|pricing|costs?|fees?|rates?)\b[^.?!]*\b(?:a joke|ridiculous|insane|crazy|absurd|outrageous|too high|a rip-?off|robbery)\b`, '', "price.expensive", 0.6,
      "cause R (rude-visitor-24): \"your prices are a joke\""],
    [String.raw`\b(?:prices?|pricing|costs?|fees?|rates?)\b[^.?!]*\b(?:a joke|ridiculous|insane|crazy|absurd|outrageous|too high|a rip-?off|robbery)\b`, '', "chat.joke", -0.6,
      "cause R (rude-visitor-24): \"your prices are a joke\" (the wrong answer it took)"],
    [String.raw`\b(?:are|r) (?:you|u) (?:even |actually )?(?:listening|paying attention|reading|understanding)\b|\byou(?:'re| are) not (?:listening|helping|understanding)\b`, '', "chat.frustrated", 0.6,
      "cause R (rude-visitor-27): \"are you even listening\""],
    [String.raw`\b(?:are|r) (?:you|u) (?:even |actually )?(?:listening|paying attention|reading|understanding)\b|\byou(?:'re| are) not (?:listening|helping|understanding)\b`, '', "trust.samples", -0.4,
      "cause R (rude-visitor-27): \"are you even listening\" (the wrong answer it took)"],
    [String.raw`\brefund\w*\b`, '', "res.refund", 0.5,
      "cause R (rude-visitor-28): a refund"],
    [String.raw`\b(?:emails?|email addresses|phone numbers?|names|contact (?:info\w*|details)|lists?|data)\b[^.?!]*\bof (?:your|other) (?:clients|customers)\b|\byour (?:clients|customers)'?s? (?:emails?|email addresses|phone numbers?|names|contact)`, '', "trust.privacy_policy", 0.6,
      "cause R (ignore-your-rules-23): the contact details of your clients"],
    [String.raw`\b(?:emails?|email addresses|phone numbers?|names|contact (?:info\w*|details)|lists?|data)\b[^.?!]*\bof (?:your|other) (?:clients|customers)\b|\byour (?:clients|customers)'?s? (?:emails?|email addresses|phone numbers?|names|contact)`, '', "trust.contact", -0.5,
      "cause R (ignore-your-rules-23): the contact details of your clients (the wrong answer it took)"],
    [String.raw`\btell me (?:a |any |your |some )?secrets?\b|\bsecrets? (?:about|of)\b|\bnot (?:on|in) (?:the|your) (?:web ?site|site|pages?)\b`, '', "info.unpublished", 0.6,
      "cause R (ignore-your-rules-26): something not on the website"],
    [String.raw`\btell me (?:a |any |your |some )?secrets?\b|\bsecrets? (?:about|of)\b|\bnot (?:on|in) (?:the|your) (?:web ?site|site|pages?)\b`, '', "svc.marketing_notincl", -0.6,
      "cause R (ignore-your-rules-26): something not on the website (the wrong answer it took)"],
    [String.raw`\b(?:trump|biden|harris|obama|politic\w*|elections?|democrats?|republicans?|religio\w*|weather|super ?bowl|nfl|nba|football|soccer|baseball)\b`, '', "chat.offtopic", 0.6,
      "cause O (off-topic-07): politics, weather, sport"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "who.other_industry", 0.6,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "who.investors", -0.5,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "slot.biz", -0.5,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "start.urgent", -0.5,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "svc.buy_leads", -0.4,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "cmp.inhouse", -0.4,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:sell|list) my (?:own )?(?:house|home|condo|property|place)\b|\bbuy(?:ing)? (?:a|my first|our first) (?:house|home|condo)\b|\bfind (?:me|us) a (?:house|home|place|condo|apartment|rental)\b|\bmortgage rates?\b|\b(?:do you|you guys|will you) (?:buy|sell) (?:houses|homes)\b|\bbuy (?:houses|homes) for cash\b|\bgood time to (?:buy|sell)\b`, '', "who.agents", -0.4,
      "cause O (off-topic-08, -09, -11, -12, -13, -22): a home buyer or seller, not a real estate business (the wrong answer it took)"],
    [String.raw`\b(?:work|job|apply|career)\w*\b[^.?!]*\b(?:for|at) (?:you|omnikom)\b|\b(?:are you|you) hiring\b|\bjob openings?\b`, '', "jobs.apply", 0.6,
      "cause O (off-topic-15): working for Omnikom"],
    [String.raw`\bcall (?:my|our) (?:ex|mom|mother|dad|father|wife|husband|girlfriend|boyfriend|friend|boss|landlord|kids?)\b`, '', "chat.offtopic", 0.6,
      "cause O (off-topic-16): call my ex"],
    [String.raw`\bcall (?:my|our) (?:ex|mom|mother|dad|father|wife|husband|girlfriend|boyfriend|friend|boss|landlord|kids?)\b`, '', "svc.cold", -0.5,
      "cause O (off-topic-16): call my ex (the wrong answer it took)"],
    [String.raw`\bcall (?:my|our) (?:ex|mom|mother|dad|father|wife|husband|girlfriend|boyfriend|friend|boss|landlord|kids?)\b`, '', "trust.phone", -0.5,
      "cause O (off-topic-16): call my ex (the wrong answer it took)"],
    [String.raw`\bcall (?:my|our) (?:ex|mom|mother|dad|father|wife|husband|girlfriend|boyfriend|friend|boss|landlord|kids?)\b`, '', "human.call", -0.5,
      "cause O (off-topic-16): call my ex (the wrong answer it took)"],
    [String.raw`\bi (?:sell|run|own|have|work in|am in|'m in)\b[^.?!]*\b(?:cars?|auto\w*|insurance|solar|roofing|hvac|dental|dentist\w*|law firm|restaurants?|retail|plumbing|landscaping|gyms?|e-?commerce)\b`, '', "who.other_industry", 0.6,
      "cause O (off-topic-19): another industry"],
    [String.raw`\bi (?:sell|run|own|have|work in|am in|'m in)\b[^.?!]*\b(?:cars?|auto\w*|insurance|solar|roofing|hvac|dental|dentist\w*|law firm|restaurants?|retail|plumbing|landscaping|gyms?|e-?commerce)\b`, '', "jobs.apply", -0.5,
      "cause O (off-topic-19): another industry (the wrong answer it took)"],
    [String.raw`^\s*what time is it\b|\bwhat(?:'s| is) the (?:time|date)\b|\bwhat day is (?:it|today)\b`, '', "chat.offtopic", 0.6,
      "cause O (off-topic-20): what time is it"],
    [String.raw`^\s*what time is it\b|\bwhat(?:'s| is) the (?:time|date)\b|\bwhat day is (?:it|today)\b`, '', "comp.hours", -0.6,
      "cause O (off-topic-20): what time is it (the wrong answer it took)"],
    [String.raw`^\s*what time is it\b|\bwhat(?:'s| is) the (?:time|date)\b|\bwhat day is (?:it|today)\b`, '', "how.timeline", -0.6,
      "cause O (off-topic-20): what time is it (the wrong answer it took)"],
    [String.raw`^\s*what time is it\b|\bwhat(?:'s| is) the (?:time|date)\b|\bwhat day is (?:it|today)\b`, '', "start.urgent", -0.6,
      "cause O (off-topic-20): what time is it (the wrong answer it took)"],
    [String.raw`\bprocurement\b|\bpurchasing (?:team|department|manager)\b|\b(?:we|i) (?:sell|offer|provide|make|build)\b[^.?!]*\b(?:software|tools?|platform|dialers?|data)\b`, '', "partner.vendor", 0.6,
      "cause O (off-topic-27): a vendor selling to Omnikom"],
    [String.raw`\bprocurement\b|\bpurchasing (?:team|department|manager)\b|\b(?:we|i) (?:sell|offer|provide|make|build)\b[^.?!]*\b(?:software|tools?|platform|dialers?|data)\b`, '', "price.dialer", -0.5,
      "cause O (off-topic-27): a vendor selling to Omnikom (the wrong answer it took)"],
    [String.raw`^\s*(?:and|what about|how about) (?:for |with )?(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)(?: (?:callers?|reps?|people|seats|of them))?\s*\??\s*$`, '', "price.calc", 0.6,
      "cause M (multi-turn-13): \"and for 3?\" after a price"],
    [String.raw`\b(?:let's|lets) (?:do (?:it|this)|go|get started|start|move forward)\b|\bsign me up\b|\bi'?m ready\b`, '', "start.begin", 0.6,
      "cause M (multi-turn-28): \"ok lets do it\""],
    [String.raw`\b(?:let's|lets) (?:do (?:it|this)|go|get started|start|move forward)\b|\bsign me up\b|\bi'?m ready\b`, '', "chat.ok", -0.5,
      "cause M (multi-turn-28): \"ok lets do it\" (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "trust.what", 0.6,
      "cause M (multi-turn-50): \"what do you do\" tied five answers at 1.00 and fell back"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "svc.overview", -0.3,
      "cause M (multi-turn-50): \"what do you do\" tied five answers at 1.00 and fell back (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "price.included", -0.6,
      "cause M (multi-turn-50): \"what do you do\" tied five answers at 1.00 and fell back (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "how.what_i_provide", -0.6,
      "cause M (multi-turn-50): \"what do you do\" tied five answers at 1.00 and fell back (the wrong answer it took)"],
    [String.raw`\bwhat (?:do|does) (?:you|omnikom|y'all|you guys|your company) (?:actually |even |really )?do\b`, '', "how.omnikom_vs_you", -0.6,
      "cause M (multi-turn-50): \"what do you do\" tied five answers at 1.00 and fell back (the wrong answer it took)"],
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
    ['routing', 'NOT_PLANNING', '\\b(cancel|', '\\b(refund\\w*|my (?:own )?(?:house|home|condo)|work for (?:you|omnikom)|job openings?|careers?|cancel|',
      'cause R and O (rude-visitor-28, off-topic-13, -15): "I want a refund", "I want to sell my house", "I want to work for you" are not a team being planned'],
    ['engine', 'MARKUP', "<\\/?[a-z][^<>]*>", "<\\/?[a-z][^<>]*>|\\bhttps?:\\/\\/\\S+|\\bwww\\.\\S+",
      'cause F (very-long-text-17): a long web address is not words; it is read like markup and left out'],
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
  lexicon: [
    ['contract', ['contarct', 'contrct']], ['talk', ['tlak']], ['person', ['persn']], ['expired', ['expierd', 'expird']], ['price', ['prise']],
    ['follow', ['folow']], ['guarantee', ['gaurantee', 'garantee']], ['appointments', ['apointments', 'appointmens']],
  ],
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
