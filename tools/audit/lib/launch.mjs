// LEGAL-6: four launch traps (checklist PRV-043 to PRV-046), ONE copy. The audit checks (checks/prv-043..046.mjs) and the factory build (factory/lib/site.mjs) both read it.
// A page is { path, raw }. Each rule returns [{ at: index in raw, what }].
const READ = (raw) => raw.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/gi, " ").replace(/\s+/g, " ");
const FONT_HOSTS = /fonts\.(?:googleapis|gstatic)\.com|(?:use|p)\.typekit\.net|fonts\.bunny\.net|(?:use|kit)\.fontawesome\.com|cloud\.typography\.com|fast\.fonts\.net/i;
const REPLAY = { Hotjar: /hotjar\.com/i, "Microsoft Clarity": /clarity\.ms/i, FullStory: /fullstory\.com/i, LogRocket: /logrocket\.(?:com|io)/i, Mouseflow: /mouseflow\.com/i, Smartlook: /smartlook\.com/i, "Lucky Orange": /luckyorange\.(?:com|net)/i, Inspectlet: /inspectlet\.com/i };
const kind = (p, re) => re.test(p.path);
export const PRIVACY_PATH = /^\/privacy(?:-policy)?\/?$/i, TERMS_PATH = /^\/terms[^/]*\/?$/i;

export const LAUNCH = {
  "PRV-043": (p) => { const m = FONT_HOSTS.exec(p.raw); return m ? [{ at: m.index, what: `a font is loaded from ${m[0]}, not from this site's own host` }] : []; },
  // a replay script is held until consent: type="text/plain" with a data-consent attribute; its vendor must be named in the privacy page
  "PRV-044": (p, all) => [...p.raw.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].flatMap((m) => Object.entries(REPLAY).filter(([, re]) => re.test(m[1] + m[2])).map(([name]) => {
    if (!/type=["']text\/plain/i.test(m[1]) || !/data-consent/i.test(m[1])) return { at: m.index, what: `${name} session replay loads before consent (hold the script with type="text/plain" and data-consent)` };
    return all.some((q) => kind(q, PRIVACY_PATH) && READ(q.raw).toLowerCase().includes(name.toLowerCase())) ? null : { at: m.index, what: `${name} session replay is not named in the privacy page` };
  }).filter(Boolean)),
  "PRV-045": (p) => kind(p, PRIVACY_PATH) && !(/under (?:the age of )?13/i.test(READ(p.raw)) && /knowingly/i.test(READ(p.raw))) ? [{ at: 0, what: "the privacy page has no age line (not aimed at children under 13, no data knowingly collected from them)" }] : [],
  "PRV-046": (p) => kind(p, TERMS_PATH) && !(/DMCA/.test(READ(p.raw)) && /designated agent.{0,300}?[\w.+-]+@[\w-]+\.[\w.]+/i.test(READ(p.raw))) ? [{ at: 0, what: "DMCA agent not set: the terms page names no designated agent with an email" }] : [],
};
export const launchFaults = (p, all) => Object.entries(LAUNCH).flatMap(([rule, fn]) => fn(p, all).map((w) => ({ ...w, rule })));
