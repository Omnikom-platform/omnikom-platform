// Lead wizards (owner 2026-10-28/29): one short question per step, built from the contract's forms (fields, options, required, CRM map).
// Answers are large cards (icon + label); inputs only for address, area, message, name, email, phone. A value typed on the page
// (address, area, topic) skips its step and shows as a chip with "Change". The markup works without JavaScript (every step shown,
// one Send); src/pages/wizard.js turns it into the stepped pop-up.
import { esc } from './render.mjs';
import { P } from './pack.mjs';

const OPT = {
  house: 'House', 'condo-townhome': 'Condo or townhome', 'multi-unit': 'Multi-unit', land: 'Land',
  'move-in-ready': 'Move-in ready', 'needs-some-work': 'Needs some work', 'needs-a-lot': 'Needs a lot of work',
  '0-3-months': 'In the next 3 months', '3-6-months': 'In 3 to 6 months', '6-12-months': 'In 6 to 12 months', 'just-curious': 'Just curious',
  'under-500k': 'Under $500k', '500k-750k': '$500k to $750k', '750k-1m': '$750k to $1M', 'over-1m': '$1M and up',
  now: 'Now', '3-months': 'In the next 3 months', '6-months-plus': 'In 6 months or more', 'just-looking': 'Just looking',
  yes: 'Yes', no: 'No', 'not-yet': 'Not yet',
  'moving-for-work': 'Moving for work', upsizing: 'Need more space', downsizing: 'Need less space', inherited: 'Inherited a home', money: 'Money reasons', other: 'Something else',
  buy: 'Buying a home', sell: 'Selling a home', 'home-value': 'A home value', financing: 'Financing', 'cash-offer': 'A cash offer',
};
// the icon on each answer card: by field, with per-value overrides (files in /assets/code/icon-*.svg)
const ICON = { propertyType: 'home', beds: 'bed', baths: 'bath', condition: 'key', sellTimeframe: 'calendar', timing: 'calendar', budget: 'cash', preApproved: 'shield', reason: 'sell', topic: 'chat' };
const ICON_BY_VALUE = { buy: 'home', sell: 'sell', 'home-value': 'value', financing: 'cash', 'cash-offer': 'cash', 'just-curious': 'search', 'just-looking': 'search', land: 'area', 'multi-unit': 'area', inherited: 'heart', 'moving-for-work': 'pin' };
const LABEL = { beds: 'Bedrooms', baths: 'Bathrooms', reason: 'Why are you selling?', sellTimeframe: 'When?' };
const icon = (n) => `<i class="i wz-ic" style="--i:url(/assets/code/icon-${n}.svg)" aria-hidden="true"></i>`;
export const WIZ = {
  'home-value': { title: 'Your home value', intent: 'home-value', leadType: 'seller', steps: [
    [['address'], 'What is the address of the home?', 'We use it to find recent sales nearby.'],
    [['propertyType'], 'What kind of home is it?', 'Pick the closest match.'],
    [['beds', 'baths'], 'How many bedrooms and bathrooms?', 'A best guess is fine.'],
    [['condition'], 'What condition is it in?', 'An honest answer makes the estimate closer.'],
    [['sellTimeframe'], 'When might you sell?', 'No commitment. It only sets the pace.']],
    done: 'A local agent prepares a value for {address} from recent sales nearby and emails it to you.' },
  'home-finder': { title: 'Homes sent to you', intent: 'buy', leadType: 'buyer', steps: [
    [['area'], 'Where do you want to live?', 'A city, a neighborhood or a ZIP code.'],
    [['budget'], 'What is your price range?', 'Your comfortable total price.'],
    [['beds'], 'How many bedrooms?', 'The fewest you would accept.'],
    [['timing'], 'When do you want to move?', 'We match the pace to you.'],
    [['preApproved', 'financingHelp'], 'Are you pre-approved for a loan?', 'Not yet is fine.']],
    done: 'A local agent sends you homes in {area} that match what you asked for.' },
  sell: { title: 'Selling your home', intent: 'sell', leadType: 'seller', hidden: { offerType: 'list' }, steps: [
    [['address'], 'What is the address of the home?', 'The home you want to sell.'],
    [['reason', 'sellTimeframe'], 'Why are you selling, and when?', 'This shapes the plan we bring you.']],
    done: 'A local agent calls you about {address} with a plan for your sale.' },
  contact: { title: 'Talk to a local agent', intent: 'contact', leadType: 'other', steps: [
    [['topic'], 'What can we help with?', 'Pick one to start.'],
    [['message'], 'Tell us a little more', 'Optional. A line or two is plenty.']],
    done: 'A local agent gets back to you.' },
};

