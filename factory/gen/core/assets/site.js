/* site.js: the page script of the core. No dependency; deferred. It does two jobs and nothing else:
   it sends a lead form by fetch (the form also works as a plain POST without script) and it runs the mortgage calculator. */
(function () {
  'use strict';

  var DRAFT_TEXT = 'This draft does not send. Your message was not passed on to anyone.';
  var OK_TEXT = 'Thank you. We have your message and will answer soon.';
  var ERR_TEXT = 'Something went wrong and your message was not sent. Please call or email us instead.';

  /* ---- the lead form ---- */
  function setStatus(form, text, kind) {
    var el = form.querySelector('.form-status');
    if (!el) return;
    el.textContent = text;
    el.className = 'form-status' + (kind ? ' is-' + kind : '');
  }

  function readJson(res) {
    return res.json().then(
      function (data) { return { status: res.status, data: data || {} }; },
      function () { return { status: res.status, data: {} }; }
    );
  }

  /* the lead function takes JSON: the envelope fields (form, page, channel, name, email, phone, honeypot) at the top and every
     other field the visitor filled under "answers"; it forwards nothing else */
  var ENVELOPE = ['form', 'page', 'channel', 'name', 'email', 'phone', 'consentText', 'idempotencyKey', 'company_site', 'hp'];
  function bodyOf(form) {
    var o = {}, answers = {}, any = false;
    new FormData(form).forEach(function (v, k) {
      var s = typeof v === 'string' ? v : '';
      if (ENVELOPE.indexOf(k) >= 0) { o[k] = s; } else { answers[k] = s; any = true; }
    });
    if (any) o.answers = answers;
    return JSON.stringify(o);
  }

  function onSubmit(ev) {
    var form = ev.currentTarget;
    if (!window.fetch || !window.FormData || !window.JSON) return; /* the plain POST goes ahead */
    ev.preventDefault();
    if (form.checkValidity && !form.checkValidity()) {
      if (form.reportValidity) form.reportValidity();
      return;
    }
    var button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    setStatus(form, 'Sending\u2026', '');
    fetch(form.getAttribute('action'), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: bodyOf(form)
    })
      .then(readJson)
      .then(function (r) {
        /* 200 {draft:true} and 200 {sent:true} are the only good answers; 400 {error} shows its text; anything else is "not sent" */
        if (r.status === 200 && r.data.draft === true) { setStatus(form, DRAFT_TEXT, 'ok'); return; }
        if (r.status === 200 && r.data.sent === true) { form.reset(); setStatus(form, OK_TEXT, 'ok'); return; }
        if (r.status === 400 && r.data.error) { setStatus(form, String(r.data.error), 'error'); return; }
        setStatus(form, ERR_TEXT, 'error');
      })
      .catch(function () { setStatus(form, ERR_TEXT, 'error'); })
      .then(function () { if (button) button.disabled = false; });
  }

  /* ---- the mortgage calculator: principal and interest only ---- */
  function monthly(price, downPct, ratePct, years) {
    var loan = Number(price) * (1 - Number(downPct) / 100);
    var months = Number(years) * 12;
    var r = Number(ratePct) / 1200;
    if (!(loan > 0) || !(months > 0)) return 0;
    if (!isFinite(loan) || !isFinite(r) || r < 0) return NaN;
    if (r === 0) return loan / months;
    return (loan * r) / (1 - Math.pow(1 + r, -months));
  }

  function initCalc(box) {
    var out = box.querySelector('[data-out]');
    var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    function value(key) {
      var el = box.querySelector('[data-k="' + key + '"]');
      return el ? el.value : '';
    }
    function update() {
      var m = monthly(value('price'), value('down'), value('rate'), value('years'));
      if (out) out.textContent = isFinite(m) && m > 0 ? money.format(m) + ' a month' : '\u2014';
    }
    box.addEventListener('input', update);
    update();
  }

  window.siteCalc = { monthly: monthly };
  Array.prototype.forEach.call(document.querySelectorAll('form.lead-form'), function (form) {
    form.addEventListener('submit', onSubmit);
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-calc="mortgage"]'), initCalc);
})();
