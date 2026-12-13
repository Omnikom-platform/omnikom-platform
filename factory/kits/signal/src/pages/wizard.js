// Lead wizards: one question per step, progress, Back keeps answers, each step checked before Next, opened in place from the page's
// own forms (hero tabs, home value, home finder, contact). Draft: nothing is sent; the lead is kept in window.____PK_slug__Leads.
// Without this script every step shows at the end of the page with one Send button.
(function () {
  // set up after the page has loaded, so the first render (the hero, the LCP) is not held up; CTAs stay plain links until then
  function init() {
  // the markup ships inert in a <template> (not page text); stamp it before anything looks for it
  var tpl = document.getElementById('wz-tpl'); if (tpl) tpl.parentNode.replaceChild(tpl.content.cloneNode(true), tpl);
  var sheet = document.getElementById('wz-sheet'); if (!sheet) return;
  document.documentElement.classList.add('wz-js');
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, opener = null;
  var FOCUSABLE = 'a[href], button:not([disabled]):not([hidden]), input:not([type=hidden]), select, textarea';
  var forms = [].slice.call(sheet.querySelectorAll('form.wz'));
  window.____PK_slug__Leads = window.____PK_slug__Leads || [];

  function stepsOf(f) { return [].slice.call(f.querySelectorAll('.wz-step')); }
  function els(s, n) { return [].slice.call(s.querySelectorAll('[name="' + n + '"]')); }
  function filled(s, n) {
    var e = els(s, n); if (!e.length) return true;
    if (e[0].type === 'radio' || e[0].type === 'checkbox') return e.some(function (x) { return x.checked; });
    return e[0].value.trim() !== '';
  }
  function problem(s) {
    var req = (s.getAttribute('data-required') || '').split(',').filter(Boolean);
    for (var i = 0; i < req.length; i++) if (!filled(s, req[i])) return req[i] === 'consent_contact' ? 'Tick the box so we can contact you.' : 'Please answer this to go on.';
    var mail = s.querySelector('input[type=email]'); if (mail && mail.value && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.value.trim())) return 'Enter an email like name@example.com';
    var tel = s.querySelector('input[type=tel]'); if (tel && tel.value && tel.value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) return 'Enter a 10-digit phone, or leave it empty.';
    return '';
  }
  function finHelp(f) {
    var fin = f.querySelector('.wz-fin'); if (!fin) return;
    var pick = f.querySelector('input[name=preApproved]:checked'); fin.hidden = !pick || pick.value === 'yes';
  }
  function show(f, i, focus) {
    var s = stepsOf(f);
    s.forEach(function (x, j) { x.classList.toggle('is-current', j === i); x.hidden = j !== i; });
    f.setAttribute('data-i', i);
    f.querySelector('.wz-bar').style.width = Math.round((i + 1) / s.length * 100) + '%';
    f.querySelector('.wz-count').textContent = 'Step ' + (i + 1) + ' of ' + s.length;
    f.querySelector('[data-wz-back]').hidden = i === 0;
    f.querySelector('[data-wz-next]').hidden = i === s.length - 1;
    f.querySelector('[data-wz-send]').hidden = i !== s.length - 1;
    finHelp(f);
    var chip = f.querySelector('.wz-chip'), c = f._carry;
    chip.hidden = !(c && i > c.step);
    if (!chip.hidden) chip.querySelector('.wz-chip-t').textContent = c.names.map(function (n) { var e = f.querySelector('[name="' + n + '"]:checked') || f.querySelector('[name="' + n + '"]'); if (!e) return ''; if (e.type === 'radio') { var l = e.closest('label'); return l ? l.textContent.trim() : e.value; } return e.value.trim(); }).filter(Boolean).join(' · ');
    // WG-4: the step has just been shown; focus waits for the frame that lays it out
    if (focus !== false) { var first = s[i].querySelector('input:not([type=hidden]):not([hidden]), textarea'); if (first) requestAnimationFrame(function () { requestAnimationFrame(function () { first.focus(); }); }); }
  }
  function check(s) {
    var p = problem(s), err = s.querySelector('.wz-err');
    if (p) { var bad = s.querySelector('input:not([type=hidden]), textarea'); if (bad) bad.focus(); }   // WG-4: focus before the writes
    err.textContent = p; err.hidden = !p;
    return !p;
  }
  function set(f, k, v) {
    if (v == null || v === '') return;
    var e = [].slice.call(f.querySelectorAll('[name="' + k + '"]')); if (!e.length) return;
    if (e[0].type === 'radio') e.forEach(function (x) { x.checked = x.value === String(v); });
    else if (e[0].type === 'checkbox') e[0].checked = !!v;
    else e[0].value = v;
  }
  var cta = '', flow = '', assignee = '';
  var behind = function () { return [].slice.call(document.querySelectorAll('body > header, body > main, body > footer, body > .pa-bar, body > .hd-sheet')); };
  function open(id, pre, from, label, flowName, who, soft) {
    var f = null; cta = label || ''; flow = flowName || id; assignee = who || '';
    forms.forEach(function (x) { var on = x.getAttribute('data-wz') === id; x.hidden = !on; if (on) f = x; });
    if (!f) return;
    opener = from || document.activeElement;
    Object.keys(pre || {}).forEach(function (k) { if (soft && filled(f, k) && f.querySelector('[name="' + k + '"]').type !== 'hidden') return; set(f, k, pre[k]); });
    f.querySelector('.wz-done').hidden = true; f.querySelector('.wz-nav').hidden = false;
    if (!sheet.classList.contains('is-open')) { try { history.pushState({ wz: 1 }, ''); pushed = true; } catch (e) { pushed = false; } }
    sheet.classList.add('is-open'); document.body.classList.add('wz-lock');
    behind().forEach(function (x) { x.inert = true; });
    f.setAttribute('data-key', (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    sheet.querySelector('.wz-eb').textContent = f.getAttribute('data-title') || '';
    // skip only steps answered already (a typed address, a picked card); an optional step left empty, or a message, is still shown
    var answered = function (st) { return !problem(st) && [].slice.call(st.querySelectorAll('input:not([type=hidden]):not([type=checkbox])')).some(function (x) { return x.type === 'radio' ? x.checked : x.value.trim() !== ''; }); };
    var s = stepsOf(f), i = 0; while (i < s.length - 1 && answered(s[i])) i++;
    // answers typed on the page skip their step; the chip shows them with "Change" (nothing is asked twice)
    var carried = Object.keys(pre || {}).filter(function (k) { var e = f.querySelector('[name="' + k + '"]'); return pre[k] && e && e.type !== 'hidden' && e.tagName !== 'TEXTAREA'; });
    var cs = carried.length ? s.findIndex(function (x) { return carried.some(function (k) { return x.querySelector('[name="' + k + '"]'); }); }) : -1;
    f._carry = cs > -1 && cs < i ? { step: cs, names: carried } : null;
    show(f, i);
  }
  var pushed = false;
  function close(fromHistory) {
    if (!sheet.classList.contains('is-open')) return;
    if (pushed && fromHistory !== true) { pushed = false; history.back(); }
    pushed = false;
    sheet.classList.remove('is-open'); document.body.classList.remove('wz-lock');
    behind().forEach(function (x) { x.inert = false; });
    // WG-4: taking the page out of inert changes the style of all of it; focus() right after would force that layout, so the focus goes back
    // in the frame after the next one (the page behind was locked, so the opener has not moved)
    var back = opener; if (back && back.focus) requestAnimationFrame(function () { requestAnimationFrame(function () { back.focus({ preventScroll: true }); }); });
  }
  forms.forEach(function (f) {
    f.hidden = true;
    f.querySelector('[data-wz-next]').addEventListener('click', function () {
      var i = +f.getAttribute('data-i'), s = stepsOf(f);
      if (check(s[i])) show(f, Math.min(i + 1, s.length - 1));
    });
    f.querySelector('[data-wz-back]').addEventListener('click', function () { show(f, Math.max(+f.getAttribute('data-i') - 1, 0)); });
    f.querySelector('.wz-change').addEventListener('click', function () { var c = f._carry; f._carry = null; show(f, c ? c.step : 0); });
    f.addEventListener('change', function (e) {
      // picking a card moves on by itself once every card group of the step is answered and nothing else is left to fill
      // (WG-4: the layout reads come before the finHelp writes)
      var st = e.target.closest('.wz-step'), groups, extra, go = false;
      if (st && e.target.type === 'radio' && !st.hasAttribute('data-last')) {
        groups = [].slice.call(st.querySelectorAll('.wz-cards')); extra = [].slice.call(st.querySelectorAll('input[type=text], input[type=checkbox], textarea')).filter(function (x) { return x.offsetParent !== null; });
        go = !extra.length && groups.every(function (g) { return g.querySelector('input:checked'); });
      }
      finHelp(f);
      if (!go) return;
      setTimeout(function () { if (st.classList.contains('is-current') && !problem(st)) f.querySelector('[data-wz-next]').click(); }, reduce ? 0 : 220);
    });
    f.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); var n = f.querySelector('[data-wz-next]'); (n.hidden ? f.querySelector('[data-wz-send]') : n).click(); }
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var s = stepsOf(f), i = +f.getAttribute('data-i');
      for (var j = 0; j < s.length; j++) if (problem(s[j])) { show(f, j); check(s[j]); return; }
      var answers = {};
      [].slice.call(f.elements).forEach(function (x) {
        if (!x.name || /^consent_/.test(x.name) || x.type === 'submit' || x.type === 'button') return;
        if ((x.type === 'radio' || x.type === 'checkbox') && !x.checked) return;
        if (x.value !== '') answers[x.name] = x.type === 'checkbox' ? true : x.value.trim();
      });
      if (f.getAttribute('data-wz') === 'contact') answers.leadType = flow === 'listing-question' ? 'listing-question' : { buy: 'buyer', sell: 'seller', 'home-value': 'seller', 'cash-offer': 'seller' }[answers.topic] || 'other';
      var hp = answers.hp || ''; delete answers.hp;
      // LeadRequest (platform captureLead) + flow, cta, assignee, marketingConsent, idempotencyKey; answers use the contract's field names
      var lead = { form: f.getAttribute('data-wz'), flow: answers.offerType === 'cash-offer' ? 'cash-offer' : flow, page: location.pathname, cta: cta, assignee: assignee || undefined,
        name: answers.name, email: answers.email, phone: answers.phone, answers: answers,
        consentText: f.querySelector('[name=consent_contact_text]').value,
        marketingConsent: { given: f.querySelector('[name=consent_marketing]').checked, text: f.querySelector('[name=consent_marketing_text]').value },
        hp: hp, idempotencyKey: f.getAttribute('data-key') };
      window.____PK_slug__Leads.push(lead);
      var note = function (t) { var d = f.querySelector('.wz-done'); d.querySelector('.wz-note').textContent = t; };
      fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead) })
        .then(function (r) { return r.json(); })
        .then(function (j) { note(j && j.preview ? 'Preview: nothing was sent.' : j && j.sent ? 'Sent.' : 'Not sent: please call @@phone.display@@.'); })
        .catch(function () { note('Not sent: please call @@phone.display@@.'); });
      s.forEach(function (x) { x.hidden = true; x.classList.remove('is-current'); });
      f.querySelector('.wz-nav').hidden = true; f.querySelector('.wz-count').textContent = 'Done'; f.querySelector('.wz-chip').hidden = true;
      var d = f.querySelector('.wz-done');
      d.querySelector('.wz-done-t').textContent = f.getAttribute('data-done').replace('{address}', answers.address || 'your home').replace('{area}', answers.area || 'your area');
      d.hidden = false; requestAnimationFrame(function () { requestAnimationFrame(function () { d.focus(); }); }); void i;
    });
  });
  sheet.querySelector('[data-wz-close]').addEventListener('click', function () { close(); });
  sheet.addEventListener('click', function (e) { if (e.target === sheet) close(); });            // the dark backdrop
  addEventListener('popstate', function () { if (sheet.classList.contains('is-open')) close(true); });   // phone Back button
  sheet.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }   // answers stay in the form for the next open
    if (e.key !== 'Tab') return;
    var f = [].slice.call(sheet.querySelectorAll(FOCUSABLE)).filter(function (x) { return x.offsetParent !== null; });
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  if (reduce) sheet.classList.add('wz-still');

  // entry points: the page's own forms open the matching wizard with what was typed (capture phase: before the V4 draft handlers)
  var val = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; };
  var radio = function (form, n) { var e = form.querySelector('input[name="' + n + '"]:checked'); return e ? e.value : ''; };
  document.addEventListener('submit', function (e) {
    var t = e.target, go = null;
    if (t.matches('.hro-form')) {
      var q = (t.querySelector('.hro-input') || {}).value; q = q ? q.trim() : '';   // empty: the wizard opens at step 1
      var tab = (document.querySelector('.hro-tabs [aria-selected="true"]') || {}).getAttribute ? document.querySelector('.hro-tabs [aria-selected="true"]').getAttribute('data-tab') : 'buy';
      go = tab === 'value' ? ['home-value', { address: q }] : tab === 'sell' ? ['sell', { address: q, offerType: 'list', intent: 'sell' }] : tab === 'cash' ? ['sell', { address: q, offerType: 'cash-offer', intent: 'cash-offer' }] : ['home-finder', { area: q }];
    } else if (t.id === 'hv-form') {
      go = ['home-value', { address: val('hv-addr') }];
    } else if (t.id === 'find') {
      var fc = document.getElementById('find-city'); go = ['home-finder', { area: fc && fc.value ? fc.value : '' }];
    } else if (t.id === 'home-finder') {
      var city = document.getElementById('hf-city');
      go = ['home-finder', { area: city && city.value ? city.options[city.selectedIndex].text : '', budget: val('hf-budget'), beds: radio(t, 'beds'), timing: val('hf-when'), name: val('hf-name'), email: val('hf-mail'), phone: val('hf-tel') }];
    } else if (t.id === 'cc-form') {
      go = ['contact', { topic: radio(t, 'topic'), name: val('cc-name'), email: val('cc-mail'), phone: val('cc-tel') }];
    }
    if (!go) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var by = e.submitter || t.querySelector('[type=submit]');
    open(go[0], go[1], by, (t.id || 'hero') + ': ' + (by ? by.textContent.replace(/\s+/g, ' ').trim() : 'submit'), go[1].intent === 'cash-offer' ? 'cash-offer' : go[0] === 'sell' ? 'sell' : go[0]);
  }, true);

  // every call to action opens its flow in the pop-up; the link stays a link without JS (owner 2026-10-28)
  var CTA = { 'get my home value': ['home-value'], 'talk to a local agent': ['contact'], 'talk to an agent': ['contact'], 'send us a message': ['contact'],
    'use the home finder': ['home-finder'], 'ask about this home': ['contact', 'listing'], 'see the selling plan': ['sell'] };
  [].slice.call(document.querySelectorAll('a, button')).forEach(function (el) {
    if (sheet.contains(el)) return;
    if (el.type === 'submit' && el.form && el.form.matches('.hro-form, #hv-form, #find, #home-finder, #cc-form')) return;
    var t = el.textContent.replace(/\s+/g, ' ').trim(), k = t.toLowerCase(), hit = CTA[k], agent = /^send (.+) a message$/i.exec(t);
    var fl = el.getAttribute('data-wz-flow'); if (fl) { hit = [fl === 'cash-offer' ? 'sell' : fl, fl === 'cash-offer' ? 'cash' : '']; agent = null; }
    if (!hit && !agent) return;
    el.setAttribute('data-wz-open', hit ? hit[0] : 'contact');
    el.addEventListener('click', function (e) {
      e.preventDefault();
      var pre = {}, who = '';
      if (hit && hit[1] === 'listing') { var h1 = document.querySelector('h1'); pre.message = 'About this home: ' + (h1 ? h1.textContent.trim() : location.pathname); }
      if (agent) { who = (location.pathname.match(/agent-profile\/([^/]+)/) || [])[1] || ''; pre.message = 'For ' + agent[1] + ': '; }
      if (hit && hit[1] === 'cash') { pre.offerType = 'cash-offer'; pre.intent = 'cash-offer'; }
      open(hit ? hit[0] : 'contact', pre, el, t, hit && hit[1] === 'cash' ? 'cash-offer' : hit && hit[1] === 'listing' ? 'listing-question' : hit ? hit[0] : 'contact', who, true);
    });
  });
  }
  // WG-1: the wizard markup and its html.wz-js class wait until the deferred stylesheet applies (else the form would flash unstyled)
  function ready() { (window.__PK_slug__CssReady || Promise.resolve()).then(init); }
  if (document.readyState === 'complete') ready(); else addEventListener('load', ready, { once: true });
})();
