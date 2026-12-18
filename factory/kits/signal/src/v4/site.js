// V4 "Signal" section scripts, split from draft-site/design/variants/v4.html (approved 2026-10-28).
/* WG-1: the template's stylesheet is linked with media="print" (not render-blocking) and switched to "all" here once it has loaded.
   The CSP has no inline JS, so this lives in the external script. window.__PK_slug__CssReady resolves when every deferred sheet applies. */
(function () {
  var links = [].slice.call(document.querySelectorAll('link[data-defer]')), left = links.length, done;
  window.__PK_slug__CssReady = new Promise(function (r) { done = r; });
  function apply(l) { l.media = 'all'; if (--left <= 0) done(); }
  if (!left) done();
  links.forEach(function (l) {
    if (l.sheet) apply(l);
    else { l.addEventListener('load', function () { apply(l); }); l.addEventListener('error', function () { apply(l); }); }
  });
})();

/* WG-4: layout is never read before the first paint and never right after a style write. Focus moves come BEFORE the writes of the same
   handler (focus() needs layout); state that reads geometry runs after the load event and two frames; writes that follow a scroll or an
   observer callback go into the next animation frame. tools/writing-check.mjs traces Chromium for the reflows this avoids. */
window.__PK_slug__Later = function (fn) { var go = function () { requestAnimationFrame(function () { requestAnimationFrame(fn); }); }; if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); };

/* header (lab/sections/header/chrome.js) */
// @@name.short@@ header behaviour (spec 1). Shared by the header, hero and phone-actions labs. No network, no storage.
// - Areas panel: toggle, Escape closes and returns focus to the trigger, click outside closes.
// - Menu sheet: opens from the top (250 ms; reduced motion = instant), focus trapped, Escape / close button close it, body scroll locked.
// - Scroll: a header with data-scroll="page" turns solid as soon as the page scrolls (laptop/tablet); the phone inset bar stays and gains sh-1.
(function () {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

  document.querySelectorAll('.hd[data-live]').forEach((hd) => {
    // ---- areas panel
    const trig = hd.querySelector('[data-areas]');
    const panel = trig && document.getElementById(trig.getAttribute('aria-controls'));
    if (trig && panel) {
      const close = (refocus) => { if (refocus) trig.focus(); panel.hidden = true; trig.setAttribute('aria-expanded', 'false'); };
      trig.addEventListener('click', (e) => {
        if (matchMedia('(max-width: 1023px)').matches) return; // phone/tablet: the link goes to #areas
        e.preventDefault();
        const open = trig.getAttribute('aria-expanded') === 'true';
        if (open) close(false); else { panel.hidden = false; trig.setAttribute('aria-expanded', 'true'); }
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(true); });
      document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target) && !trig.contains(e.target)) close(false); });
    }

    // ---- menu sheet
    const menuBtn = hd.querySelector('[data-menu]');
    const sheet = menuBtn && document.getElementById(menuBtn.getAttribute('aria-controls'));
    if (menuBtn && sheet) {
      const closeBtn = sheet.querySelector('[data-close]');
      let last = null;
      const open = () => {
        last = document.activeElement; sheet.hidden = false; menuBtn.setAttribute('aria-expanded', 'true');
        document.documentElement.style.overflow = 'hidden';
        document.dispatchEvent(new CustomEvent('__PK_slug__:sheet', { detail: { open: true } }));
        // WG-4: the sheet has just been shown, so focus waits for the frame that lays it out (two frames), then the open class follows
        requestAnimationFrame(() => requestAnimationFrame(() => { (closeBtn || sheet.querySelector(FOCUSABLE)).focus({ preventScroll: true }); sheet.classList.add('is-open'); }));
      };
      const close = () => {
        sheet.classList.remove('is-open'); menuBtn.setAttribute('aria-expanded', 'false');
        document.documentElement.style.overflow = '';
        document.dispatchEvent(new CustomEvent('__PK_slug__:sheet', { detail: { open: false } }));
        const done = () => { (last || menuBtn).focus(); sheet.hidden = true; };
        if (reduce) done(); else setTimeout(done, 250);
      };
      menuBtn.addEventListener('click', open);
      closeBtn && closeBtn.addEventListener('click', close);
      sheet.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        if (e.key !== 'Tab') return;
        const f = [...sheet.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      });
      sheet.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', close));
    }

    // ---- scroll: transparent over the hero -> solid after 120 px
    if (hd.dataset.scroll === 'page') {
      const over = hd.classList.contains('is-over');
      // R2 (L5): solid as soon as the page moves (at 1-120 px the eyebrow slid under the transparent bar's logo block)
      // WG-4: geometry is read first (scrollY, innerHeight), classes are written in the next frame, and nothing is read before the first paint
      let queued = false;
      const apply = (y, far) => { queued = false; hd.classList.toggle('is-solid', y); if (over) hd.classList.toggle('is-over', !y); hd.classList.toggle('is-far', far); };
      const on = () => { if (queued) return; queued = true; const y = scrollY > 0, far = scrollY > 2 * innerHeight; requestAnimationFrame(() => apply(y, far)); };
      addEventListener('scroll', on, { passive: true }); window.__PK_slug__Later(on);
      // back to top (S6, M3): the up circle lives in the bar, so it only shows when the bar does and never covers a page target
      // R4 (M2): an in-page jump shows the header and keeps it (.is-pinned) until the next scroll gesture, so every jump lands its target
      // right under it (html scroll-padding-top = the header's height), up or down, with or without reduced motion
      document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href').length > 1 && !a.closest('.hd')) hd.classList.add('is-pinned'); });
      ['wheel', 'touchmove', 'keydown'].forEach((t) => addEventListener(t, () => hd.classList.remove('is-pinned'), { passive: true }));
      const up = hd.querySelector('.hd-up');
      if (up) up.addEventListener('click', (e) => { e.preventDefault(); scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); });
    }
  });
})();

