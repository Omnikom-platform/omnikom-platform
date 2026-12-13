// The booking chat (, 2026-11-24). Guided steps only: no AI, no free-text question, nothing invented, nothing Fair
// Housing forbids. What you want -> city -> timing -> name, phone, email (the site forms' rules) -> the consent tick with
// launch.json consentText -> POST /api/lead with flows the Function and the Apps Script already take (buyer and contact land
// in Contact, home-value in Home value) -> the thank-you, then her phone, or the booking step once she has a booking address
// (inside the chat only after "Accept all", otherwise a new tab). Loaded by app.js on the first open; the settings are the
// page's <script type="application/json" data-chat-cfg> (lib.mjs). A native modal <dialog>: focus stays inside, Esc closes,
// focus returns to the launcher; each new step is announced (aria-live) and its question takes the focus.
(() => {
  const $ = (s, c) => (c || document).querySelector(s);
  const cfg = JSON.parse($('[data-chat-cfg]').textContent);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const WANT = [['buy', 'Buy a home', 'buyer', 'Buying'], ['sell', 'Sell a home', 'contact', 'Selling'], ['worth', 'What is my home worth?', 'home-value', ''], ['talk', __TEXT__.chat.WANT.s01, 'contact', 'Other']];
  const WHEN = [['within-3-months', 'Within 3 months'], ['3-to-12-months', '3 to 12 months'], ['just-planning', 'Just planning']];
  const CITY_Q = { buy: 'Where are you looking?', sell: 'Where is your home?', worth: 'Where is your home?', talk: 'Which city is it about?' };
  const WHEN_Q = { buy: 'When do you plan to buy?', sell: 'When might you sell?', worth: 'When might you sell?', talk: 'When are you planning a move?' };
  const s = { step: 0, want: '', city: '', when: '', name: '', phone: '', email: '', hp: '', key: null };
  let dlg, body, opener;

  const head = (n, q) => `<p class="chat-n">Step ${n} of 5</p><h2 class="chat-q" tabindex="-1">${q}</h2>`;
  const opts = (field, list) => `<div class="chat-opts">${list.map(([v, l]) => `<button type="button" class="chat-o" data-field="${field}" data-v="${esc(v)}" aria-pressed="${s[field] === v}">${esc(l)}</button>`).join('')}</div>`;
  const back = '<button type="button" class="chat-back linkbtn" data-back>Back</button>';
  const status = '<p class="form-status" role="status" hidden></p>';
  const field = (n, label, type, ac) => `<div class="field"><label for="chat-${n}">${label}</label><input id="chat-${n}" name="${n}" type="${type}" autocomplete="${ac}" value="${esc(s[n])}"></div>`;
  const STEPS = [
    () => head(1, __TEXT__.chat.STEPS.s01) + opts('want', WANT.map((w) => [w[0], w[1]])),
    () => head(2, CITY_Q[s.want]) + opts('city', cfg.cities.concat([s.want === 'buy' || s.want === 'talk' ? 'Not sure yet' : 'Another city']).map((c) => [c, c])) + back,
    () => head(3, WHEN_Q[s.want]) + opts('when', WHEN) + back,
    () => `${head(4, __TEXT__.chat.STEPS.s02)}<p class="chat-p">Your name, and a phone number or an email.</p><form class="chat-f" data-form="reach" novalidate>${field('name', 'Name', 'text', 'name')}${field('phone', 'Phone', 'tel', 'tel')}${field('email', 'Email', 'email', 'email')}<div class="hp" aria-hidden="true"><label>Leave this field empty <input name="hp" tabindex="-1" autocomplete="off"></label></div>${status}<button type="submit" class="btn btn-ink btn-block">Next</button></form>${back}`,
    () => `${head(5, 'Your consent')}<form class="chat-f" data-form="send" novalidate><div class="consent-f"><label class="cbox"><input type="checkbox" name="consent" aria-describedby="chat-cw"><span>Consent</span></label><p class="consent" id="chat-cw"><span data-consent-text>${esc(cfg.consent)}</span> <a class="ul" href="${esc(cfg.privacy)}">Privacy notice</a></p></div>${status}<button type="submit" class="btn btn-ink btn-block" data-send>${__TEXT__.chat.STEPS.s03}</button></form>${back}`,
    () => {
      const call = `<a class="btn ${cfg.booking ? 'btn-line' : 'btn-ink'} btn-block" href="${esc(cfg.tel)}">Call ${esc(cfg.phone)}</a>`;
      let pick = '';
      if (cfg.booking) {
        const u = new URL(cfg.booking); u.searchParams.set('name', s.name); if (s.email) u.searchParams.set('email', s.email);
        pick = `<a class="btn btn-ink btn-block" href="${esc(u.href)}" target="_blank" rel="noopener" data-pick>${esc(cfg.pick.label)}</a>`;
      }
      return `<h2 class="chat-q" tabindex="-1">Message sent</h2><p class="chat-p" data-sent>Thank you, ${esc(s.name.split(' ')[0])}${__TEXT__.chat.u.s01}</p>${cfg.booking ? `<p class="chat-p">${esc(cfg.pick.intro)}</p>` : '<p class="chat-p">Prefer to talk now?</p>'}<div class="chat-acts">${pick}${call}</div>`;
    },
  ];
  const go = (n) => {
    s.step = n;
    body.innerHTML = `<div class="chat-step">${STEPS[n]()}</div>`;
    if (n === 4 && window.__$$pfxRobot) window.__$$pfxRobot($('form', body));   // the last step carries the robot check
    $('.chat-q', body).focus();
  };
  const say = (form, msg, kind) => { const o = $('.form-status', form); o.hidden = false; o.textContent = msg; o.className = 'form-status' + (kind ? ' is-' + kind : ''); };
  const val = (form, n) => String(form.elements[n].value || '').trim();

  function reach(form) {
    s.name = val(form, 'name'); s.phone = val(form, 'phone'); s.email = val(form, 'email'); s.hp = val(form, 'hp');
    const need = [], digits = s.phone.replace(/\D/g, '').length;
    if (!s.name) need.push(['name', 'your name']);
    if (!s.email && !s.phone) need.push(['phone', 'an email or a phone number']);
    else if (s.email && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(s.email)) need.push(['email', 'a valid email']);
    if (s.phone && (!/^[+()\-.\s\d]+$/.test(s.phone) || digits < 7 || digits > 15)) need.push(['phone', 'a valid phone number']);
    if (need.length) { say(form, 'Please add ' + need.map((x) => x[1]).join(' and ') + '.', 'err'); form.elements[need[0][0]].focus(); return; }
    go(4);
  }

  async function send(form, btn) {
    if (!form.elements.consent.checked) { say(form, 'Please add the consent tick.', 'err'); form.elements.consent.focus(); return; }
    const w = WANT.find((x) => x[0] === s.want);
    // the Contact tab (buyer and contact flows) has only `interest` and `message` columns: city and timing go in the message
    const answers = w[2] === 'home-value' ? { city: s.city, sellTimeframe: s.when } : { interest: w[3], message: `Area: ${s.city}. Timing: ${WHEN.find((x) => x[0] === s.when)[1]}.` };
    if (!s.key) s.key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
    const lead = { form: w[2], flow: w[2], page: location.pathname, cta: 'Booking chat', name: s.name, email: s.email, phone: s.phone, answers, consentText: $('[data-consent-text]', form).textContent.replace(/\s+/g, ' ').trim(), marketingConsent: { given: false, text: '' }, hp: s.hp, idempotencyKey: s.key };
    btn.disabled = true; say(form, 'Sending…', '');
    const tok = window.__$$pfxRobot ? await window.__$$pfxRobot(form)().catch(() => '') : '';   // 
    lead.turnstile = tok;
    if (!tok && window.__$$pfxRobot && window.__$$pfxRobot.on) lead.robotMissing = true;   // a lead is never lost; posted, flagged
    let res = null;
    try { const r = await fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead) }); res = await r.json().catch(() => null); } catch (e) { res = null; }
    btn.disabled = false;
    if (res && res.sent === true) { s.key = null; go(5); }
    else if (res && res.preview === true) say(form, 'Preview: nothing was sent.', '');
    else if (res && res.code === 'validation') say(form, 'Not sent. Please check your name, email and phone, then send again.', 'err');
    else if (res && res.code === 'sensitive') say(form, 'Not sent. Please remove card numbers, Social Security numbers or other sensitive details, then send again.', 'err');
    else if (res && (res.code === 'rate' || res.code === 'busy')) say(form, 'Not sent: many requests are arriving right now. Please try again in a moment.', 'err');
    else say(form, `Not sent. Please call ${cfg.phone} or try again.`, 'err');
  }

  // her booking calendar inside the chat posts the page a message when a visitor books a time (her
  // free plan has no webhooks); one more lead then, once per visit, interest "booked", with the chat lead's name, email and
  // phone. The service's name is read from cfg.booking, never written here: while calendlyUrl is empty no file names it.
  async function booked(e) {
    const u = new URL(cfg.booking), svc = u.hostname.split('.')[0];
    if (s.booked || e.origin !== u.origin || !e.data || e.data.event !== `${svc}.event_scheduled`) return;
    s.booked = true;
    const lead = { form: 'contact', flow: 'contact', page: location.pathname, cta: 'Booking chat', name: s.name, email: s.email, phone: s.phone, answers: { interest: 'booked', message: `Booked a call in ${svc[0].toUpperCase() + svc.slice(1)}.` }, consentText: cfg.consent.replace(/\s+/g, ' ').trim(), marketingConsent: { given: false, text: '' }, hp: s.hp, idempotencyKey: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2) };
    lead.turnstile = window.__$$pfxRobot ? await window.__$$pfxRobot($('.chat-step', body))().catch(() => '') : '';   // the thank-you step's own robot check
    if (!lead.turnstile && window.__$$pfxRobot && window.__$$pfxRobot.on) lead.robotMissing = true;   // posted, flagged
    fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead) }).catch(() => {});
  }

  function make() {
    dlg = document.createElement('dialog');
    dlg.className = 'chat'; dlg.setAttribute('aria-labelledby', 'chat-t'); dlg.setAttribute('data-lenis-prevent', '');   // the dialog scrolls inside itself: Lenis must leave the wheel to it
    dlg.innerHTML = ('<div class="chat-in"><div class="chat-hd"><p class="chat-t" id="chat-t">' + __TEXT__.chat.make.s01 + '</p><button type="button" class="chat-x" data-close aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="1.4"/></svg></button></div><div class="chat-b" aria-live="polite"></div></div>');
    document.body.appendChild(dlg);
    body = $('.chat-b', dlg);
    if (cfg.booking) window.addEventListener('message', booked);   // 
    dlg.addEventListener('close', () => { if (opener) opener.focus(); });
    dlg.addEventListener('click', (e) => {
      const t = e.target.closest('button, a');
      if (!t) return;
      if (t.hasAttribute('data-close')) dlg.close();
      else if (t.hasAttribute('data-back')) go(s.step - 1);
      else if (t.classList.contains('chat-o')) { s[t.getAttribute('data-field')] = t.getAttribute('data-v'); go(s.step + 1); }
      else if (t.hasAttribute('data-pick') && window.__$$pfxConsent && window.__$$pfxConsent() === 'all') {
        // her calendar inside the chat, only after "Accept all"; the address keeps her name and email filled in
        e.preventDefault();
        const u = new URL(t.href); u.searchParams.set('embed_domain', location.hostname); u.searchParams.set('embed_type', 'Inline');
        const f = document.createElement('iframe'); f.className = 'chat-cal'; f.title = cfg.pick.title; f.src = u.href;
        t.closest('.chat-acts').before(f); t.remove(); $('.chat-q', body).focus();   // the focus stays in the page, so Esc still closes
        if (window.__$$pfxRobot) window.__$$pfxRobot($('.chat-step', body));   // its robot check is ready when she books
      }
    });
    dlg.addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.target;
      if (form.getAttribute('data-form') === 'reach') reach(form); else send(form, $('[data-send]', form));
    });
  }

  window.__$$pfxChat = {
    open(from) {
      opener = from;
      if (!dlg) make();
      if (!dlg.open) { dlg.showModal(); go(s.step); }
    },
  };
})();