function field(form, name, def, cities, id) {
  const req = def.required ? ' required' : '';
  if (def.type === 'enum') {
    const group = def.options.map((v) => `<label class="wz-card"><input type="radio" name="${name}" value="${esc(v)}"${req}>${icon(ICON_BY_VALUE[v] || ICON[name] || 'check')}<span class="wz-cl">${esc(OPT[v] || v)}</span><i class="i i-sm wz-tick" style="--i:url(/assets/code/icon-check.svg)" aria-hidden="true"></i></label>`).join('');
    return `${LABEL[name] ? `<p class="label wz-gl">${esc(LABEL[name])}</p>` : ''}<div class="wz-cards" role="radiogroup"${LABEL[name] ? ` aria-label="${esc(LABEL[name])}"` : ''}>${group}</div>`;
  }
  if (def.type === 'boolean') return `<label class="wz-fin"><input type="checkbox" name="${name}" value="yes"><span>${P.wizard.financingConsent}</span></label>`;
  if (name === 'message') return `<label class="vh" for="${id}">Message</label><textarea class="input wz-text" id="${id}" name="message" rows="4" maxlength="${def.max || 1000}"></textarea>`;
  const type = def.type === 'email' ? 'email' : def.type === 'phone' ? 'tel' : 'text';
  const ac = { address: 'street-address', name: 'name', email: 'email', phone: 'tel' }[name] || 'off';
  const list = name === 'area' ? ` list="wz-cities"` : '';
  const big = name === 'address' || name === 'area' ? ' wz-big' : '';
  return `<div class="wz-f"><label class="label" for="${id}">${esc({ address: 'Street address', area: 'City or area', name: 'Name', email: 'Email', phone: 'Phone (optional)' }[name] || name)}</label><input class="input${big}" id="${id}" name="${name}" type="${type}" autocomplete="${ac}"${list}${req}${def.max ? ` maxlength="${def.max}"` : ''}></div>`;
}

// all wizards for one page, in the sheet; consent = { contactText, marketingText }
export function wizardsHtml(contract, cities, consent) {
  const forms = Object.entries(WIZ).map(([id, w]) => {
    const f = contract.forms[id];
    if (!f) throw new Error(`no contract form "${id}"`);
    const step = (i, names, q, help, extra = '', attrs = '') => `<fieldset class="wz-step" data-step="${i}"${attrs} data-required="${names.filter((n) => (f.fields[n] || {}).required).concat(attrs ? ['consent_contact'] : []).join(',')}"><legend class="wz-q">${esc(q)}</legend><p class="wz-help">${esc(help)}</p>${names.map((n) => field(id, n, f.fields[n], cities, `wz-${id}-${n}`)).join('')}${extra}<p class="msg wz-err" role="alert" hidden></p></fieldset>`;
    const stepHtml = w.steps.map(([names, q, help], i) => step(i + 1, names, q, help));
    stepHtml.push(step(w.steps.length + 1, ['name', 'email', 'phone'], 'Where can we reach you?', 'A local agent reviews it. No spam.', `
      <span class="pg-consent wz-consent"><label><input type="checkbox" name="consent_contact" value="yes" required> <span>${esc(consent.contactText)}</span></label><label><input type="checkbox" name="consent_marketing" value="yes"> <span>${esc(consent.marketingText)}</span></label></span>
      <input type="hidden" name="consent_contact_text" value="${esc(consent.contactText)}"><input type="hidden" name="consent_marketing_text" value="${esc(consent.marketingText)}"><p class="wz-links"><a class="wz-priv" href="/privacy_policy">Privacy policy</a> <a class="wz-priv" href="/tos">Terms</a></p>`, ' data-last'));
    const hidden = { intent: w.intent, leadType: w.leadType, ...(w.hidden || {}) };
    return `<form class="wz" data-wz="${id}" data-title="${esc(w.title)}" data-done="${esc(w.done)}" data-crm="${esc(JSON.stringify(f.crm || {}))}" action="/connect" method="post" novalidate aria-labelledby="wz-${id}-t">
    <h2 class="vh" id="wz-${id}-t">${esc(w.title)}</h2><div class="wz-prog" aria-hidden="true"><span class="wz-bar"></span></div><p class="wz-count meta" aria-live="polite"></p>
    <p class="wz-chip" hidden>${icon('pin')}<span class="wz-chip-t"></span><button type="button" class="wz-change">Change</button></p>
    ${stepHtml.join('\n    ')}
    <div class="wz-hp" aria-hidden="true"><input type="text" name="hp" tabindex="-1" autocomplete="off"></div>
    ${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}
    <div class="wz-nav"><button type="button" class="wz-back" data-wz-back>Back</button><button type="button" class="btn btn-pri wz-next" data-wz-next>Next<i class="i i-sm" style="--i:url(/assets/code/icon-arrow.svg)" aria-hidden="true"></i></button><button type="submit" class="btn btn-pri wz-next" data-wz-send>Send<i class="i i-sm" style="--i:url(/assets/code/icon-arrow.svg)" aria-hidden="true"></i></button></div>
    <div class="sent wz-done" role="status" tabindex="-1" hidden><span class="wz-done-ic">${icon('check')}</span><p class="wz-q">Thank you.</p><p><span class="wz-done-t"></span></p><p class="wz-next-l">What happens next: a local agent reads it and replies, usually the same day. <b class="wz-note">Sending…</b></p></div>
  </form>`;
  });
  return `<div class="wz-sheet on-light" id="wz-sheet" role="dialog" aria-modal="true" aria-label="Request form"><div class="wz-panel"><div class="wz-top"><img class="wz-mark" src="/assets/brand/${P.slug}-mark.svg" width="40" height="40" alt="" loading="lazy" decoding="async"><span class="eyebrow wz-eb"></span><button type="button" class="wz-close" data-wz-close><span class="i i-sm ic-close" aria-hidden="true"></span><span>Close</span></button></div>
  <datalist id="wz-cities">${cities.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
  ${forms.join('\n  ')}</div></div>`;
}