/* hero (lab/sections/hero.html) */
if (document.getElementById("hero")) {
(function(){
  var TABS = [{"k":"buy","t":"Buy","i":"search","label":"City or ZIP","ph":"@@hero.cityExample@@","ac":"off","im":"text","btn":"Search homes","act":"@@homeSearchUrl@@","err":"Enter a city or ZIP"},{"k":"sell","t":"Sell","i":"sell","label":"Your address","ph":"Street address, city","ac":"street-address","im":"text","btn":"Get my selling plan","act":"/selling","err":"Enter your street address"},{"k":"value","t":"Home value","s":"Value","i":"value","label":"Your address","ph":"Street address, city","ac":"street-address","im":"text","btn":"Get my home value","act":"/home_value","err":"Enter your street address"},{"k":"cash","t":"Cash offer","s":"Cash","i":"cash","label":"Your address","ph":"Street address, city","ac":"street-address","im":"text","btn":"Get a cash offer","act":"/connect","err":"Enter your street address"}];
  document.querySelectorAll('.hro-form[data-live]').forEach(function(form){
    var panel = form.parentNode, list = panel.previousElementSibling, tabs = [].slice.call(list.querySelectorAll('[role=tab]'));
    var label = form.querySelector('.hro-label'), input = form.querySelector('.hro-input'), row = form.querySelector('.hro-row'), msg = form.querySelector('.hro-msg'),
        go = form.querySelector('.hro-go'), quick = form.querySelector('.hro-quick'), icon = form.querySelector('.hro-field > .i'), cur = TABS[0];
    function clearMsg(){ msg.hidden = true; msg.className = 'hro-msg'; msg.innerHTML = ''; row.classList.remove('is-invalid'); input.removeAttribute('aria-invalid'); }
    function select(t, focus){
      if (focus) t.focus();   // WG-4: before the writes below
      tabs.forEach(function(b){ var on = b === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
      cur = TABS.filter(function(x){ return x.k === t.dataset.tab; })[0];
      panel.setAttribute('aria-labelledby', t.id); form.action = cur.act;
      label.textContent = cur.label; input.placeholder = cur.ph; input.setAttribute('autocomplete', cur.ac); input.setAttribute('inputmode', cur.im);
      icon.className = 'i ic-' + (cur.k === 'buy' ? 'search' : 'pin');
      go.querySelectorAll('[data-for]').forEach(function(s){ s.classList.toggle('on', s.dataset.for === cur.k); });
      quick.dataset.mode = cur.k === 'buy' ? 'buy' : 'addr';
      clearMsg();
    }
    tabs.forEach(function(t, i){
      t.addEventListener('click', function(){ select(t, true); });
      t.addEventListener('keydown', function(e){
        var n = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = tabs[(i + 1) % tabs.length];
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = tabs[(i - 1 + tabs.length) % tabs.length];
        if (e.key === 'Home') n = tabs[0]; if (e.key === 'End') n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    input.addEventListener('input', function(){ if (input.getAttribute('aria-invalid')) clearMsg(); });
    form.addEventListener('submit', function(e){
      var v = input.value.trim();
      // Buy = a link out to the Brivity search (GET SEARCH_URL?q=<value>); only an empty field is stopped
      if (cur.k === 'buy' && v) { input.value = v; return; }
      e.preventDefault(); // Sell / Home value / Cash offer: draft, nothing is sent
      if (!v) { input.focus(); row.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true'); msg.hidden = false; msg.className = 'hro-msg';
        msg.innerHTML = '<span class="i i-sm ic-alert" aria-hidden="true"></span>' + cur.err; return; }
      clearMsg(); go.classList.add('is-loading'); go.setAttribute('aria-busy', 'true');
      setTimeout(function(){
        go.classList.remove('is-loading'); go.removeAttribute('aria-busy'); msg.hidden = false; msg.className = 'hro-msg ok';
        var dest = cur.act;
        msg.innerHTML = '<span class="i i-sm ic-check" aria-hidden="true"></span>Draft: nothing was sent. On the live site this opens ' + dest + '.';
      }, 900);
    });
  });
})();
}

/* three-ways (lab/sections/three-ways.html) */
if (document.getElementById("three-ways")) {
(function () {
  var root = document.getElementById('three-ways'), set = root.querySelector('.tw-cards');
  var cards = [].slice.call(root.querySelectorAll('.tw-card')), tgs = cards.map(function (c) { return c.querySelector('.tw-tg'); });
  // V4 r4 (L4): every width shows every card's labelled action (tablet too); the toggles only exist for the white-card highlight
  var phone = window.matchMedia('(min-width: 0px)'), current = set.getAttribute('data-open');
  function open(k) {
    current = k; set.setAttribute('data-open', k);
    cards.forEach(function (c, i) {
      var on = c.getAttribute('data-k') === k, shown = on || phone.matches;
      c.classList.toggle('is-open', on);
      tgs[i].setAttribute('aria-expanded', String(shown));
      tgs[i].tabIndex = phone.matches ? -1 : 0;             // on phone every card is open: the toggles leave the tab order
      c.querySelector('.tw-p').inert = !shown;
    });
  }
  tgs.forEach(function (t, i) {
    t.addEventListener('click', function () { if (!phone.matches) open(cards[i].getAttribute('data-k')); });
    t.addEventListener('keydown', function (e) {               // arrow keys move between the three toggles (Enter/Space open natively)
      var n = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], j;
      if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tgs.length - 1; else if (n) j = (i + n + tgs.length) % tgs.length; else return;
      e.preventDefault(); tgs[j].focus();
    });
  });
  (phone.addEventListener ? phone.addEventListener('change', function () { open(current); }) : phone.addListener(function () { open(current); }));
  // lab only: ?open=buy|sell|cash picks the open card, ?state=hover|focus draws that state on the first closed card / the open button
  var q = new URLSearchParams(location.search);
  open(/^(buy|sell|cash)$/.test(q.get('open') || '') ? q.get('open') : current);
  var closed = root.querySelector('.tw-card:not(.is-open)');
  if (q.get('state') === 'hover' && closed) closed.classList.add('is-hover');
  if (q.get('state') === 'focus' && closed) closed.querySelector('.tw-tg').classList.add('is-focus');
})();
}

/* home-value (lab/sections/home-value.html) */
if (document.getElementById("home-value")) {
(function () {
  // lab only: ?rise=1 shows the deep stub above and applies the opt-in .hv-rise (the assembler's switch)
  if (new URLSearchParams(location.search).get('rise') === '1') { document.querySelector('.hv-prev').hidden = false; document.getElementById('home-value').classList.add('hv-rise'); }
  // Draft form: validates, shows sending, then the "nothing was sent" panel. No network request is ever made.
  var f = document.getElementById('hv-form'), inp = document.getElementById('hv-addr'), fld = document.getElementById('hv-field'),
      err = document.getElementById('hv-err'), btn = document.getElementById('hv-btn'), sent = document.getElementById('hv-sent');
  var label = btn.innerHTML;
  function setErr(on) {
    err.hidden = !on; fld.classList.toggle('is-err', on);
    if (on) { inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', 'hv-err hv-hint'); }
    else { inp.removeAttribute('aria-invalid'); inp.setAttribute('aria-describedby', 'hv-hint'); }
  }
  inp.addEventListener('input', function () { if (!err.hidden && /\d/.test(inp.value) && /[a-z]{2,}/i.test(inp.value)) setErr(false); sent.hidden = true; });
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = inp.value.trim();
    if (!(/\d/.test(v) && /[a-z]{2,}/i.test(v))) { inp.focus(); setErr(true); sent.hidden = true; return; }
    setErr(false);
    btn.style.width = btn.getBoundingClientRect().width + 'px';
    btn.setAttribute('aria-disabled', 'true'); btn.disabled = true;
    btn.innerHTML = '<span class="spin" aria-hidden="true"></span>Sending';
    setTimeout(function () { btn.innerHTML = label; btn.disabled = false; btn.removeAttribute('aria-disabled'); btn.style.width = ''; sent.hidden = false; }, 900);
  });

  // Phone swipe row: counter + arrows follow the scroll position; arrows disable at the ends.
  var list = document.getElementById('hv-list'), items = list.children, count = document.getElementById('hv-count'),
      prev = document.getElementById('hv-prev'), next = document.getElementById('hv-next');
  function step() { return items.length > 1 ? items[1].offsetLeft - items[0].offsetLeft : list.clientWidth; }
  function idx() { var max = list.scrollWidth - list.clientWidth; if (max <= 2) return 0; if (list.scrollLeft >= max - 2) return items.length - 1; return Math.round(list.scrollLeft / step()); }
  var syncQueued = false;
  function sync() {
    var i = idx();   // WG-4: layout is read here, the three writes happen in the next frame
    if (syncQueued) return; syncQueued = true;
    requestAnimationFrame(function () {
      syncQueued = false; count.textContent = (i + 1) + ' of ' + items.length;
      prev.setAttribute('aria-disabled', i === 0 ? 'true' : 'false');
      next.setAttribute('aria-disabled', i === items.length - 1 ? 'true' : 'false');
    });
  }
  function go(d) { var i = Math.max(0, Math.min(items.length - 1, idx() + d)); list.scrollTo({ left: items[i].offsetLeft - items[0].offsetLeft, behavior: 'smooth' }); }
  prev.addEventListener('click', function () { if (prev.getAttribute('aria-disabled') !== 'true') go(-1); });
  next.addEventListener('click', function () { if (next.getAttribute('aria-disabled') !== 'true') go(1); });
  list.addEventListener('scroll', sync, { passive: true });
  list.addEventListener('scrollend', sync);
  window.addEventListener('resize', sync);
  window.__PK_slug__Later(sync);
})();
}

/* areas (lab/sections/areas.html) */
if (document.getElementById("areas")) {
(function () {
  var S = document.getElementById('areas'); if (!S) return;
  function chipOpen() { var b = S.querySelector('.ar-chip[aria-expanded="true"]'); return b ? b.getAttribute('data-city') : null; }
  function light(city) {
    S.querySelectorAll('.is-on, .is-hover').forEach(function (e) { e.classList.remove('is-on', 'is-hover'); });
    if (city) S.querySelectorAll('[data-city="' + city + '"]').forEach(function (e) { if (!e.classList.contains('ar-chip')) e.classList.add('is-on'); });
  }
  // pin <-> row: hover or focus either one lights both
  S.querySelectorAll('.pin, .ar-list li').forEach(function (el) {
    var c = el.getAttribute('data-city');
    el.addEventListener('pointerenter', function () { light(c); });
    el.addEventListener('pointerleave', function () { light(chipOpen()); });
    el.addEventListener('focusin', function () { light(c); });
    // V4 r3 (M1): a map pin focused by keyboard is brought clear of the sticky header (SVG links ignore scroll-padding)
    if (el.classList.contains('pin')) el.addEventListener('focus', function () { var r = el.getBoundingClientRect(); if (r.top < 112 || r.bottom > innerHeight - 16) el.scrollIntoView({ block: 'center' }); });
    el.addEventListener('focusout', function () { light(chipOpen()); });
  });
  // phone chips: one open at a time; the open city's dot stays lit
  S.querySelectorAll('.ar-chip').forEach(function (b) {
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      S.querySelectorAll('.ar-chip').forEach(function (o) { o.setAttribute('aria-expanded', 'false'); document.getElementById(o.getAttribute('aria-controls')).hidden = true; });
      b.setAttribute('aria-expanded', String(open)); document.getElementById(b.getAttribute('aria-controls')).hidden = !open;
      light(open ? b.getAttribute('data-city') : null);
    });
  });
})();
}

/* listings (lab/sections/listings.html) */
if (document.getElementById("listings")) {
(function () {
  // Draft home finder: validates, shows "Sending", then the "nothing was sent" line. No network request is ever made.
  var f = document.getElementById('home-finder'); if (!f) return;
  var send = document.getElementById('hf-send'), sent = document.getElementById('hf-sent'), label = send.innerHTML;
  var rules = {
    'hf-city': function (v) { return v !== ''; },
    'hf-name': function (v) { return v.trim().length >= 2; },
    'hf-tel': function (v) { return v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length === 10; },
    'hf-mail': function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); }
  };
  function check(id) {
    var el = document.getElementById(id), ok = rules[id](el.value);
    el.setAttribute('aria-invalid', String(!ok)); document.getElementById(id + '-e').hidden = ok;
    return ok;
  }
  Object.keys(rules).forEach(function (id) {
    var el = document.getElementById(id);
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { sent.hidden = true; if (el.getAttribute('aria-invalid') === 'true') check(id); });
  });
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var bad = Object.keys(rules).filter(function (id) { return !rules[id](document.getElementById(id).value); });   // WG-4: judge first, focus, then paint
    if (bad.length) { document.getElementById(bad[0]).focus(); Object.keys(rules).forEach(function (id) { check(id); }); sent.hidden = true; return; }
    send.style.width = send.getBoundingClientRect().width + 'px';
    send.setAttribute('aria-busy', 'true'); send.disabled = true; send.innerHTML = '<span class="spin" aria-hidden="true"></span>Sending';
    setTimeout(function () { send.innerHTML = label; send.disabled = false; send.removeAttribute('aria-busy'); send.style.width = ''; sent.hidden = false; }, 900);
  });
})();
}

