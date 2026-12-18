// Inner pages: mark the header link of the section the visitor is in (Buy, Sell, Team, Financing). No network, no storage.
(function () {
  var map = { '/buying': /^\/(buying|homes-for-sale-)/, '/selling': /^\/(selling|sell-my-house-fast-|home_value)/, '/team': /^\/(team|agent-profile\/)/, '/financing': /^\/financing/ };
  document.querySelectorAll('.hd-nav a[href]').forEach(function (a) {
    var re = map[a.getAttribute('href')];
    if (re && re.test(location.pathname)) a.setAttribute('aria-current', 'page');
  });
})();

// A11-002: V4's phone rule "hide the header on a scroll down past 600 px, show it on any scroll up" looked for "#hero > .hd";
// the header is a body child now, so the same rule runs here (below 1024 px, not with reduced motion, not while the menu is open)
(function () {
  var hd = document.querySelector('body > .hd'); if (!hd) return;
  var small = matchMedia('(max-width: 1023px)'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, last = 0, sheetOpen = false;
  document.addEventListener('__PK_slug__:sheet', function (e) { sheetOpen = e.detail.open; });
  addEventListener('scroll', function () {
    var y = scrollY, act = 'remove';   // WG-4: read now, write in the next frame
    if (small.matches && !reduce && !sheetOpen) { act = null; if (y > 600 && y > last) act = 'add'; else if (y < last) act = 'remove'; }
    last = y;
    if (act) requestAnimationFrame(function () { hd.classList[act]('is-hidden'); });
  }, { passive: true });
})();

// Header nav: disclosure pattern (button aria-expanded + aria-controls; links are real <a href> in the server HTML). Opens on click,
// keyboard and hover (laptop), Esc closes and returns focus to the toggle, one open at a time. On phone the same <nav> moves into the
// menu sheet and its items work as accordions.
(function () {
  var nav = document.querySelector('header .nv'); if (!nav) return;
  var items = [].slice.call(nav.querySelectorAll('[data-nv]')), wide = matchMedia('(min-width: 1024px)'), timer = null, hoverAt = 0;
  function set(li, open) { var t = li.querySelector('.nv-t'), p = document.getElementById(t.getAttribute('aria-controls')); t.setAttribute('aria-expanded', String(open)); p.hidden = !open; li.classList.toggle('is-open', open); }
  function closeAll(except) { items.forEach(function (li) { if (li !== except) set(li, false); }); }
  items.forEach(function (li) {
    var t = li.querySelector('.nv-t');
    t.addEventListener('click', function () { clearTimeout(timer); var open = t.getAttribute('aria-expanded') !== 'true' || Date.now() - hoverAt < 700; if (wide.matches) closeAll(li); set(li, open); hoverAt = 0; });
    li.addEventListener('mouseenter', function () { if (!wide.matches || !matchMedia('(hover: hover)').matches) return; clearTimeout(timer); var other = items.some(function (x) { return x !== li && x.classList.contains('is-open'); });
      timer = setTimeout(function () { closeAll(li); if (!li.classList.contains('is-open')) { set(li, true); hoverAt = Date.now(); } }, other ? 0 : 90); });
    li.addEventListener('mouseleave', function () { if (!wide.matches || !matchMedia('(hover: hover)').matches) return; clearTimeout(timer); timer = setTimeout(function () { set(li, false); }, 220); });
    li.addEventListener('keydown', function (e) { if (e.key === 'Escape' && t.getAttribute('aria-expanded') === 'true') { e.stopPropagation(); t.focus(); set(li, false); } });
  });
  document.addEventListener('click', function (e) { if (wide.matches && !nav.contains(e.target)) closeAll(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var o = items.filter(function (li) { return li.classList.contains('is-open'); })[0]; if (o) { o.querySelector('.nv-t').focus(); set(o, false); } } });
  // phone: the same nav element lives in the sheet while it is open
  var home = nav.parentNode, next = nav.nextSibling, slot = document.querySelector('[data-nav-slot]');
  document.addEventListener('__PK_slug__:sheet', function (e) { if (!slot) return; if (e.detail.open) { slot.appendChild(nav); } else { closeAll(); home.insertBefore(nav, next); } });
})();

// partner strip: with motion allowed, add one aria-hidden copy of the entries so the loop is seamless (screen readers read each once);
// with reduced motion the page keeps its still, centred row
(function () {
  var view = document.querySelector('.pt-view'); if (!view || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var track = view.querySelector('.pt-track');
  [].slice.call(track.children).forEach(function (li) { var c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); [].slice.call(c.querySelectorAll('img')).forEach(function (i) { i.alt = ''; }); track.appendChild(c); });
  view.classList.add('is-loop');
})();