/* closing-cta (lab/sections/closing-cta.html) */
if (document.getElementById("closing-cta")) {
(function () {
  var f = document.getElementById('cc-form'), send = document.getElementById('cc-send'), sent = document.getElementById('cc-sent');
  var rules = {
    'cc-name': function (v) { return v.trim().length >= 2; },
    'cc-tel': function (v) { return v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length === 10; },
    'cc-mail': function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); }
  };
  function check(id, show) {
    var el = document.getElementById(id), ok = rules[id](el.value);
    if (show) { el.setAttribute('aria-invalid', String(!ok)); document.getElementById(id + '-e').hidden = ok; }
    return ok;
  }
  Object.keys(rules).forEach(function (id) {
    var el = document.getElementById(id);
    el.addEventListener('blur', function () { if (el.value) check(id, true); });
    el.addEventListener('input', function () { if (el.getAttribute('aria-invalid') === 'true') check(id, true); else check(id, false); });
  });
  f.addEventListener('submit', function (e) {
    e.preventDefault();                                      // draft: no network, ever
    var bad = Object.keys(rules).filter(function (id) { return !rules[id](document.getElementById(id).value); });   // WG-4: judge first, focus, then paint
    if (bad.length) { document.getElementById(bad[0]).focus(); Object.keys(rules).forEach(function (id) { check(id, true); }); return; }
    sent.hidden = true; send.setAttribute('aria-busy', 'true'); send.disabled = true;
    send.innerHTML = '<span class="spin" aria-hidden="true"></span> Sending';
    setTimeout(function () {
      send.removeAttribute('aria-busy'); send.disabled = false; send.innerHTML = 'Send <span class="i arrow"></span>';
      sent.hidden = false;
    }, window.__ccHold ? 1e9 : 900);
  });
  // lab only: ?state=error|filled|sending|sent|focus draws that state for the shots
  var s = new URLSearchParams(location.search).get('state');
  function fill() { document.getElementById('cc-name').value = 'Jordan Lee'; document.getElementById('cc-tel').value = '@@demo.phone@@'; document.getElementById('cc-mail').value = 'jordan@example.com'; Object.keys(rules).forEach(function (id) { check(id, true); }); }
  if (s === 'error') { document.getElementById('cc-tel').value = '707 555'; f.requestSubmit(); }
  if (s === 'filled') fill();
  if (s === 'sending') { fill(); window.__ccHold = true; f.requestSubmit(); }
  if (s === 'sent') { fill(); sent.hidden = false; }
  if (s === 'focus') { document.getElementById('cc-name').classList.add('is-focus'); document.querySelector('.cc-opt').classList.add('is-hover'); }
})();
}

/* footer (lab/sections/footer.html) */
if (document.getElementById("footer")) {
(function(){
  function sync(){
    // WG-4: every width is read first, then the details are written; the first run waits for the first paint
    var fts = [].slice.call(document.querySelectorAll('.ft')), wides = fts.map(function(ft){ return ft.clientWidth >= 768; });
    fts.forEach(function(ft, n){
      var wide = wides[n];
      ft.querySelectorAll('details').forEach(function(d){
        var s = d.querySelector('summary');
        if (wide) { d.open = true; s.tabIndex = -1; }
        else { s.removeAttribute('tabindex'); if (!d.dataset.touched) d.open = d.hasAttribute('data-keep'); }
      });
    });
  }
  document.querySelectorAll('.ft summary').forEach(function(s){ s.addEventListener('click', function(){ s.parentNode.dataset.touched = '1'; }); });
  window.__PK_slug__Later(sync); addEventListener('resize', function(){ requestAnimationFrame(sync); });
})();
}

/* phone actions B (lab/sections/phone-actions.html), on the window instead of the lab's 390 frame:
   the phone header hides on a scroll down past 600 px and returns on any scroll up (200 ms; reduced motion: always shown);
   the bottom bar appears once the hero card leaves the screen, never while the menu sheet is open. Below 1024 px only. */
(function () {
  var hd = document.querySelector('#hero > .hd'), bar = document.querySelector('.pa-bar'), card = document.querySelector('#hero .hro-card');
  var small = matchMedia('(max-width: 1023px)'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, last = 0, sheetOpen = false, cardOut = false;
  var barQueued = false;
  function showBar() { if (!bar || barQueued) return; barQueued = true; requestAnimationFrame(function () { barQueued = false; bar.classList.toggle('is-shown', small.matches && cardOut && !sheetOpen); }); }   // WG-4: written in a frame, not in the observer callback
  addEventListener('scroll', function () {
    var y = scrollY, act = null;   // WG-4: read now, write in the next frame
    if (hd) { if (small.matches && !reduce && !sheetOpen) { if (y > 600 && y > last) act = 'add'; else if (y < last) act = 'remove'; } else act = 'remove'; }
    last = y;
    if (act) requestAnimationFrame(function () { hd.classList[act]('is-hidden'); });
  }, { passive: true });
  document.addEventListener('__PK_slug__:sheet', function (e) { sheetOpen = e.detail.open; showBar(); });
  if (bar) { document.body.classList.add('has-pa-bar'); if (card && 'IntersectionObserver' in window) new IntersectionObserver(function (es) { cardOut = !es[0].isIntersecting; showBar(); }).observe(card); }
  (small.addEventListener ? small.addEventListener('change', showBar) : small.addListener(showBar));
})();

