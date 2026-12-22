// a city v4: the site's one script (bundled by build.mjs with pinned gsap, ScrollTrigger, SplitText, Lenis).
// The OmniSkipX coming-soon engine in a calm register (DESIGN.md 7): Lenis drives ScrollTrigger; one GSAP clock;
// reveals, parallax, counters, the hero film, the menus, carousels, page curtain, and the tools v3 had (filters, lightbox,
// forms that never send, mortgage calculator, Leaflet maps). html.motion = full motion; html.static = settled states
// (reduced motion, automated renderers, ?static), everything still works.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { fit, chapterKeys, chapterOf } from './fit.js';
import { boxAt, packNames, pinBox } from './pins.js';

window.__$$pfx = true;
// visit:start
// LEAD-VALUE: the first page of the visit (the path, never its query) and one word for where the visitor came from, kept in this
// tab's memory only (gone when the tab closes) and sent with a form. The referring address is read here and never kept or sent.
// Storage blocked or anything else wrong: nothing is kept and the lead goes out as before.
// The path is the page's published address (its canonical link), never what somebody typed: the 404 page has none, so it keeps no path.
// The cookie banner rules it: after "Necessary only" nothing is kept, what was kept is removed, and the lead says only "visitor-refused".
// No answer yet is not a refusal. The first call is made by the banner's own block below, which knows the choice.
function sourceWord(ref, search, host) {
  const q = new URLSearchParams(search), medium = (q.get('utm_medium') || '').toLowerCase(), utm = (q.get('utm_source') || '').toLowerCase();
  if (['gclid', 'gbraid', 'wbraid', 'msclkid'].some((k) => q.has(k)) || /^(cpc|ppc|paid|paidsearch|paid[-_]social|display|ads?)$/.test(medium)) return 'ad';
  if (medium === 'maps' || utm === 'gbp') return 'map';   // gbp: the tag on the business profile's website link
  let from = '';
  try { from = new URL(ref).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { /* no referrer */ }
  const ai = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/;
  if (ai.test(from) || ai.test(utm)) return 'ai-assistant';
  if (!from) return 'direct-or-unknown';
  if (from === host) return '';   // from inside the site: this is not the visit's first page
  if (/^maps\.(google|apple)\./.test(from)) return 'map';
  if (from === 'com.google.android.googlequicksearchbox' || /^(news\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(from)) return 'google';
  if (/(^|\.)bing\.com$/.test(from)) return 'bing';
  return 'other-site';
}
function visit() {
  try {
    if (window.__$$pfxConsent && window.__$$pfxConsent() === 'necessary') {
      try { sessionStorage.removeItem('$$pfx-visit'); } catch (e) { /* storage blocked: nothing was kept */ }
      return { source: 'visitor-refused' };
    }
    let kept = sessionStorage.getItem('$$pfx-visit');
    if (!kept) {
      const source = sourceWord(document.referrer, location.search, location.hostname.toLowerCase().replace(/^www\./, ''));
      if (!source) return {};
      const own = document.querySelector('link[rel="canonical"]');
      kept = JSON.stringify({ firstPage: own ? new URL(own.href).pathname : undefined, source });
      sessionStorage.setItem('$$pfx-visit', kept);
    }
    const v = JSON.parse(kept);
    return { firstPage: v.firstPage, source: v.source };
  } catch (e) { return {}; }
}
// visit:end
// onLoad: run now when the load event has passed (the head script may ask for this file after it), else at the load event
const onLoad = (f) => { if (document.readyState === 'complete') f(); else addEventListener('load', f, { once: true }); };
gsap.registerPlugin(ScrollTrigger, SplitText);
Object.assign(window, { gsap, ScrollTrigger });
const root = document.documentElement;
const $ = (s, c) => (c || document).querySelector(s);
const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
const MOTION = root.classList.contains('motion');
// reduced motion follows the sample's own switch first (badge / localStorage / ?motion=on|off), then the OS
const REDUCE = !root.classList.contains('motion-on') && (root.classList.contains('motion-off') || matchMedia('(prefers-reduced-motion: reduce)').matches);
// compositor-only motion: transforms always go to the GPU as translate3d; will-change is set only while a tween runs
gsap.config({ force3D: true });
const wc = (els, on) => { (Array.isArray(els) ? els : [els]).forEach((e) => { if (e && e.style) e.style.willChange = on ? 'transform' : ''; }); };
const wcTween = (els) => ({ onStart: () => wc(els, true), onComplete: () => wc(els, false), onReverseComplete: () => wc(els, false) });

/* ---------------- the "Motion: on / off" switch (in the menu panel since v4.1) ---------------- */
{
  const b = $('[data-motion-switch]');
  if (b) {
    const on = root.classList.contains('motion') || (!REDUCE && !root.classList.contains('static'));
    b.querySelector('b').textContent = on ? 'on' : 'off'; b.setAttribute('aria-pressed', String(on));
    b.title = 'Turn the site’s motion ' + (on ? 'off' : 'on') + ' (overrides your system setting on this device)';
    b.addEventListener('click', () => { try { localStorage.setItem('$$pfx-motion', on ? 'off' : 'on'); sessionStorage.setItem('$$pfx-y', String(Math.round(window.__menuY ?? scrollY))); } catch (e) { /* storage blocked: the URL flag still works */ } const u = new URL(location.href); u.searchParams.set('motion', on ? 'off' : 'on'); u.hash = ''; location.replace(u.href); });
  }
  // round 2 D28: back at the same place after the switch reloads the page
  let y0 = null; try { y0 = sessionStorage.getItem('$$pfx-y'); sessionStorage.removeItem('$$pfx-y'); } catch (e) { /* no storage */ }
  if (y0 !== null) { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; const go = () => { scrollTo(0, +y0); window.__lenis?.scrollTo(+y0, { immediate: true }); }; onLoad(() => { go(); setTimeout(go, 300); }); }
}
const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
const PHONE = matchMedia('(max-width: 599px)');
const hdrH = () => ($('.hdr-bar')?.offsetHeight || 80);

/* ---------------- smooth scroll ---------------- */
let lenis = null;
if (MOTION) {
  lenis = new Lenis({ duration: 1.15, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)) });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
  ScrollTrigger.config({ ignoreMobileResize: true });
}
window.__lenis = lenis;
const scrollToEl = (el) => { const y = el.getBoundingClientRect().top + scrollY - hdrH() - 16; if (lenis) lenis.scrollTo(y, { duration: 1.4 }); else scrollTo({ top: y, behavior: REDUCE ? 'auto' : 'smooth' }); };
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]'); if (!a || a.hasAttribute('data-menu') || a.hasAttribute('data-close')) return;
  const id = a.getAttribute('href').slice(1); const el = id && document.getElementById(id); if (!el) return;
  e.preventDefault(); scrollToEl(el);
  // the script took over the jump, so do what the browser would have: focus follows to the target and the address bar gets the hash
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  try { history.pushState(null, '', '#' + id); } catch (err) { /* file:// or sandboxed frame: the jump still works */ }
});

/* ---------------- header: over the hero, solid on scroll, hides going down ---------------- */
const hdr = $('[data-hdr]');
let panelOpen = null, menuOpen = false, lastY = 0;
function onScroll(y) {
  if (!hdr) return;
  hdr.classList.toggle('is-solid', y > 40 || !!panelOpen);
  const down = y > lastY + 4, up = y < lastY - 4;
  if (down && y > 520 && !panelOpen && !menuOpen) hdr.classList.add('is-hidden');
  else if (up || y < 120) hdr.classList.remove('is-hidden');
  lastY = y;
}
if (lenis) lenis.on('scroll', (l) => onScroll(l.scroll)); else addEventListener('scroll', () => onScroll(scrollY), { passive: true });
onScroll(scrollY);

/* ---------------- mega panels ---------------- */
let closeT = 0, openT = 0, escBack = false;
function openPanel(link) {
  clearTimeout(closeT); clearTimeout(openT);
  const panel = document.getElementById(link.getAttribute('aria-controls'));
  if (panelOpen && panelOpen.panel === panel) return;
  if (panelOpen) closePanel('switch');
  gsap.killTweensOf(panel);
  panelOpen = { link, panel };
  link.setAttribute('aria-expanded', 'true'); panel.classList.add('is-open'); hdr.classList.add('is-solid'); hdr.classList.remove('is-hidden');
  if (MOTION) {
    gsap.fromTo(panel, { opacity: 0, y: -16 }, { opacity: 1, y: 0, duration: .6, ease: 'expo.out', ...wcTween(panel) });
    const items = $$('.mega-copy > *, .mega-links li, .mega-cols > div', panel);
    gsap.fromTo(items, { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: .8, ease: 'expo.out', stagger: .04, delay: .06, ...wcTween(items) });
    const media = $('.mega-media', panel);
    gsap.fromTo(media, { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: .9, ease: 'expo.out', ...wcTween(media) });
  }
}
// closing fades the panel up and out (.35 s, opacity and y only); switching straight to another panel is instant (now)
function closePanel(now) {
  if (!panelOpen) return;
  const { link, panel } = panelOpen; panelOpen = null;
  link.setAttribute('aria-expanded', 'false');
  gsap.killTweensOf(panel);
  const done = () => { panel.classList.remove('is-open'); gsap.set(panel, { clearProps: 'opacity,transform,willChange,zIndex' }); };
  // round 2b D26: a switch fades the old panel out (.18 s, opacity only) under the new one; a close lifts it out (.35 s)
  if (MOTION && now === 'switch') { gsap.set(panel, { zIndex: 0 }); gsap.to(panel, { opacity: 0, duration: .18, ease: 'power1.out', onComplete: () => { if (!panelOpen || panelOpen.panel !== panel) done(); } }); }
  else if (MOTION && !now) gsap.to(panel, { opacity: 0, y: -12, duration: .35, ease: 'power2.in', ...wcTween(panel), onComplete: () => { wc(panel, false); if (!panelOpen || panelOpen.panel !== panel) done(); } });
  else done();
  onScroll(lenis ? lenis.scroll : scrollY);
}
$$('[data-mega]').forEach((link) => {
  const li = link.parentElement;
  // round 2b D26: a sweep across the nav opens nothing; the pointer must rest 120 ms (an open panel switches at once)
  li.addEventListener('mouseenter', () => { clearTimeout(openT); clearTimeout(closeT); if (panelOpen) openPanel(link); else openT = setTimeout(() => openPanel(link), 120); });
  li.addEventListener('mouseleave', () => { clearTimeout(openT); closeT = setTimeout(() => closePanel(), 160); });
  link.addEventListener('focus', () => { if (!escBack) openPanel(link); });
  li.addEventListener('focusout', (e) => { if (!li.contains(e.relatedTarget)) closePanel(); });
  link.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); openPanel(link); $('.mega a', li)?.focus(); } });
});
$$('.mega-stack').forEach((stack) => {
  const panel = stack.closest('.mega');
  $$('a[data-key]', panel).forEach((a) => a.addEventListener('mouseenter', () => { $$('img', stack).forEach((im) => im.toggleAttribute('data-on', im.dataset.key === a.dataset.key)); }));
});
// Esc from inside a panel hands the focus back to its link; that focus must not open the panel again (clean-up 2026-11-14)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOpen) { const l = panelOpen.link; closePanel(); escBack = true; l.focus(); escBack = false; } });

/* ---------------- full-screen menu ---------------- */
const fm = $('[data-fmenu]'), mbtn = $('[data-menu]');
let fmTl = null, fmOpener = null;
// One movement: the sheet comes down from the top and carries the photo panel and the list with it (they ride inside
// it, slightly slower, as one layer); only the list items get a short stagger. The same timeline plays forward to open
// and in reverse to close, so a click mid-way simply turns it around.
function menuTimeline() {
  // the choice below (does the list ride with a transform of its own?) holds for one width class: a window that crosses
  // 899 px between two opens (a tablet turned round) gets a new timeline, and the list's old transform is taken off
  const narrow = matchMedia('(max-width: 899px)').matches;
  if (fmTl && fmTl.narrow === narrow) return fmTl;
  const media = $('.fm-media', fm), body = $('.fm-body', fm), items = $$('.fm-i, .fm-foot', fm);
  if (fmTl) { fmTl.kill(); gsap.set([media, body], { clearProps: 'transform' }); }
  // clean-up 2026-11-14 (found by use on phones): on phones the Close row is placed against the sheet (.fm-top, position:
  // absolute, top 0). A transform or will-change on .fm-body made the body its containing block instead, so with the motion
  // on the row sat on the first link: "Home" could not be tapped and "Buy" answered in 36 px. Where the menu is one column
  // (899 px and less, the width at which style.css places .fm-top absolutely) the body now rides with the sheet, with no
  // transform of its own; the photo and the list items move as before.
  const ride = narrow ? [media] : [media, body];
  const layers = [fm, ...ride, ...items];
  fmTl = gsap.timeline({ paused: true, defaults: { ease: 'expo.inOut', duration: .9 },
    onComplete: () => wc(layers, false),
    onReverseComplete: () => { wc(layers, false); menuClosed(); } })
    .fromTo(fm, { yPercent: -100 }, { yPercent: 0 }, 0)
    .fromTo(ride, { yPercent: 55 }, { yPercent: 0 }, 0)
    .fromTo(items, { yPercent: 36, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .75, ease: 'expo.out', stagger: .03 }, .3);
  fmTl.layers = layers; fmTl.narrow = narrow;
  return fmTl;
}
// iOS ignores overflow: hidden on the page while a sheet is open: the body is pinned in place (position: fixed at the
// stored scroll offset) and put back exactly where it was when the menu closes (round 1 D30)
let lockY = null;
const lockScroll = (on) => {
  const b = document.body.style;
  if (on) { lockY = scrollY; window.__menuY = lockY; Object.assign(b, { position: 'fixed', top: `-${lockY}px`, left: '0', right: '0', width: '100%' }); }
  else if (lockY !== null) { Object.assign(b, { position: '', top: '', left: '', right: '', width: '' }); scrollTo(0, lockY); lenis?.scrollTo(lockY, { immediate: true }); lockY = null; window.__menuY = null; }
};
function menuClosed() {
  fm.classList.remove('is-open'); fm.removeAttribute('role'); fm.removeAttribute('aria-modal');
  lockScroll(false); lenis?.start(); root.style.overflow = '';
  if (location.hash === '#menu') history.replaceState(null, '', location.pathname + location.search);
}
function setMenu(open) {
  if (!fm || open === menuOpen) return;
  menuOpen = open; closePanel();
  mbtn?.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('menu-open', open);   // the phone action bar steps aside
  if (open) {
    fm.classList.add('ctr-on');   // speed fix 1: the menu's contour drawing, fetched on the first intent to open it
    fmOpener = document.activeElement;
    fm.classList.add('is-open'); fm.setAttribute('role', 'dialog'); fm.setAttribute('aria-modal', 'true');
    lenis?.stop(); root.style.overflow = 'hidden'; if (PHONE.matches) lockScroll(true);
    if (MOTION) { const tl = menuTimeline(); wc(tl.layers, true); tl.timeScale(1).play(); }
    setTimeout(() => $('.fm-l', fm)?.focus({ preventScroll: true }), MOTION ? 420 : 0);
  } else {
    if (MOTION && fmTl) { wc(fmTl.layers, true); fmTl.timeScale(1.3).reverse(); } else menuClosed();
    (fmOpener || mbtn)?.focus({ preventScroll: true });
  }
}
mbtn?.addEventListener('click', (e) => { e.preventDefault(); setMenu(!menuOpen); });
['pointerenter', 'focus', 'touchstart'].forEach((t) => mbtn?.addEventListener(t, () => fm?.classList.add('ctr-on'), { once: true, passive: true }));
$$('[data-close]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); setMenu(false); }));
document.addEventListener('keydown', (e) => {
  if (!menuOpen) return;
  if (e.key === 'Escape') { setMenu(false); return; }
  if (e.key === 'Tab') {   // keep focus inside the open menu
    const f = $$('a[href], button', fm).filter((x) => x.offsetParent !== null && x.tabIndex !== -1);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
if (location.hash === '#menu') setMenu(true);

/* ---------------- phone action bar (v5: as on the client's sample) ---------------- */
// On screen from the first screen; the page keeps the bar's height free under the footer (CSS body padding and --pbh), so
// the last line of every page sits above it and a pinned layer stops with its foot above it. It steps aside only while a
// form card, step form or send button is on screen (round 1 D02: never over a Next or Send button) and while the menu is
// open (CSS). --pb (its height, or 0) lets the calculator's sticky result strip sit just above it.
{
  const pbar = $('[data-pbar]');
  if (pbar && 'IntersectionObserver' in window) {
    let was = null; const onForm = new Set();
    const sync = () => {
      const hide = onForm.size > 0;
      if (hide === was) return; was = hide;
      pbar.classList.toggle('is-hidden', hide); root.classList.toggle('on-form', hide);   // the banner and the chat launcher step aside too
      root.style.setProperty('--pb', hide || getComputedStyle(pbar).display === 'none' ? '0px' : pbar.offsetHeight + 'px');
    };
    const forms = $$('.card-form, [data-steps], .side-form, form [data-send], form [type="submit"]');
    if (forms.length) { const io = new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) onForm.add(e.target); else onForm.delete(e.target); }); was = null; sync(); }); forms.forEach((f) => io.observe(f)); }
    addEventListener('resize', () => { was = null; sync(); }); sync();
  }
}

/* ---------------- cookie choice and the booking chat's launcher (, 2026-11-24; live build only) ---------------- */
// The choice ("all" or "necessary") is kept 12 months in localStorage; the banner shows only while none is kept, so a
// repeat visitor never sees it. "Cookie settings" in the footer opens it again. Storage blocked: the choice holds for the
// page. the page hook() is what the chat asks before it puts the booking calendar inside the page.
{
  const KEY = '$$pfx-consent', YEAR = 365 * 864e5;
  let mem = null;
  const kept = () => { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && (c.choice === 'all' || c.choice === 'necessary') && Date.now() - c.at < YEAR) return c.choice; } catch (e) { /* storage blocked */ } return mem; };
  window.__$$pfxConsent = kept;
  visit();
  const box = $('[data-ck-box]');
  if (box) {
    const show = (focus) => { box.hidden = false; void box.offsetWidth; box.classList.add('is-on'); if (focus) $('[data-ck-choice]', box).focus(); };
    $$('[data-ck-choice]', box).forEach((b) => b.addEventListener('click', () => {
      mem = b.getAttribute('data-ck-choice');
      try { localStorage.setItem(KEY, JSON.stringify({ choice: mem, at: Date.now() })); } catch (e) { /* kept for this page only */ }
      visit();   // a refusal takes away the first page kept so far
      box.classList.remove('is-on'); box.hidden = true;
    }));
    $$('[data-ck-open]').forEach((b) => b.addEventListener('click', () => show(true)));
    if (!kept()) show(false);
  }
  /*@m chat*/// the chat's code (src/chat.js) is fetched on the first open only; A: every opener (the corner launcher and, on a
  // phone, the tab bar's "Plan a call") opens it, and focus goes back to the one that was pressed
  let ready = null;
  $$('[data-chat-open]').forEach((open) => open.addEventListener('click', () => {
    if (window.__$$pfxRobot) window.__$$pfxRobot.load();   // the robot check's script starts loading with the chat
    if (!ready) ready = new Promise((ok, no) => { const s = document.createElement('script'); s.src = open.getAttribute('data-chat-src'); s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    ready.then(() => window.__$$pfxChat.open(open), () => { ready = null; toast('The chat did not load. Please call ' + JSON.parse($('[data-chat-cfg]').textContent).phone + '.'); });
  }));
  // A (FIXES.md line 1): the corner launcher never covers what the visitor reads. While any text, a form, the
  // calculator or the banner lies under it (a 5 x 5 grid of points over its box and 6 px around), html.chat-off hides it.
  const chatL = $('.chat-l');
  if (chatL && document.elementsFromPoint) {
    const KEEP = '@@calculator{.calc-strip, .calc-out, .calc-in, }@@form, .ck, [data-pbar]';
    let t = 0;
    const check = () => {
      t = 0;
      const c = chatL.getBoundingClientRect();
      if (!c.width) { root.classList.remove('chat-off'); return; }
      const g = { left: c.left - 6, right: c.right + 6, top: c.top - 6, bottom: c.bottom + 6 };
      const hit = (r) => r.width > 0 && r.height > 0 && r.left < g.right && r.right > g.left && r.top < g.bottom && r.bottom > g.top;
      let off = false;
      for (let i = 0; i < 25 && !off; i++) {
        const x = Math.min(innerWidth - 1, g.left + (g.right - g.left) * (i % 5) / 4), y = Math.min(innerHeight - 1, g.top + (g.bottom - g.top) * Math.floor(i / 5) / 4);
        for (const e of document.elementsFromPoint(x, y)) {
          if (e === chatL || chatL.contains(e) || e === root || e === document.body) continue;
          if (e.closest(KEEP)) { off = true; break; }
          for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); if ([...rg.getClientRects()].some(hit)) { off = true; break; } }
          if (off) break;
        }
      }
      root.classList.toggle('chat-off', off);
    };
    const later = () => { if (!t) t = setTimeout(check, 100); };
    addEventListener('scroll', later, { passive: true }); addEventListener('resize', later); check();
  }/*@/m*/
}

/* ---------------- the robot check on the lead forms and the chat (, 2026-11-24; live build only) ---------------- */
// Cloudflare Turnstile, managed, appearance interaction-only: most visitors see nothing. Its script is fetched on the first
// focus inside a lead form or the first open of the chat, never on page load, so a first visit asks no other host.
// the page hook(form) puts one widget in the form (above its status line) and returns token(): a promise of a fresh token,
// '' when the check could not run (the lead is then still posted, flagged robotMissing; the Function marks it).
{
  const cfgEl = $('[data-chat-cfg]'), KEY = cfgEl ? JSON.parse(cfgEl.textContent).robot || '' : '';
  let api = null;
  const load = () => api || (api = new Promise((ok, no) => { const s = document.createElement('script'); s.src = __TEXT__.app.s.s01; s.async = true; s.onload = () => ok(window.turnstile); s.onerror = () => { api = null; no(new Error('the robot check did not load')); }; document.head.appendChild(s); }));
  const robot = (form) => {
    if (!KEY) return () => Promise.resolve('');
    if (form.__robot) return form.__robot;
    let id = null, tok = '';
    const waiting = [], give = (v) => { tok = v; waiting.splice(0).forEach((f) => f(v)); };
    const box = document.createElement('div'); box.className = 'ts'; box.setAttribute('data-ts', '');
    // the box goes right before the Send button, where a person looks when Cloudflare asks for a click
    // ("Verify you are human"); a hint shows above it while that click is asked
    const sb = $('[data-send], [type=submit]', form), st = $('[data-status], .form-status', form);
    if (sb) sb.before(box); else if (st) st.before(box); else form.append(box);
    const hint = document.createElement('p'); hint.className = 'ts-hint'; hint.hidden = true; hint.textContent = 'Please tick the box below so we know you are a person.';
    box.before(hint);
    let asked = false;
    const ask = (on) => { asked = on; hint.hidden = !on; };
    const ready = load().then((t) => { try { id = t.render(box, { sitekey: KEY, theme: 'light', appearance: 'interaction-only', callback: give, 'expired-callback': () => { tok = ''; }, 'error-callback': () => give(''), 'before-interactive-callback': () => ask(true), 'after-interactive-callback': () => ask(false) }); } catch (e) { id = null; } }, () => {});   // a render that throws gives "", never a rejection
    form.__robot = () => ready.then(() => new Promise((res) => {
      if (id === null) { res(''); return; }
      const take = (v) => { tok = ''; if (v) window.turnstile.reset(id); res(v); };   // a token is good once: the next send gets a new one
      // C49: on the timeout the waiter leaves the list, so a token that arrives later is not taken (and reset) for a promise already settled
      // while a click is asked the box is brought into view and a person gets 60 s for it (20 s otherwise)
      if (tok) take(tok); else { if (asked) box.scrollIntoView({ block: 'center' }); waiting.push(take); setTimeout(() => { const i = waiting.indexOf(take); if (i >= 0) { waiting.splice(i, 1); res(''); } }, asked ? 60000 : 20000); }
    })).catch(() => '');
    return form.__robot;
  };
  robot.load = () => { if (KEY) load().catch(() => {}); };
  robot.on = !!KEY;   // with a site key, a lead posted without a token carries robotMissing: true
  window.__$$pfxRobot = robot;
  document.addEventListener('focusin', (e) => { const f = e.target.closest && e.target.closest('form[data-lead]'); if (f) robot(f); });
}

/* ---------------- page curtain (page-to-page transition) ---------------- */
// Round 1 D29: where the browser has cross-document View Transitions (html.vt, set in the page head), the browser's own
// crossfade carries the change and the curtain is skipped; elsewhere the curtain covers (a shorter wait, .38 s). Internal
// links are prefetched on pointerenter, so the next page is usually loading before the click.
const internal = (a) => { const href = a && a.getAttribute('href'); return href && href[0] !== '#' && !/^(mailto|tel|sms|javascript|https?):/i.test(href) && !a.target && !a.hasAttribute('download'); };
const fetched = new Set();
document.addEventListener('pointerover', (e) => {
  const a = e.target.closest && e.target.closest('a[href]'); if (!internal(a)) return;
  const url = new URL(a.href, location.href); if (url.pathname === location.pathname || fetched.has(url.pathname)) return;
  if (!root.classList.contains('vt')) $('.curtain')?.classList.add('ctr-on');   // speed fix 1: the curtain's drawing, before it can cover
  fetched.add(url.pathname); const l = document.createElement('link'); l.rel = 'prefetch'; l.href = url.href.split('#')[0]; document.head.appendChild(l);
}, { passive: true });
if (root.classList.contains('cur-in')) setTimeout(() => root.classList.remove('cur-in'), 1100);
addEventListener('pageshow', (e) => { if (e.persisted) root.classList.remove('cur-cover', 'cur-in'); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || !MOTION || root.classList.contains('vt') || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !internal(a)) return;
  const url = new URL(a.href, location.href);
  if (url.pathname === location.pathname && url.hash) return;
  e.preventDefault();
  try { sessionStorage.setItem('$$pfx-cur', '1'); } catch (err) { /* private mode: no curtain on arrival */ }
  root.classList.add('cur-cover');
  setTimeout(() => { location.href = a.href; }, 380);
});

/* ---------------- the contour motif, fetched only where it is used (speed fix 1, 2026-10-19) ---------------- */
// CSS paints the two contour drawings only inside .ctr-on (style.css --ctr / --ctr-d). After the page's load event, each
// section that carries the motif gets .ctr-on when it comes within 600 px of the screen, so the drawings never compete
// with the first photo and a page that never shows them never fetches them. The menu and curtain are handled above.
{
  const CTR = '.ihead, .band-night, .words, .ftr, .band-read, .pd-hero, .glance, @@calculator{.calc-out, }@@.c-layer, .phero-contour, .art-contour, .pcard-img.typo';
  const start = () => {
    const els = $$(CTR); if (!els.length) return;
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('ctr-on')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('ctr-on'); io.unobserve(e.target); } }), { rootMargin: '600px 0px' });
    els.forEach((el) => io.observe(el));
  };
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
}

/* ---------------- reveals, parallax, counters (motion only) ---------------- */
function lineReveal(el, { delay = 0, trigger = true } = {}) {
  // SplitText's line mask is a wrapper with overflow clipping; the line itself only moves (translate3d)
  const split = SplitText.create(el, { type: 'lines', mask: 'lines', linesClass: 'line' });
  gsap.set(el, { opacity: 1 });
  return gsap.from(split.lines, {
    yPercent: 112, duration: 1.25, ease: 'expo.out', stagger: .09, delay,
    scrollTrigger: trigger ? { trigger: el, start: 'top 88%', once: true } : undefined,
    onStart: () => wc(split.lines, true),
    onComplete: () => { split.revert(); el.classList.add('r-done'); },
  });
}
// scrubbed tweens hold will-change only while their range is on screen
const wcWhileActive = (els) => ({ onToggle: (self) => wc(els, self.isActive) });
function reveals() {
  const arrive = root.classList.contains('cur-in') ? .55 : .1;
  $$('[data-r="hero"]').forEach((el) => lineReveal(el, { delay: arrive + .15, trigger: false }));
  $$('[data-r="lines"]').forEach((el) => lineReveal(el));
  $$('[data-r="up"]').forEach((el) => gsap.fromTo(el, { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: 1.15, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 92%', once: true }, ...wcTween(el), onComplete: () => { wc(el, false); el.classList.add('r-done'); } }));
  $$('[data-r="stagger"]').forEach((el) => {
    gsap.set(el.children, { opacity: 0, y: 40 });
    ScrollTrigger.batch(el.children, { start: 'top 92%', once: true, onEnter: (b) => gsap.to(b, { opacity: 1, y: 0, duration: 1.05, ease: 'expo.out', stagger: .09, overwrite: true, ...wcTween(b) }) });
    el.classList.add('r-done');   // the container itself is shown; its children animate in batches
  });
  // images: the frame is a mask (overflow: hidden); an inner sleeve slides up while the photo slides down by the same
  // amount, so the picture stays still and is uncovered from below, like a curtain lifting. Transforms only.
  $$('[data-r="img"]').forEach((el) => {
    const img = $('img', el); if (!img) return;
    // speed fix 7: a WebP <picture class="pic"> moves into the sleeve whole (its <source> must stay beside the <img>)
    const unit = img.parentElement.tagName === 'PICTURE' ? img.parentElement : img;
    let sleeve = unit.parentElement.classList.contains('frame-in') ? unit.parentElement : null;
    if (!sleeve) { sleeve = document.createElement('span'); sleeve.className = 'frame-in'; unit.parentElement.insertBefore(sleeve, unit); sleeve.appendChild(unit); }
    const par = el.hasAttribute('data-par');
    gsap.set(sleeve, { yPercent: 100 }); gsap.set(img, { yPercent: -100, scale: 1.22 });
    el.classList.add('r-set');
    gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 94%', once: true }, onStart: () => wc([sleeve, img], true), onComplete: () => { wc([sleeve, img], false); el.classList.add('r-done'); } })
      .to([sleeve, img], { yPercent: 0, duration: 1.35, ease: 'expo.inOut' }, 0)
      .to(img, { scale: par ? 1.12 : 1, duration: 1.9, ease: 'expo.out' }, .12);
  });
  // parallax: pixel translate3d (y), kept apart from the reveal's yPercent so the two never fight
  $$('[data-par]').forEach((el) => {
    if (el.closest('.stack > [data-pin], .stack > [data-sheet]')) return;   // pinned layers and sheets get their own drift (stacks below); a parallax inside one would be measured through that drift
    const k = parseFloat(el.dataset.par) || .1;
    const target = el.matches('.frame') ? $('img', el) : el;
    if (el.matches('.frame') && !el.hasAttribute('data-r')) gsap.set(target, { scale: 1.12 });
    gsap.fromTo(target, { y: () => -k * .3 * el.offsetHeight }, { y: () => k * .3 * el.offsetHeight, ease: 'none', scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true, ...wcWhileActive(target) } });
  });
  $$('[data-count]').forEach((dd) => {
    const raw = dd.dataset.count, m = raw.match(/[\d.]+/); if (!m) return;
    const n = parseFloat(m[0]), dec = (m[0].split('.')[1] || '').length, o = { v: 0 };
    dd.style.minWidth = Math.ceil(dd.getBoundingClientRect().width) + 'px';   // the final figure's width is kept, so counting never moves the layout
    const show = () => { dd.textContent = raw.replace(m[0], o.v.toFixed(dec)); };
    // the real figure stays in the DOM until the count actually starts (crawlers and readers that never scroll keep it)
    gsap.to(o, { v: n, duration: 2.2, ease: 'power3.out', onStart: show, onUpdate: show, scrollTrigger: { trigger: dd, start: 'top 90%', once: true } });
  });
  // the footer's signature wordmark rises once into its mask as the footer arrives (transform only); its brass contour line
  // draws in from the left at the same moment (CSS, on .r-done)
  const word = $$('.ftr-word > span, .ftr-word > em');
  if (word.length) gsap.fromTo(word, { yPercent: 80 }, { yPercent: 0, duration: 1.5, ease: 'expo.out', stagger: .08, scrollTrigger: { trigger: '.ftr-sign', start: 'top 98%', once: true, onEnter: () => $('.ftr-sign')?.classList.add('r-done') }, ...wcTween(word) });
  // eyebrow rules draw in (scaleX 0 -> 1, CSS) as their eyebrow arrives (round 1 D22)
  $$('.eyebrow').forEach((eb) => { if (!$('.eb-n', eb) || eb.closest('.v-ch')) { eb.classList.add('r-done'); return; } ScrollTrigger.create({ trigger: eb, start: 'top 92%', once: true, onEnter: () => eb.classList.add('r-done') }); });
  // the contour motif in two layers: a second layer drifts at half the scroll rate behind plain heads and night bands
  $$('.ihead, .band-night').forEach((band) => {
    if (band.matches('.valleys') || $(':scope > .c-layer', band) || $('[data-par]', band)) return;
    const layer = document.createElement('span'); layer.className = 'c-layer'; layer.setAttribute('aria-hidden', 'true');
    band.insertBefore(layer, band.firstChild); band.classList.add('has-layer');
    gsap.fromTo(layer, { y: () => -.25 * (band.offsetHeight + innerHeight) }, { y: () => .25 * (band.offsetHeight + innerHeight), ease: 'none', scrollTrigger: { trigger: band, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true, ...wcWhileActive(layer) } });
  });
}

/* ---------------- stacked sections: the pinned layer drifts and dims while the next sheet slides over it ---------------- */
// The pinning itself is CSS (position: sticky in .stack). JS only (1) tells CSS each sticky layer's height, so a layer
// taller than the screen scrolls to its end before it stays, and (2) adds a transform/opacity drift on the pinned photo.
function stacks() {
  const sticky = $$('.stack > [data-pin], .stack > [data-sheet]');
  if (!sticky.length) return;
  const setH = (el) => el.style.setProperty('--h', el.offsetHeight + 'px');
  // Lead 2026-10-18 (ported from the client): the visible height is the viewport minus the phone's bottom bar; every layer with a
  // sheet after it holds still, undimmed, for a dwell (the next sheet's top margin; its own colour fills the gap, CSS ::after)
  const barH = () => { const b = $('.pbar'); return b && getComputedStyle(b).display !== 'none' ? b.offsetHeight : 0; };
  const visH = () => innerHeight - barH();
  const dwell = () => Math.round(Math.max(140, .22 * innerHeight));
  const mt = (k) => parseFloat(getComputedStyle(k).marginTop) || 0;
  // v5.2: every child of every stack is layered by its order (any count; the CSS :nth-child rules stopped at 6)
  $$('.stack').forEach((st) => [...st.children].forEach((k, i) => { k.style.zIndex = String(i + 1); }));
  const setDwell = () => sticky.forEach((el) => {
    const kids = [...el.parentElement.children], next = kids.slice(kids.indexOf(el) + 1).find((k) => k.offsetHeight > 40);
    if (!next || el === kids[kids.length - 1]) { el.style.removeProperty('--dwell'); return; }   // no next sibling in this stack: no dwell, no fill
    const d = dwell(); next.style.marginTop = d + 'px'; el.style.setProperty('--dwell', d + 'px');
  });
  const ro = new ResizeObserver((es) => { es.forEach((e) => setH(e.target)); setDwell(); });
  sticky.forEach((el) => { setH(el); ro.observe(el); });
  setDwell(); addEventListener('resize', setDwell);
  sticky.forEach((el) => {
    if (el.hasAttribute('data-hero')) return;    // the home hero has its own scroll-out (heroIntro)
    const stack = el.parentElement, kids = [...stack.children];
    const next = kids.slice(kids.indexOf(el) + 1).find((k) => k.offsetHeight > 40); if (!next) return;
    // the next layer's resting offset inside the stack = the heights (and margins) above it (sticky does not change the flow)
    const offset = () => kids.slice(0, kids.indexOf(next)).reduce((a, k) => a + k.offsetHeight + mt(k), 0) + mt(next);
    const media = $(':scope > .phero-media, :scope > .cta-media, :scope > .value-media, :scope > .pd-hero-media, :scope > .wrap', el);
    if (!media) return;
    const isPhoto = !media.classList.contains('wrap');
    gsap.fromTo(media, { y: 0, scale: 1, opacity: 1 }, {
      y: () => -.06 * innerHeight, scale: isPhoto ? 1.06 : 1, opacity: isPhoto ? .5 : .25, ease: 'none',
      scrollTrigger: { trigger: stack, start: () => `top+=${offset() - (innerHeight - barH()) * .5} top`, end: () => `top+=${offset()} top`, scrub: true, invalidateOnRefresh: true, ...wcWhileActive(media) },
    });
  });
}
/*@m film*//* ---------------- the hero film (Home) ---------------- */
function heroFilm() {
  const hero = $('[data-hero]'); if (!hero) return;
  const v = $('.hero-video', hero), btn = $('[data-pause]', hero), lbl = $('.hp-t', btn);
  const phone = matchMedia('(max-width: 599px)').matches, tall = matchMedia('(max-aspect-ratio: 4/5)').matches, mid = innerWidth < 1100 || (navigator.connection && navigator.connection.saveData);
  let userPaused = false;
  const setBtn = () => { const p = v.paused; btn.setAttribute('aria-pressed', String(p)); lbl.textContent = p ? 'Play film' : 'Pause film'; };
  // speed fix 2 (2026-10-19): the poster is the first paint (the LCP). The film's sources are set only after the page's
  // load event, when the browser is idle, so the film never races the poster for the line. C (OWN-M292, owner
  // 2026-11-25): phones take the same path (muted, inline, paused off screen, with its pause button); the poster only is
  // kept for reduced motion and for Save-Data.
  if (REDUCE || (navigator.connection && navigator.connection.saveData)) { v.removeAttribute('autoplay'); btn.hidden = true; }
  else {
    let started = false, onScreen = true;
    const start = () => {
      if (started) return; started = true;
      const base = phone && v.dataset.phone ? v.dataset.phone : tall ? v.dataset.tall : mid ? v.dataset.mid : v.dataset.wide;   // a phone takes the 480 px film
      v.innerHTML = `<source src="${base}.webm" type="video/webm"><source src="${base}.mp4" type="video/mp4">`;
      v.preload = 'auto'; v.load();
      if (onScreen && !userPaused) v.play().catch(() => setBtn());
    };
    v.addEventListener('playing', () => v.classList.add('is-on'));
    v.addEventListener('play', setBtn); v.addEventListener('pause', setBtn);
    btn.addEventListener('click', () => { if (!started) { userPaused = false; start(); return; } if (v.paused) { userPaused = false; v.play(); } else { userPaused = true; v.pause(); } });
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (!started) return; if (!onScreen) v.pause(); else if (!userPaused) v.play().catch(() => {}); }, { threshold: .05 }).observe(hero);
    const later = () => ('requestIdleCallback' in window ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 800));
    if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
  }
  if (!MOTION) return;
  Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]).then(() => heroIntro(hero));
}
function heroIntro(hero) {
  const at = root.classList.contains('cur-in') ? .5 : 0;
  const name = SplitText.create($('.hero-name', hero), { type: 'chars', charsClass: 'ch' });
  gsap.set('.hero-name .hn', { opacity: 1 });
  gsap.timeline({ delay: at })
    .fromTo('.hero-eb', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out', onStart: () => $('.hero-eb', hero)?.classList.add('r-done') }, .3)
    .from(name.chars, { yPercent: 70, opacity: 0, duration: 1.5, ease: 'expo.out', stagger: .05, onStart: () => wc(name.chars, true), onComplete: () => wc(name.chars, false) }, .6)
    .fromTo('.hero-line', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 1.3, ease: 'expo.out' }, 1.6)
    .fromTo('.hero-cta .btn', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out', stagger: .08 }, .6)
    .from('.hero-foot', { opacity: 0, duration: 1.2 }, 1.9);
  // the hero is pinned (sticky in its .stack) while the next sheet slides over it; measure on the non-sticky stack
  const box = hero.parentElement.classList.contains('stack') ? hero.parentElement : hero;
  // Lead 2026-10-18 (ported from the client): the hero fades only after its last line has been on screen, part-way into its dwell
  const vis = () => innerHeight - (() => { const b = document.querySelector('.pbar'); return b && getComputedStyle(b).display !== 'none' ? b.offsetHeight : 0; })();
  const s0 = () => Math.max(0, hero.offsetHeight - vis()) + .6 * Math.max(140, .22 * innerHeight);
  const st = () => ({ trigger: box, start: () => `top+=${s0()} top`, end: () => `top+=${s0() + Math.max(160, .45 * vis())} top`, scrub: true, invalidateOnRefresh: true });
  gsap.to('.hero-in', { yPercent: -22, opacity: 0, ease: 'none', scrollTrigger: { ...st(), ...wcWhileActive($('.hero-in', hero)) } });
  gsap.to('.hero-media', { scale: 1.08, y: () => .05 * innerHeight, opacity: .55, ease: 'none', scrollTrigger: { ...st(), ...wcWhileActive($('.hero-media', hero)) } });
}

/* ---------------- background films further down (lazy, paused off screen) ---------------- */
function bgFilms() {
  $$('video.bgvid[data-src]').forEach((v) => {
    if (REDUCE) return;
    // WCAG 2.2.2: the looping film starts by itself, so it carries a pause button (same look as the hero film's)
    let userPaused = false;
    const btn = document.createElement('button'), lbl = document.createElement('span');
    btn.type = 'button'; btn.className = 'hero-pause band-pause'; btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<span class="hp-ico" aria-hidden="true"><i></i><i></i></span>'; lbl.className = 'hp-t'; lbl.textContent = 'Pause film'; btn.appendChild(lbl);
    (v.closest('section') || v.parentNode).appendChild(btn);
    const setBtn = () => { btn.setAttribute('aria-pressed', String(userPaused)); lbl.textContent = userPaused ? 'Play film' : 'Pause film'; };
    let onScreen = false;
    btn.addEventListener('click', () => { userPaused = !userPaused; setBtn(); if (userPaused) v.pause(); else if (onScreen) v.play().catch(() => {}); });
    new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (e.isIntersecting) { if (!v.dataset.on) { v.innerHTML = `<source src="${v.dataset.src}.webm" type="video/webm"><source src="${v.dataset.src}.mp4" type="video/mp4">`; v.dataset.on = '1'; v.load(); } if (!userPaused) v.play().catch(() => {}); }
      else v.pause();
    }, { rootMargin: '200px' }).observe(v);
  });
}

/*@/m*//*@m terrainMap*//* ---------------- the three valleys (v5.2): the still renderer, framed by data ---------------- */
// One component, two renderers (BRIEF-v5.2). This is the still renderer, a first-class one (on many machines the 3D never
// takes over): the picture (the designed still, a render of the same scene) sits in the map panel at its own size and is
// moved by one transform from the panel's top-left corner (translate3d + scale, never a CSS translate that GSAP could
// rewrite). Each chapter's pose comes from fit() (src/fit.js): every active city WITH its label inside the panel with a
// margin, the picture still covering the panel. Between chapters the pose is scrubbed with the scroll (centre linear, scale
// geometric, eased); the labels follow; a label that would leave the panel or overlap a higher-priority one is hidden;
// the active chapter's cities are bright, the others dimmed. map.js (3D) uses the same fit() and owns the pins once it runs.
const STILL = (() => {
  const vs = $('[data-valleys]'); if (!vs) return null;
  const panel = $('.v-panel', vs), frame = $('.v-frame', vs), layer = $('.v-pins', vs);
  if (!panel || !frame || !frame.dataset.w) return null;
  const IW = +frame.dataset.w, IH = +frame.dataset.h;
  // inset (phones): the cities of one valley (build.mjs INSET: the a valley, seven lights in 40 px of the overview) stand in a magnified
  // band at the panel's foot (.v-inset, style.css); the map keeps the square above the band, and the band is a link to that valley's chapter (its href; the #link scroll above takes it)
  // under 390 px more bands of the same make follow (one per valley that has a city off the square map at that width, build.mjs); each band holds its own valley's cities
  const insets = $$('.v-inset', vs).map((el) => ({ el, img: $('img', el), ch: +el.dataset.ch })), INS_CAP = 28;
  // the second band's picture is the first one's (one picture stands once in a page's HTML: lib.mjs guard D07)
  insets.forEach((b) => { if (!b.img && insets[0].img) { b.img = insets[0].img.cloneNode(); b.el.prepend(b.img); } });
  const insNow = () => (PHONE.matches ? insets.filter((b) => b.el.offsetHeight > 0) : []);   // the bands shown now
  const insOn = () => insNow().length > 0;
  // the names of summits, rivers and the Delta on the still (build.mjs prints where each sits; the 3D draws its own)
  const snames = $$('.v-sname', vs).map((el) => ({ el, u: (+el.dataset.u || 0) / 100, v: (+el.dataset.v || 0) / 100, peak: el.classList.contains('v-name-peak') }));
  // the credit line stands over the panel's foot on wider screens (style.css .v-credit). cred is its box in the panel when the
  // panel stands at the foot of the stage (always, in the scroll story); no name and no light is placed on it, here or in the 3D (vs.__cr, map.js)
  const credEl = $('.v-credit', vs), stage = $('.v-stage', vs); let cred = null, inL = 1, inR = 1;
  const credBox = () => {
    cred = null;
    if (credEl && stage && getComputedStyle(credEl).position === 'absolute') { const c = credEl.getBoundingClientRect(), st = stage.getBoundingClientRect(), pr = panel.getBoundingClientRect(), h = panel.clientHeight; if (c.width && c.height) cred = [c.left - pr.left, h - (st.bottom - c.top), c.right - pr.left, h - (st.bottom - c.bottom)]; }
    // the part of the panel under a phone's side safe area (the notch side in landscape; style.css gives .v-pins that
    // padding, 0 px elsewhere) takes no name, on the still (inL, inR in place()) or in the 3D: vs.__cr lists every box map.js keeps names off
    const pr = panel.getBoundingClientRect(), ls = layer ? getComputedStyle(layer) : {}, vw = document.documentElement.clientWidth, pw = panel.clientWidth;
    inL = Math.max(1, Math.ceil(parseFloat(ls.paddingLeft) - pr.left) || 0); inR = Math.max(1, Math.ceil(parseFloat(ls.paddingRight) - (vw - pr.right)) || 0);
    vs.__cr = [cred && [cred[0] - 24, cred[1] - 4, cred[2] + 24, panel.clientHeight], inL > 1 && [-1e4, -1e4, inL + 1, 1e4], inR > 1 && [pw - inR - 1, -1e4, 1e4, 1e4]].filter(Boolean);
  };
  const ALT = { r: ['r', 'l', 't', 'b'], l: ['l', 'r', 't', 'b'], t: ['t', 'b', 'r', 'l'], b: ['b', 't', 'r', 'l'] };   // a name's own side, then the others (as src/pins.js)
  const pins = $$('.v-pin[data-u]', vs).map((el) => ({ el, sp: $('span', el), u: (+el.dataset.u || 0) / 100, v: (+el.dataset.v || 0) / 100, ch: +el.dataset.ch || 0, a: el.dataset.a || 'r', pri: +el.dataset.pri || 0, city: el.dataset.city }));
  // the light's centre on its point (OWN-M295b: half() of the light, so on phones the box placed is the box drawn; 7 px as before wider)
  const OFF = (a) => { const k = half() + 'px'; return a === 'l' ? `calc(-100% + ${k}), -50%` : a === 'b' ? `-50%, -${k}` : a === 't' ? `-50%, calc(-100% + ${k})` : `-${k}, -50%`; };
  const NUDGE = []; for (let x = -16; x <= 16; x++) for (let y = -16; y <= 16; y++) if (x * x + y * y <= 256) NUDGE.push([x, y]);
  NUDGE.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);   // nearest first; [0, 0] leads
  const half = () => (PHONE.matches ? 5.5 : 7);    // the light's centre inside the pin (11 px phones, 14 px wider)
  const boxOf = (p, a) => boxAt(p, a, half());   // src/pins.js: light and name side by side (l, r) or one above the other (t, b)
  // a name with no place is out of the layout (style.css .lbl-off: its pin is its light alone, so the hidden name lies on no other pin); it is measured shown
  const measure = () => { if (!PHONE.matches && layer) layer.classList.remove('is-pack'); pins.forEach((p) => p.el.classList.remove('lbl-off')); pins.forEach((p) => { p.sw = p.sp.offsetWidth; p.sh = p.sp.offsetHeight; const col = p.k === 't' || p.k === 'b'; p.w = col ? 2 * half() + (PHONE.matches ? 7 : 10) + p.sw : p.el.offsetWidth; p.h = col ? Math.max(2 * half(), p.sh) : p.el.offsetHeight; }); snames.forEach((n) => { n.w = n.el.offsetWidth; n.h = n.el.offsetHeight; }); credBox(); };
  // phones: the panel's top and bottom fade out (style.css mask); no light and no name stands in the fade
  // with the inset band the map's foot is the band's top (16 px of air, no fade there); fade(true) is the panel's own foot, under the band
  const fade = (foot) => { if (!PHONE.matches) return [0, 0]; const cs = getComputedStyle(panel), px = ((cs.maskImage || cs.webkitMaskImage || '').match(/[\d.]+(?=px)/g) || []).map(Number); if (px.length > 1) return [Math.ceil(px[0]), insOn() && !foot ? 16 : Math.ceil(px[1])]; const n = ((cs.maskImage || cs.webkitMaskImage || '').match(/[\d.]+(?=%)/g) || []).map(Number).filter((v) => v > 0 && v < 100), H = panel.clientHeight; return n.length > 1 ? [Math.ceil(n[0] / 100 * H), insOn() && !foot ? 16 : Math.ceil((1 - n[n.length - 1] / 100) * H)] : [0, insOn() && !foot ? 16 : 0]; };
  const size = () => ({ w: panel.clientWidth, h: insOn() ? Math.min(...insNow().map((b) => b.el.offsetTop)) : panel.clientHeight });
  // the margin inside the panel; the left edge (it fades into the words column) keeps a wider one on side-by-side layouts
  const pad = ({ w, h }) => { const m = Math.round(Math.max(14, Math.min(36, Math.min(w, h) * .05))); const side = getComputedStyle(panel).maskImage || getComputedStyle(panel).webkitMaskImage || ''; return [m, m, m, m + (/90deg/.test(side) ? Math.round(w * .07) : 0)]; };
  const NCH = $$('.v-ch', vs).length;   // one chapter per VALLEYS row (build.mjs)
  let poses = null, box = size();
  // the build's pack result (build.mjs data-pack): per width step the names on the square map and each band's pose and names; a name = its side, its offset from its place by the light, its strip's shift, and whether a line ties it to its light
  const ents = (s) => Object.fromEntries(s.split(';').filter(Boolean).map((e) => { const [c, v] = e.split('='), [a, nx, ny, hv, sg] = v.split(','); return [c, { a, nx: +nx, ny: +ny, hv: +hv, sg: !!sg }]; }));
  const PACK = layer && layer.dataset.pack ? Object.fromEntries(layer.dataset.pack.split('|').map((st) => { const [w, rest] = st.split('~'), [m, ...bs] = rest.split('/'); return [w, { m: ents(m), b: bs.map((b) => { const [h, e] = b.split(':'), [ch, s, dx, dy] = h.split(',').map(Number); return { ch, s, dx, dy, at: ents(e) }; }) }]; })) : null;
  const poseFor = (ch) => {
    const act = ch < 0 ? pins : pins.filter((p) => p.ch === ch);
    // phones (): the lights alone are framed, clear of the fade; place() then reads each name's place from the build's pack
    const ph = PHONE.matches, e = half() + 1, [ft, fb] = fade(), pd = pad(box);
    const pts = act.map((p) => { const b = ph ? [-e, -e, e, e] : boxOf(p, p.a); return { x: p.u * IW, y: p.v * IH, l: b[0], t: b[1], r: b[2], b: b[3] }; });
    const cover = Math.max(box.w / IW, box.h / IH);
    const f = fit(pts, { w: box.w, h: box.h, pad: ph ? [Math.max(pd[0], ft + 4), pd[1], Math.max(pd[2], fb + 4), pd[3]] : pd }, { cover: { w: IW, h: IH }, sMax: Math.max(cover, 1) });   // never past one picture pixel per CSS pixel
    return { s: f.s, cx: (box.w / 2 - f.dx) / f.s, cy: (box.h / 2 - f.dy) / f.s };
  };
  const compute = () => { box = size(); if (!box.w || !box.h) return false; measure(); poses = { over: poseFor(-1) }; for (let i = 0; i < NCH; i++) poses[i] = poseFor(i); return true; };
  // the story, as the 3D camera's (fit.js chapterKeys): the overview, one chapter per VALLEYS row, the overview again
  const KEYS = chapterKeys(NCH).map(([p, i]) => [p, i < 0 ? 'over' : i]);
  const chOf = (p) => chapterOf(p, NCH);
  const ease = (t) => t * t * (3 - 2 * t);
  const poseAt = (p) => {
    let i = 0; while (i < KEYS.length - 2 && p > KEYS[i + 1][0]) i++;
    const [p0, a] = KEYS[i], [p1, z] = KEYS[i + 1], t = ease(Math.max(0, Math.min(1, (p - p0) / Math.max(1e-6, p1 - p0))));
    const A = poses[a], Z = poses[z], s = A.s * Math.pow(Z.s / A.s, t), cx = A.cx + (Z.cx - A.cx) * t, cy = A.cy + (Z.cy - A.cy) * t;
    // back to the panel's corner, kept covering the panel
    const dx = Math.max(box.w - s * IW, Math.min(0, box.w / 2 - s * cx)), dy = Math.max(box.h - s * IH, Math.min(0, box.h / 2 - s * cy));
    return { s, dx, dy };
  };
  let chap = null;
  const setChap = (c) => { if (c === chap) return; chap = c; pins.forEach((p) => p.el.classList.toggle('is-off', c >= 0 && p.ch !== c)); };
  const place = ({ s, dx, dy }, ch) => {
    frame.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
    if (vs.classList.contains('is-gl')) return;      // the 3D places the pins
    const placed = [], lights = [], { w, h } = box;
    const order = pins.slice().sort((a, b) => ((ch < 0 || a.ch === ch) ? 0 : 1) - ((ch < 0 || b.ch === ch) ? 0 : 1) || a.pri - b.pri);
    // OWN-M295b: no two names touch or overlap (the link check's rule: side by side, 24 px apart). A pin that meets one placed
    // before it moves, light and name, to the nearest free spot within 16 px, with 6 px of air above and below; on phones its
    // name may also take the other side of its light, and every pin keeps that air (the overview packs the a valley lights
    // 14 to 20 px apart there, and two names were hidden). A pin that already sits clear on a wider screen stays where it was.
    // , phones: all her cities are named. The names are packed once for a pose (src/pins.js: own side, other
    // side, above, below, then light and name together up to 16 px away), by the link check's own rule.
    const ph = PHONE.matches, clear = (bx, q, air) => Math.max(q[0] - bx[2], bx[0] - q[2]) >= 24 || Math.max(q[1] - bx[3], bx[1] - q[3]) >= air;
    const [ft, fb] = fade(), named = new Set();
    // the credit line is taken first; names keep 24 px beside it or 4 px above it, as from each other
    // J5 names fixer: on wider screens a city's name stays off a summit's mark on the still when it has a place within reach (else it stands as before, and the summit's name gives way)
    // J5 names finisher 2: nor does it stand in the row of another city's light (2 px above and below: a name's text is taller than its box)
    const lit = [], near = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] - 2 < b[3] && a[3] + 2 > b[1];
    const marks = ph ? [] : snames.filter((n) => n.peak).map((n) => { const x = dx + s * n.u * IW, y = dy + s * n.v * IH; return [x - 8, y - 8, x + 8, y + 8]; });
    const on = (bx, q) => { const x = dx + s * q.u * IW, y = dy + s * q.v * IH, k = half(); return Math.min(bx[2], x + k) - Math.max(bx[0], x - k) > 0 && Math.min(bx[3], y + k) - Math.max(bx[1], y - k) > 0; };
    const PH = panel.clientHeight, bands = ph ? insNow() : [];
    // the names were packed by the build, one layout per width step (build.mjs data-pack, map-pack.mjs). The page reads
    // where each name stands by its light (side, offset, hit strip) and each band's pose, and packs nothing
    const P = ph && PACK ? PACK[w < 360 ? 320 : w < 390 ? 360 : 390] : null, insAt = new Map();
    if (P) for (const b of bands) { const e = P.b.find((x) => x.ch === b.ch); if (e) insAt.set(b.ch, { ...e, top: b.el.offsetTop + b.el.clientTop }); }
    if (layer.classList.contains('is-pack') !== !!P) layer.classList.toggle('is-pack', !!P);
    for (const b of insets) { const ins = insAt.get(b.ch), tf = ins ? `translate3d(${ins.dx.toFixed(2)}px, ${ins.dy.toFixed(2)}px, 0) scale(${ins.s.toFixed(5)})` : ''; if (b.img && tf !== b.img.__tf) { b.img.__tf = tf; b.img.style.transform = tf; } }
    // one pass over the pins in the order given; it returns the cities whose light is in view and whose name found no place
    let drop = false;
    const run = (list) => { const miss = []; placed.length = lights.length = lit.length = 0; named.clear(); if (cred && !ph) placed.push(cred);
    for (const p of list) {
      const ins0 = insAt.get(p.ch), ins = ins0 && ins0.at[p.city] ? ins0 : null, pi = !!ins, X0 = pi ? ins.dx + ins.s * p.u * IW : dx + s * p.u * IW, Y0 = pi ? ins.top + ins.dy + ins.s * p.v * IH : dy + s * p.v * IH;
      // a light under the credit line is not drawn (), as one outside the panel
      let lightIn = X0 >= 0 && X0 <= w && Y0 >= 0 && Y0 <= (pi ? PH : h) && !(cred && !ph && X0 + half() > cred[0] && X0 - half() < cred[2] && Y0 + half() > cred[1] && Y0 - half() < cred[3]);
      let X = X0, Y = Y0, k = p.a, show = false, pk = null;
      if (ph) { const c = P && (ins ? ins.at[p.city] : P.m[p.city]); if (c && lightIn) { show = true; k = c.a; const hk = half(), g = pinBox(p, c, X0, Y0, hk), nb = g.nb; pk = { c, nb, g }; placed.push([Math.min(nb[0], X0 - hk), Math.min(nb[1], Y0 - hk), Math.max(nb[2], X0 + hk), Math.max(nb[3], Y0 + hk)]); } }
      // a name with no place on its own side takes the other side of its light, then above, then below (wider screens too), so every city in view is named
      else if (lightIn) for (const a of ALT[p.a] || ALT.r) for (const lax of [0, 1]) for (const [ox, oy] of show ? [] : NUDGE) {
        const b = boxOf(p, a), bx = [X0 + ox + b[0], Y0 + oy + b[1], X0 + ox + b[2], Y0 + oy + b[3]];
        if (bx[0] < inL || bx[2] > w - inR || bx[1] < 1 || bx[3] > h - 1) continue;
        if (placed.some((q) => !clear(bx, q, ox || oy ? 6 : 4))) continue;   // 4 px also where it stands: a name's text is taller than its box, and two texts in one row need the 24 px (link-gap-check)
        if (!lax && marks.some((m) => bx[0] < m[2] && bx[2] > m[0] && bx[1] < m[3] && bx[3] > m[1])) continue;
        if (pins.some((q) => q !== p && !named.has(q) && on(bx, q))) continue;   // never over the light of a city whose own name is not placed (yet)
        const hk = half(), lc = [X0 + ox - hk, Y0 + oy - hk, X0 + ox + hk, Y0 + oy + hk];
        if (lights.some((l) => !clear(lc, l, 0))) continue;   // nor does its light stand in the row of a light that has no name
        if (!lax && lit.some(([q, l]) => near(bx, l) || near(q, lc))) continue;
        show = true; k = a; X = X0 + ox; Y = Y0 + oy; placed.push(bx); lit.push([bx, lc]); named.add(p); break;
      }
      // a city whose name found no place is its light alone (style.css .lbl-off). The link check reads that light as the whole link, so it takes
      // the nearest spot within 16 px that is clear of every pin placed before it, by the same rule as a name (24 px apart in a row, or 4 px of air)
      // in a chapter's view a city of another valley whose name found no place is not drawn (a city at the panel's edge in the a valley view): no light stands without its name there
      if (drop && !show && ch >= 0 && p.ch !== ch) lightIn = false;
      let lb = null;
      if (!show && lightIn) { const hk = half(); for (const [ox, oy] of NUDGE) { const bx = [X0 + ox - hk, Y0 + oy - hk, X0 + ox + hk, Y0 + oy + hk]; if (placed.some((q) => !clear(bx, q, 4)) || lit.some((q) => !clear(bx, q[1], 0))) continue; lb = bx; X = X0 + ox; Y = Y0 + oy; placed.push(bx); break; } }
      // with no such spot the light stands at its own point only when no other light is in its row there (the link check's rule); else it is not drawn
      if (!ph && !show && lightIn && !lb) { const hk = half(), bx = [X0 - hk, Y0 - hk, X0 + hk, Y0 + hk]; if (!lit.some((q) => !clear(bx, q[1], 0)) && !lights.some((q) => !clear(bx, q, 0))) lb = bx; }
      if (ph && !show && !lb) lightIn = false;   // phones: a light that would stand on another city's name is not drawn
      // a light with no name also keeps out of the row of every named city's light (a city stood 11 px beside a city's light on a 664 px panel);
      // a light that is not drawn still counts as a city with no name for the second pass
      if (!show && lightIn) { miss.push(p); if (lb) lights.push(lb); else lightIn = false; }
      const tf = pk ? `translate3d(${pk.g.box[0].toFixed(1)}px, ${pk.g.box[1].toFixed(1)}px, 0)` : `translate3d(${X.toFixed(1)}px, ${Y.toFixed(1)}px, 0) translate(${OFF(k)})`;   // a packed pin is its name's box (pins.js pinBox)
      if (tf !== p.tf) { p.tf = tf; p.el.style.transform = tf; }
      if (p.el.classList.contains('lbl-off') === show) p.el.classList.toggle('lbl-off', !show);
      // the name on another side of its light than its own (style.css, phones)
      const side = (c, on) => { if (p.el.classList.contains(c) !== on) p.el.classList.toggle(c, on); };
      side('v-swap', k !== p.a && (k === 'l' || k === 'r')); side('v-up', k !== p.a && k === 't'); side('v-down', k !== p.a && k === 'b');
      // the light at its point inside the pin (--lx, --ly), the strip's shift, and the line from the light to a name that stands away from it
      if (ph) { const c = pk && pk.c, st = pk ? pk.g.lx.toFixed(1) + 'px,' + pk.g.ly.toFixed(1) + 'px' : ''; let ll = 0, la = 0;
        if (c && c.sg) { const ex = Math.max(pk.nb[0], Math.min(pk.nb[2], X0)), ey = Math.max(pk.nb[1], Math.min(pk.nb[3], Y0)); ll = Math.max(0, Math.hypot(ex - X0, ey - Y0) - half() - 4); la = Math.atan2(ey - Y0, ex - X0); }
        const sk = [st, c ? c.hv : 0, ll.toFixed(1), la.toFixed(3)].join('|');
        if (sk !== p.sk) { p.sk = sk; const [lx, ly] = st ? st.split(',') : ['0px', '0px']; p.el.style.setProperty('--lx', lx); p.el.style.setProperty('--ly', ly); p.el.style.setProperty('--hv', (c ? c.hv : 0) + 'px'); p.el.style.setProperty('--ll', ll.toFixed(1) + 'px'); p.el.style.setProperty('--la', la.toFixed(3) + 'rad'); } }
      const vis = lightIn ? '' : 'hidden'; if (p.el.style.visibility !== vis) p.el.style.visibility = vis;
      p.X = X; p.Y = Y; p.k = k; p.in = lightIn;
    }
    return miss; };
    // wider screens: a name with no place (a city between a city and a city) is placed first in a second pass, and the names that
    // stood in its way give way by the same rules; the pass with the fewest unnamed lights stays (the first one when none is better)
    let miss = run(order);
    if (!ph && miss.length) { let ord = order, best = order, n = miss.length; for (let t = 0; t < 3 && miss.length; t++) { ord = [...miss, ...ord.filter((q) => !miss.includes(q))]; miss = run(ord); if (miss.length < n) { n = miss.length; best = ord; } } if (best !== ord) miss = run(best); order.splice(0, order.length, ...best); }
    if (ch >= 0 && miss.some((p) => p.ch !== ch)) { drop = true; run(order); }
    // the named elements: each gives way to every city (name and light) and to the names before it (src/pins.js)
    if (snames.length) {
      const at = packNames(snames.map((n) => ({ x: dx + s * n.u * IW, y: dy + s * n.v * IH, w: n.w, h: n.h, peak: n.peak })), placed.concat(lights), w, h, [ft + 1, inR, fb + 1, inL]);
      snames.forEach((n, i) => { const b = at[i], tf = b ? `translate3d(${b[0].toFixed(1)}px, ${b[1].toFixed(1)}px, 0)` : ''; if (tf === n.tf) return; n.tf = tf; if (b) n.el.style.transform = tf; n.el.style.visibility = b ? 'visible' : 'hidden'; });
    }
    // phones (clean-up 2026-11-14, audit H09): every name has a 44 px tall hit band (style.css, a11y fix 6). A pin is placed
    // by transform, so its band lay over the names placed before it and a tap on a city opened a city. Two bands that
    // would overlap now split the space between their names at the middle (--hu upward, --hd downward, 22 px when free).
    if (PHONE.matches && !P) {
      const live = pins.filter((p) => p.in).map((p) => { const b = boxOf(p, p.k || p.a), hw = Math.max((b[2] - b[0]) / 2 + 6, 22), cx = p.X + (b[0] + b[2]) / 2; return { p, x0: cx - hw, x1: cx + hw, y: p.Y + (b[1] + b[3]) / 2 }; });
      for (const a of live) {
        let up = 22, dn = 22;
        for (const q of live) { if (q === a || q.x1 <= a.x0 || q.x0 >= a.x1) continue; const d = q.y - a.y; if (d < 0 && d > -44) up = Math.min(up, -d / 2); else if (d >= 0 && d < 44) dn = Math.min(dn, d / 2); }
        const k = `${up.toFixed(1)}|${dn.toFixed(1)}`;
        if (k !== a.p.hb) { a.p.hb = k; a.p.el.style.setProperty('--hu', `${up.toFixed(1)}px`); a.p.el.style.setProperty('--hd', `${dn.toFixed(1)}px`); }
      }
    }
    layer.classList.add('is-set');
  };
  // eased progress (time-based, the same at 60 and 120 Hz), drawn only while it moves
  let cur = 0, want = 0, last = 0, raf = 0;
  const draw = () => { if (!poses && !compute()) return; place(poseAt(cur), chOf(want)); setChap(chOf(want)); };
  const tick = (t) => {
    raf = 0; const dt = last ? Math.min(.1, (t - last) / 1000) : 1 / 60; last = t;
    cur += (want - cur) * (1 - Math.exp(-dt * 5)); if (Math.abs(want - cur) < .0004) cur = want;
    draw(); if (cur !== want) raf = requestAnimationFrame(tick); else last = 0;
  };
  const go = (p, snap) => { want = p; if (snap || REDUCE) { cur = p; draw(); return; } if (!raf) raf = requestAnimationFrame(tick); };
  const refresh = () => { poses = null; if (compute()) draw(); };
  // the 3D takes the pins (map.js): each name back on its own side, as map.js measures and places it
  vs.addEventListener('valleys:gl', () => pins.forEach((p) => { p.el.classList.remove('v-swap', 'v-up', 'v-down'); p.k = p.a; p.tf = ''; if (p.sk) { p.sk = ''; p.sp.style.transform = ''; } }));
  new ResizeObserver(refresh).observe(panel);  document.fonts?.ready.then(refresh); onLoad(refresh);
  refresh();
  window.__valleys = { fit, poses: () => poses, pose: () => poseAt(cur), progress: () => cur };
  return { vs, go, refresh, chOf };
})();
window.__declutter = () => STILL?.refresh();

/* ---------------- the three valleys: the scroll story (motion, 600 px and up; the 3D lives in map.js) ---------------- */
function valleys() {
  const vs = $('[data-valleys]'); if (!vs || !MOTION || PHONE.matches) return;   // phones: one framed view, no fly
  if (__REVIEW__ && /[?&]fail=valleys\b/.test(location.search)) throw new Error('valleys() forced to fail (?fail=valleys, review check D23)');
  const chs = $$('.v-ch', vs), intro = $('.v-intro', vs);
  const span = { trigger: vs, start: 'top top', end: 'bottom bottom' };
  ScrollTrigger.create({ ...span, onUpdate: (s) => {
    const p = s.progress; vs.__p = p;
    vs.dispatchEvent(new CustomEvent('valleys:progress', { detail: p }));
    STILL?.go(p);
  } });
  // the words cross-fade in the words column: the intro, one chapter per valley, the intro again (transform and opacity)
  const tl = gsap.timeline({ scrollTrigger: { ...span, scrub: .8 } });
  tl.to(intro, { autoAlpha: 0, y: -40, duration: .07, ease: 'power2.in' }, .12);
  const stops = chapterKeys(chs.length);   // the words follow the camera's stops: in just before a chapter's first stop, out at its last
  chs.forEach((c, i) => {
    const a = stops[2 + 2 * i][0] - .03, b = stops[3 + 2 * i][0];
    tl.fromTo(c, { autoAlpha: 0, y: 36 }, { autoAlpha: 1, y: 0, duration: .06, ease: 'power2.out' }, a);
    tl.to(c, { autoAlpha: 0, y: -30, duration: .05, ease: 'power2.in' }, b);
  });
  tl.to(intro, { autoAlpha: 1, y: 0, duration: .05 }, .95);
  tl.set({}, {}, 1);
  onLoad(() => ScrollTrigger.refresh());
}

/*@/m*//* ---------------- listing rail: drag, glide, progress ---------------- */
function rails() {
  $$('[data-rail]').forEach((rl) => {
    const t = $('[data-track]', rl), bar = $('[data-bar]', rl);
    const gap = () => parseFloat(getComputedStyle(t).columnGap) || 24;
    let snapT = 0;
    const snapBack = () => { clearTimeout(snapT); t.style.scrollSnapType = ''; };
    t.addEventListener('scrollend', snapBack);
    const glide = (x) => { t.style.scrollSnapType = 'none'; t.scrollTo({ left: Math.max(0, Math.min(x, t.scrollWidth - t.clientWidth)), behavior: REDUCE ? 'auto' : 'smooth' }); clearTimeout(snapT); snapT = setTimeout(snapBack, 1200); };
    const cardW = () => (t.firstElementChild?.getBoundingClientRect().width || t.clientWidth * .8) + gap();
    $('[data-prev]', rl).addEventListener('click', () => glide(Math.round(t.scrollLeft / cardW() - 1) * cardW()));
    $('[data-next]', rl).addEventListener('click', () => glide(Math.round(t.scrollLeft / cardW() + 1) * cardW()));
    const prog = () => { const vis = t.clientWidth / t.scrollWidth, p = t.scrollLeft / Math.max(1, t.scrollWidth - t.clientWidth); bar.style.transform = `translate3d(${p * (1 - vis) * 100}%, 0, 0) scaleX(${vis})`; };
    t.addEventListener('scroll', prog, { passive: true }); addEventListener('resize', prog); prog();
    if (!FINE) return;
    let down = null, moved = false;
    t.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button) return; down = { x: e.clientX, s: t.scrollLeft, t: performance.now() }; moved = false; });
    addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - down.x; if (Math.abs(dx) > 6 && !moved) { moved = true; t.classList.add('is-drag'); } if (moved) t.scrollLeft = down.s - dx; });
    addEventListener('pointerup', (e) => { if (!down) return; const dx = e.clientX - down.x, v = dx / Math.max(16, performance.now() - down.t); down = null; t.classList.remove('is-drag'); if (moved) glide(Math.round((t.scrollLeft - v * 260) / cardW()) * cardW()); });
    t.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  });
}

/* ---------------- testimonials: one at a time, crossfade + line reveal ---------------- */
// Round 1 D17: autoplay runs only while the band is at least half on screen, never with motion off or reduced, and it has
// a play/pause button (aria-pressed). The counter announces changes only when the visitor moves the quotes.
function quotes() {
  $$('[data-quotes]').forEach((q) => {
    const slides = $$('.q-slide', q), cnt = $('[data-count] b', q), live = $('[data-count]', q), play = $('[data-qplay]', q);
    let i = 0, timer = 0, hover = false, seen = false, paused = false;
    const auto = MOTION && !REDUCE && !PHONE.matches;
    const go = (k, byUser) => {
      live.setAttribute('aria-live', byUser ? 'polite' : 'off');
      i = (k + slides.length) % slides.length;
      slides.forEach((s2, j) => s2.classList.toggle('is-on', j === i));   // round 2b D05: exactly one slide is on
      cnt.textContent = String(i + 1).padStart(2, '0');
    };
    slides.forEach((s2, j) => s2.classList.toggle('is-on', j === 0));
    const arm = () => { clearTimeout(timer); if (auto && seen && !paused) timer = setTimeout(() => { if (!hover && document.visibilityState === 'visible') go(i + 1, false); arm(); }, 9000); };
    $('[data-prev]', q).addEventListener('click', () => { go(i - 1, true); arm(); });
    $('[data-next]', q).addEventListener('click', () => { go(i + 1, true); arm(); });
    if (play && auto) {
      play.hidden = false;
      play.addEventListener('click', () => { paused = !paused; play.setAttribute('aria-pressed', String(paused)); play.setAttribute('aria-label', paused ? 'Play the testimonials' : 'Pause the testimonials'); arm(); });
    }
    // v5: a swipe or a drag across the quote moves it too (from 600 px; phones scroll their row natively), and the arrow
    // keys when the quotes have focus
    const track = $('.q-track', q); let sx = null;
    track.addEventListener('pointerdown', (e) => { if (PHONE.matches || e.button) return; sx = e.clientX; });
    track.addEventListener('pointerup', (e) => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 48) { go(i + (dx < 0 ? 1 : -1), true); arm(); } });
    track.addEventListener('pointercancel', () => { sx = null; });
    track.addEventListener('keydown', (e) => { if (PHONE.matches || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return; e.preventDefault(); go(i + (e.key === 'ArrowRight' ? 1 : -1), true); arm(); });
    q.addEventListener('mouseenter', () => { hover = true; }); q.addEventListener('mouseleave', () => { hover = false; });
    q.addEventListener('focusin', () => { hover = true; }); q.addEventListener('focusout', () => { hover = false; });
    if (auto && 'IntersectionObserver' in window) new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) arm(); else clearTimeout(timer); }, { threshold: .5 }).observe(q.closest('.words') || q);
  });
}

/* ---------------- credentials strip: a continuous drift (v5, owner) ---------------- */
// The list is doubled once (the copy is aria-hidden) and the pair moves left by transform only, wrapping at one list's
// width, so it never jumps. It pauses while hovered or focused, off screen, or while the tab is hidden; a drag (mouse) or
// a swipe (touch) moves it by hand and the drift carries on from there. Motion off or reduced: no copy, no drift; CSS
// shows a still, centred row that scrolls sideways.
function marquee() {
  $$('[data-marquee]').forEach((box) => {
    const list = $('ul', box); if (!list) return;
    if (!MOTION || REDUCE) return;
    const kids = [...list.children];
    kids.forEach((li) => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); c.classList.add('aw-copy'); list.appendChild(c); });
    box.classList.add('is-run');
    let x = 0, half = 0, last = 0, hover = false, focus = false, seen = false, drag = null, raf = 0, stopped = false;
    // WCAG 2.2.2: the drift starts by itself and runs on, so it carries a pause button (hover/focus alone is not enough on touch)
    const pbtn = document.createElement('button'), plbl = document.createElement('span');
    pbtn.type = 'button'; pbtn.className = 'hero-pause aw-pause'; pbtn.setAttribute('aria-pressed', 'false');
    pbtn.innerHTML = '<span class="hp-ico" aria-hidden="true"><i></i><i></i></span>'; plbl.className = 'hp-t'; plbl.textContent = 'Pause credentials'; pbtn.appendChild(plbl);
    box.insertAdjacentElement('afterend', pbtn);
    pbtn.addEventListener('click', () => { stopped = !stopped; pbtn.setAttribute('aria-pressed', String(stopped)); plbl.textContent = stopped ? 'Play credentials' : 'Pause credentials'; if (!stopped) last = 0; });
    const measure = () => { half = list.scrollWidth / 2; };
    const put = () => { if (half) { x %= half; if (x > 0) x -= half; } list.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`; };
    const speed = () => (innerWidth < 600 ? 26 : 34);   // px per second: a slow drift, like the film
    const tick = (t) => {
      raf = 0; const dt = last ? Math.min(.05, (t - last) / 1000) : 0; last = t;
      if (!drag && !hover && !focus && !stopped) { x -= speed() * dt; put(); }
      if (seen && document.visibilityState === 'visible') raf = requestAnimationFrame(tick); else last = 0;
    };
    const run = () => { if (!raf && seen) { last = 0; raf = requestAnimationFrame(tick); } };
    measure(); put();
    new ResizeObserver(() => { measure(); put(); }).observe(list);
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { list.style.willChange = 'transform'; run(); } else list.style.willChange = ''; }).observe(box);
    document.addEventListener('visibilitychange', run);
    box.addEventListener('mouseenter', () => { hover = true; }); box.addEventListener('mouseleave', () => { hover = false; });
    box.addEventListener('focusin', () => { focus = true; }); box.addEventListener('focusout', () => { focus = false; });
    // drag or swipe: horizontal moves are ours, vertical ones stay the page's (touch-action: pan-y in CSS)
    box.addEventListener('pointerdown', (e) => { if (e.button) return; drag = { x0: e.clientX, s: x, id: e.pointerId }; box.classList.add('is-drag'); });
    box.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x0; if (e.pointerType === 'mouse' && Math.abs(dx) > 4 && !box.hasPointerCapture(e.pointerId)) box.setPointerCapture(e.pointerId); /* touch has implicit capture */ x = drag.s + dx; put(); });
    const end = (e) => { if (!drag || (e && e.pointerId !== drag.id)) return; drag = null; box.classList.remove('is-drag'); last = 0; };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    // keyboard: the strip is a focusable region; arrows move it by one badge
    box.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = kids[0].getBoundingClientRect().width + (parseFloat(getComputedStyle(list).columnGap) || 0); x += e.key === 'ArrowLeft' ? w : -w; put(); });
  });
}

/* ---------------- guide step tracking ---------------- */
function guideNav() {
  const links = $$('.guide-nav a[href^="#step-"], .grail a[href^="#step-"]'); if (!links.length) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((a) => a.classList.toggle('is-on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-40% 0px -55% 0px' });
  const targets = [...new Set(links.map((a) => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean))];
  targets.forEach((el) => io.observe(el));
  const rail = $('[data-grail]'); if (!rail || !targets.length) return;
  const first = targets[0], last = targets[targets.length - 1];
  const sync = () => { const a = first.getBoundingClientRect().top, b = last.getBoundingClientRect().bottom; rail.classList.toggle('is-on', a < innerHeight * .6 && b > innerHeight * .4); };
  addEventListener('scroll', sync, { passive: true }); addEventListener('resize', sync); sync();
}

/* ---------------- property gallery lightbox ---------------- */
function lightbox() {
  const lb = $('[data-lightbox]'), pj = $('[data-photos]'); if (!lb || !pj) return;
  const photos = JSON.parse(pj.textContent), slot = $('[data-lb-slot]', lb), cnt = $('[data-lb-count]', lb), cap = $('[data-lb-cap]', lb);
  let cur = 0, opener = null, ticket = 0;
  // round 1 D23: the next photo is decoded before it replaces the one on screen, so next / previous never shows an empty frame
  const show = (k) => {
    cur = (k + photos.length) % photos.length; const t = ++ticket, ph = photos[cur];
    cap.textContent = ph.alt; const nt = $('[data-lb-note]', lb); if (nt) { nt.textContent = ph.note || ''; nt.hidden = !ph.note; } cnt.textContent = String(cur + 1).padStart(2, '0') + ' / ' + String(photos.length).padStart(2, '0');
    const img = new Image(); img.src = ph.src; img.alt = ph.alt;
    (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => {
      if (t !== ticket) return;
      slot.replaceChildren(img);
      if (MOTION) gsap.fromTo(img, { opacity: 0, scale: 1.03 }, { opacity: 1, scale: 1, duration: .7, ease: 'expo.out' });
    });
  };
  $$('[data-open]').forEach((b) => b.addEventListener('click', () => { opener = b; show(+b.getAttribute('data-open')); lenis?.stop(); if (lb.showModal) lb.showModal(); else lb.setAttribute('open', ''); }));
  $('[data-lb-prev]', lb).addEventListener('click', () => show(cur - 1));
  $('[data-lb-next]', lb).addEventListener('click', () => show(cur + 1));
  $('[data-lb-close]', lb).addEventListener('click', () => lb.close());
  lb.addEventListener('close', () => { lenis?.start(); opener?.focus(); });
  lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(cur - 1); if (e.key === 'ArrowRight') show(cur + 1); });
  let x0 = null; lb.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1)); x0 = null; });
}

/* ---------------- listing filters ---------------- */
/* ---------------- "Show more" paging (listings 9, journal 12): client-side, no reload; without JS all is visible ---- */
// A pager holds one or more [data-results] grids; items that pass the current filter are numbered across the grids in
// order and those past the page are marked .is-paged (display: none only under html.js). A filter shows every match.
function pager(box) {
  const size = +box.dataset.size || 9, wrap = $('[data-more-wrap]', box), btn = $('[data-more]', box), n = $('[data-more-n]', box);
  let limit = size, all = false;
  const items = () => $$('[data-results] > *', box);
  const render = () => {
    const ok = items().filter((c) => !c.hidden); let i = 0;
    ok.forEach((c) => { c.classList.toggle('is-paged', !all && i++ >= limit); });
    // round 2b D25: the journal's asymmetric pattern follows the cards that are visible (data-pos 0-5, repeating)
    $$('[data-results].jrnl', box).forEach((g) => { [...g.children].filter((c) => !c.hidden).forEach((c, k) => c.setAttribute('data-pos', String(k % 6))); });
    const left = all ? 0 : Math.max(0, ok.length - limit);
    wrap.hidden = !left; if (n) n.textContent = left ? `${left} more` : '';
    $$('[data-group]', box).forEach((g) => { g.hidden = !$$('[data-results] > *', g).some((c) => !c.hidden && !c.classList.contains('is-paged')); });
  };
  btn?.addEventListener('click', () => {
    const before = items().filter((c) => !c.hidden && !c.classList.contains('is-paged')).length;
    limit += size; render();
    const first = items().filter((c) => !c.hidden && !c.classList.contains('is-paged'))[before];
    const fresh = items().filter((c) => !c.hidden && !c.classList.contains('is-paged')).slice(before);
    if (MOTION) gsap.fromTo(fresh, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: .8, ease: 'expo.out', stagger: .04, overwrite: true });
    first?.querySelector('a')?.focus({ preventScroll: true });
    ScrollTrigger.refresh();
  });
  box.__pager = { render, showAll: (v) => { all = v; if (!v) limit = size; render(); } };
  render();
}
function pagers() { $$('[data-pager]').forEach(pager); }

/* ---------------- listing filters (two groups: active and coming soon, recent sales) ---------------- */
function filters() {
  const f = $('[data-filters]'); if (!f) return;
  const box = $('[data-pager]'), grids = $$('[data-results]', box), cards = $$('.lcard', box), out = $('[data-fcount]'), empty = $('[data-empty]');
  const order = new Map(cards.map((c, i) => [c, i]));
  const apply = () => {
    const st = f.status.value, city = f.city.value, pr = f.price.value ? f.price.value.split('-').map(Number) : null, beds = +f.beds.value || 0, sort = f.sort.value; let shown = 0;
    cards.forEach((c) => { const ok = (!st || c.dataset.status === st) && (!city || c.dataset.city === city) && (!pr || (+c.dataset.price >= pr[0] && +c.dataset.price < pr[1])) && (+c.dataset.beds >= beds); c.hidden = !ok; if (ok) shown++; });
    grids.forEach((g) => [...g.children].sort((a, b) => sort === 'price-desc' ? b.dataset.price - a.dataset.price : sort === 'price-asc' ? a.dataset.price - b.dataset.price : order.get(a) - order.get(b)).forEach((c) => g.appendChild(c)));
    out.textContent = 'Showing ' + shown + ' of ' + cards.length; empty.hidden = shown > 0;
    box.__pager?.showAll(!!(st || city || pr || beds));   // a filter shows every match; no filter goes back to pages
    const vis = cards.filter((c) => !c.hidden && !c.classList.contains('is-paged'));
    gsap.fromTo(vis, { opacity: 0, y: MOTION ? 24 : 0 }, { opacity: 1, y: 0, duration: MOTION ? .7 : 0, ease: 'expo.out', stagger: MOTION ? Math.min(.04, .32 / Math.max(1, vis.length)) : 0, overwrite: true });
    ScrollTrigger.refresh();
  };
  f.addEventListener('change', apply);
  $('[data-reset]').addEventListener('click', () => { f.reset(); apply(); });
  // phones: the filters wait behind "Filter and sort" (the details element is open without JS and on wider screens)
  const d = $('[data-fdrawer]');
  if (d) { const fit = () => { d.open = !PHONE.matches; }; fit(); PHONE.addEventListener?.('change', fit); }
}

/* ---------------- blog city chips ---------------- */
function chips() {
  const c = $('[data-chips]'); if (!c) return;
  const posts = $$('[data-posts] .pcard'), box = $('[data-posts]').closest('[data-pager]');
  const q = new URLSearchParams(location.search).get('city');
  // C (F127): ?city= that matches no chip says so and points to that city's guide
  if (q && /^[a-z-]+$/.test(q)) setTimeout(() => { const b = $(`[data-chip="${q}"]`, c); if (b) return b.click(); const g = c.dataset.cities ? JSON.parse(c.dataset.cities)[q] : ''; const st = $('[data-chip-none]'); if (g && st) { st.hidden = false; st.innerHTML = ''; st.append(`No ${g} articles yet. `); const a = document.createElement('a'); a.className = 'tlink'; a.href = '../neighborhoods/' + q + '/'; a.textContent = `Read the ${g} guide`; st.append(a); } });
  c.addEventListener('click', (e) => {
    const b = e.target.closest('[data-chip]'); if (!b) return;
    $$('[data-chip]', c).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const k = b.getAttribute('data-chip'); posts.forEach((p) => { p.hidden = !!k && p.dataset.city !== k; });
    history.replaceState(null, '', k ? '?city=' + k : location.pathname);   // C (F127): the filter is in the address
    const none = $('[data-chip-none]'); if (none) none.hidden = true;
    box?.__pager?.showAll(!!k);
    const n = posts.filter((p) => !p.hidden).length, st = $('[data-chip-status]');
    if (st) st.textContent = k ? `Showing ${n} ${n === 1 ? 'article' : 'articles'} in ${b.textContent}` : `Showing all ${n} articles`;
    // the same fade-and-rise stagger as the listing filters (round 1 D23)
    const vis = posts.filter((p) => !p.hidden && !p.classList.contains('is-paged'));
    gsap.fromTo(vis, { opacity: 0, y: MOTION ? 24 : 0 }, { opacity: 1, y: 0, duration: MOTION ? .7 : 0, ease: 'expo.out', stagger: MOTION ? Math.min(.04, .32 / Math.max(1, vis.length)) : 0, overwrite: true });
    ScrollTrigger.refresh();
  });
}

/* ---------------- testimonial cards on phones: long quotes fold to nine lines with "Read all" ---------------- */
function quoteCards() {
  const cards = $$('.tlist .tcard'); if (!cards.length) return;
  const fit = () => cards.forEach((c) => {
    const p = $('blockquote p', c); let b = $('.t-more', c);
    if (!PHONE.matches) { b?.remove(); c.classList.remove('is-open'); return; }
    if (b || c.classList.contains('is-open') || p.scrollHeight <= p.clientHeight + 2) return;
    b = document.createElement('button'); b.type = 'button'; b.className = 't-more'; b.textContent = 'Read all'; b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => { const o = c.classList.toggle('is-open'); b.textContent = o ? 'Show less' : 'Read all'; b.setAttribute('aria-expanded', String(o)); });
    $('blockquote', c).after(b);
  });
  fit(); PHONE.addEventListener?.('change', fit);
}

/*@m film*//* ---------------- the profile film: a designed play button over the poster (native controls after play) ---------------- */
function films() {
  $$('[data-vid]').forEach((w) => {
    const v = $('video', w); if (!v) return;
    v.controls = false;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vid-play'; b.setAttribute('aria-label', 'Play the film');
    b.innerHTML = '<span><svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true"><path d="M2 2l16 9-16 9z" fill="currentColor"/></svg></span>';
    w.appendChild(b);
    // the play overlay fades out (.3 s, opacity) before the native controls appear (round 1 D29)
    b.addEventListener('click', () => {
      v.play().catch(() => {}); b.disabled = true;
      const end = () => { b.remove(); v.controls = true; v.focus({ preventScroll: true }); };
      if (MOTION) gsap.to(b, { opacity: 0, duration: .3, ease: 'power1.out', onComplete: end }); else end();
    });
  });
}

/*@/m*//* ---------------- forms: steps and the "does not send" message ---------------- */
function forms() {
  // SEC-010: no inline onsubmit attribute (a strict CSP forbids it); a sample form (preview) sends nothing; a lead form
  // (launch build, data-lead="<flow>") sends one JSON lead to the site's own /api/lead (go-live 2026-11-12)
  $$('form').forEach((form) => form.addEventListener('submit', (e) => e.preventDefault()));
  $$('form[data-sample], form[data-lead]').forEach((form) => {
    const steps = $$('[data-step]', form), marks = $$('.stepper li', form);
    let go = null;
    if (steps.length) {
      let at = 0;
      go = (k) => { const dir = k >= at ? 1 : -1; at = k; steps.forEach((s, i) => { s.hidden = i !== k; }); marks.forEach((m, i) => m.classList.toggle('on', i <= k)); if (MOTION) gsap.from(steps[k], { opacity: 0, x: 30 * dir, duration: .7, ease: 'expo.out' }); $('input, select, textarea', steps[k])?.focus(); };
      steps.forEach((s, i) => { s.hidden = i !== 0; });
      // C (F32): "Next" checks the step's required fields first; an empty one is named and gets the focus
      const need = (s) => { const req = $$('[required]', s); req.forEach((i) => i.removeAttribute('aria-invalid')); const miss = req.find((i) => !i.value.trim()); if (!miss) return true;
        miss.setAttribute('aria-invalid', 'true'); const out = $('[data-status]', form), msg = miss.name === 'city' ? 'Please add the home’s city.' : 'Please add the home’s address.';
        if (out) { out.hidden = false; out.textContent = msg; out.className = 'form-status is-err'; } else toast(msg);
        miss.focus(); return false; };
      $$('[data-next]', form).forEach((b) => b.addEventListener('click', () => { const s = b.closest('[data-step]'); if (!need(s)) return; const out = $('[data-status]', form); if (out && /is-err/.test(out.className)) { out.hidden = true; out.textContent = ''; } go(steps.indexOf(s) + 1); }));
      $$('[data-back]', form).forEach((b) => b.addEventListener('click', () => go(steps.indexOf(b.closest('[data-step]')) - 1)));
    }
    // round 2b D15: a small fixed sample toast outside the form for about 3 s; nothing is sent (no request is made)
    if (form.hasAttribute('data-sample')) $$('[data-send]', form).forEach((b) => b.addEventListener('click', () => toast('Preview only: nothing was sent.')));
    else $$('[data-send]', form).forEach((b) => b.addEventListener('click', () => sendLead(form, b, steps, go)));
  });
}

// One lead from one form (the shape the Pages Function and the Apps Script expect: lead/). Checks first: a name,
// an email or a phone, the address where the request is about a home, and the consent tick; a missing one is named in the
// form's status line and its field gets the focus (on its own step). One key per form fill, so a retry or a double click
// never makes a second row. Answers: {sent:true} thanks the visitor and clears the form; {preview:true} says nothing was
// sent; anything else keeps what was typed and says to call.
const WHEN = { 3: 'within-3-months', 12: '3-to-12-months', 0: 'just-planning' };
async function sendLead(form, btn, steps, go) {
  const flow = form.getAttribute('data-lead'), el = (n) => form.elements[n], val = (n) => String(el(n)?.value || '').trim();
  const out = $('[data-status]', form);
  const say = (msg, kind) => { if (!out) { toast(msg); return; } out.hidden = false; out.textContent = msg; out.className = 'form-status' + (kind ? ' is-' + kind : ''); };
  const name = val('name'), email = val('email'), phone = val('phone');
  const need = [];
  if (!name) need.push(['name', 'your name']);
  if (!email && !phone) need.push([el('email') ? 'email' : 'phone', 'an email or a phone number']);
  else if (email && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(email)) need.push(['email', 'a valid email']);
  if (phone && (!/^[+()\-.\s\d]+$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15)) need.push(['phone', 'a valid phone number']);
  if ((flow === 'home-value' || flow === 'cash-offer') && !val('address')) need.push(['address', 'the home’s address']);
  if (el('consent') && !el('consent').checked) need.push(['consent', 'the consent tick']);
  if (need.length) {
    say('Please add ' + need.map((n) => n[1]).join(', ') + '.', 'err');
    const f = el(need[0][0]), at = f ? steps.indexOf(f.closest('[data-step]')) : -1;
    if (go && at >= 0 && steps[at].hidden) go(at);
    f?.focus({ preventScroll: false });
    return;
  }
  const answers = {};
  const put = (k, v) => { if (v !== '' && v != null) answers[k] = v; };
  if (flow === 'home-value') { put('address', val('address')); put('unit', val('unit')); put('city', val('city')); put('beds', val('beds')); put('baths', val('baths')); put('sqft', val('sqft')); const w = form.querySelector('input[name="when"]:checked'); if (w) put('sellTimeframe', WHEN[w.value] || ''); }
  else if (flow === 'cash-offer') put('address', val('address'));
  else if (flow === 'showing') { put('listing', form.getAttribute('data-listing') || ''); put('listingUrl', form.getAttribute('data-listing-url') || ''); const t = form.querySelector('input[name="type"]:checked'); if (t) put('tourType', t.value); put('day', val('day')); put('time', val('time')); }
  // any other flow (contact, buyer, city): interest and message, then every field the form marks data-answer under its
  // own name (the buyer's area, budget and timing; a city page's city). A form that marks none sends what it always did.
  else { put('interest', val('interest')); put('message', val('message')); $$('[data-answer]', form).forEach((f) => { if (f.name) put(f.name, String(f.value || '').trim()); }); }
  const words = $('[data-consent-text]', form) || $('.consent', form);
  if (!form.__key) form.__key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
  const lead = { form: flow, flow, page: location.pathname, ...visit(), cta: btn.textContent.trim(), name, email, phone, answers, consentText: words ? words.textContent.replace(/\s+/g, ' ').trim() : '', marketingConsent: { given: false, text: '' }, hp: val('hp'), idempotencyKey: form.__key };
  btn.disabled = true; say('Sending…', '');
  const tok = window.__$$pfxRobot ? await window.__$$pfxRobot(form)().catch(() => '') : '';   // 
  lead.turnstile = tok;
  // a lead is never lost: no token while the robot check is on -> it is still posted, flagged; the
  // Function stores and alerts it marked "robot check missing"
  if (!tok && window.__$$pfxRobot && window.__$$pfxRobot.on) lead.robotMissing = true;
  let res = null;
  // C50: a request that gets no answer in 15 s is dropped, the button comes back and the visitor is told to try again; form.__key
  // stays, so the retry carries the same idempotencyKey and never makes a second row
  const ac = new AbortController(), cut = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead), signal: ac.signal });
    res = await r.json().catch(() => null);
  } catch (e) { res = e && e.name === 'AbortError' ? { code: 'busy' } : null; } finally { clearTimeout(cut); }
  btn.disabled = false;
  if (res && res.sent === true) {
    say('Thank you, ' + name.split(' ')[0] + __TEXT__.app.r.s01, 'ok');
    form.reset(); form.__key = null;
  } else if (res && res.preview === true) say('Preview: nothing was sent.', '');
  // a refusal the visitor can fix is named (the Apps Script's reason code, passed on by the Function); anything else: call
  else if (res && res.code === 'validation') say('Not sent. Please check your name, email and phone, then send again.', 'err');
  else if (res && res.code === 'sensitive') say('Not sent. Please remove card numbers, Social Security numbers or other sensitive details, then send again.', 'err');
  else if (res && (res.code === 'rate' || res.code === 'busy')) say('Not sent: many requests are arriving right now. Please try again in a moment.', 'err');
  else say(form.getAttribute('data-fail') || 'Not sent. Please try again.', 'err');
}

let toastT = 0;
function toast(msg) {
  let t = $('.$$pfx-toast'); if (!t) { t = document.createElement('p'); t.className = '$$pfx-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
  t.textContent = msg; void t.offsetWidth; t.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), 3000);
}

/*@m calculator*//* ---------------- mortgage calculator ---------------- */
function calc() {
  const c = $('[data-calc]'); if (!c) return;
  const q = new URLSearchParams(location.search);
  // C (F50): a decimal comma ("6,5") is read as a decimal point in the percent fields
  const PCT = ['down', 'rate', 'tax'];
  const num = (n) => { let s = String(c.querySelector('[name=' + n + ']').value); if (PCT.includes(n)) s = s.replace(/,(\d{1,3})$/, '.$1'); const v = parseFloat(s.replace(/[^\d.]/g, '')); return isNaN(v) ? 0 : v; };
  if (q.get('price') && /^\d{4,9}$/.test(q.get('price'))) c.querySelector('[name=price]').value = q.get('price');
  // C (F52): every field can come from the link (?price=&down=&rate=&term=&tax=&ins=&hoa=)
  for (const k of ['down', 'rate', 'tax', 'ins', 'hoa']) { const v = q.get(k); if (v && /^\d{1,7}(\.\d{1,3})?$/.test(v)) c.querySelector('[name=' + k + ']').value = k === 'ins' || k === 'hoa' ? (+v).toLocaleString('en-US') : v; }
  if (/^(10|15|20|25|30)$/.test(q.get('term') || '')) c.querySelector('[name=term]').value = q.get('term');
  const fmt = (v) => '$' + Math.round(v).toLocaleString('en-US');
  const set = (k, v) => { $$('[data-out=' + k + ']', c).forEach((o) => { o.textContent = k === 'hoa' && !Math.round(v) ? 'None' : fmt(v); }); };   // no HOA dues reads "None" (same word the page is built with)
  // money fields read "1,000,000" (the $ sits in front of the field); commas come back when the field is left
  $$('[data-money]', c).forEach((i) => i.addEventListener('blur', () => { const v = num(i.name); i.value = v ? Math.round(v).toLocaleString('en-US') : '0'; }));
  if (q.get('price') && /^\d{4,9}$/.test(q.get('price'))) c.querySelector('[name=price]').value = (+q.get('price')).toLocaleString('en-US');
  c.querySelector('form')?.addEventListener('reset', () => setTimeout(run));
  const run = () => {
    const price = num('price'), down = Math.min(num('down'), 100), r0 = num('rate'), rate = Math.min(r0, 20) / 1200, n = (+c.querySelector('[name=term]').value) * 12;
    const hint = $('[data-rate-hint]', c); if (hint) hint.hidden = r0 <= 20;   // C (F50): the rate is held to 0-20%
    const loan = price * (1 - down / 100), pi = rate ? loan * rate / (1 - Math.pow(1 + rate, -n)) : loan / n;
    const pmi = down < 20 ? loan * 0.005 / 12 : 0;   // C (F51): an example 0.5% a year below 20% down
    const tax = price * num('tax') / 1200, ins = num('ins') / 12, hoa = num('hoa'), total = pi + tax + ins + hoa + pmi;
    set('total', total); set('pi', pi); set('tax', tax); set('ins', ins); set('hoa', hoa); set('pmi', pmi); set('loan', loan); set('downAmt', price - loan); set('interest', Math.max(0, pi * n - loan));
    const pr = $('[data-pmi]', c); if (pr) pr.hidden = !pmi;
    // go-live 3b: no home price, no estimate (insurance and HOA alone are not a mortgage payment): the total asks for the price
    if (!price) $$('[data-out=total]', c).forEach((o) => { o.textContent = 'Enter a home price'; });
    const a = total ? pi / total * 100 : 0, b = total ? tax / total * 100 : 0, d = total ? ins / total * 100 : 0, m = total ? pmi / total * 100 : 0;
    $('[data-donut]', c).style.background = `conic-gradient(var(--c1) 0 ${a}%, var(--c2) ${a}% ${a + b}%, var(--c3) ${a + b}% ${a + b + d}%, var(--c5) ${a + b + d}% ${a + b + d + m}%, var(--c4) ${a + b + d + m}% 100%)`;
  };
  // C (F52): "Copy link to this estimate" writes the seven fields into the address and copies it
  $('[data-calc-share]', c)?.addEventListener('click', () => {
    const u = new URL(location.href); u.search = ''; u.hash = '';
    for (const k of ['price', 'down', 'rate', 'term', 'tax', 'ins', 'hoa']) u.searchParams.set(k, String(k === 'term' ? c.querySelector('[name=term]').value : num(k)));
    history.replaceState(null, '', u.pathname + u.search);
    const done = () => toast('Link copied: it keeps your numbers.');
    (navigator.clipboard ? navigator.clipboard.writeText(u.href) : Promise.reject()).then(done, () => toast('Copy the address from the bar: it keeps your numbers.'));
  });
  c.addEventListener('input', run); c.addEventListener('change', run); run();
  // phones: the sticky one-line result steps aside once the full result panel is on screen
  const strip = $('.calc-strip', c), out = $('.calc-out', c);
  if (strip && out && 'IntersectionObserver' in window) new IntersectionObserver(([e]) => strip.classList.toggle('is-off', e.isIntersecting), { threshold: .15 }).observe(out);
}
/*@/m*/
/* ---------------- Leaflet maps (local OpenStreetMap tiles) ---------------- */
// Round 1 D06: under 600 px no Leaflet map is created (the page shows its chip list, address card or city card instead);
// a window that grows past 600 px creates its maps then.
// Clean-up 2026-11-14: the library is not in the page any more. A phone never draws such a map, so it never downloads it
// (it was 147 KB of script and a style sheet in the head on every city page); a window of 600 px or more fetches the two
// files from the site's own folder (body[data-leaflet], lib.mjs LEAFLET) and draws the maps when both are in. The style
// sheet goes in ahead of the site's own, as it stood in the head, so the site's rules for the map still win.
function maps() {
  let made = false, asked = false;
  const base = document.body.getAttribute('data-leaflet');
  if (!base || !$('[data-map]')) return;
  const load = () => {
    if (asked) return; asked = true;
    let left = 2; const one = () => { if (--left === 0) init(); };
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = base + 'leaflet.min.css'; l.onload = one; l.onerror = one;
    document.head.insertBefore(l, $('link[rel="stylesheet"]', document.head));
    const s = document.createElement('script'); s.src = base + 'leaflet.min.js'; s.onload = one;
    // C51: a library that does not load is logged and the map regions say so, as the 3D loader does for map.js
    s.onerror = () => { console.info('$$pfx: leaflet failed'); $$('[data-map]').forEach((el) => { if (el.childNodes.length) return; const p = document.createElement('p'); p.className = 'map-note'; p.textContent = 'The map did not load. Please reload the page to try again.'; el.appendChild(p); }); };
    document.head.appendChild(s);
  };
  const init = () => {
    if (made) return;
    if (PHONE.matches) { PHONE.addEventListener?.('change', init, { once: true }); return; }
    if (!window.L) { load(); return; }
    made = true;
    $$('[data-map]').forEach((el) => {
      const cfg = JSON.parse(el.getAttribute('data-map')), t = cfg.tiles, n = Math.pow(2, t.z);
      const lng = (x) => x / n * 360 - 180, lat = (y) => { const k = Math.PI * (1 - 2 * y / n); return Math.atan(.5 * (Math.exp(k) - Math.exp(-k))) * 180 / Math.PI; };
      const bounds = L.latLngBounds([lat(t.y1 + 1), lng(t.x0)], [lat(t.y0), lng(t.x1 + 1)]);
      const map = L.map(el, { center: cfg.center, zoom: cfg.zoom, minZoom: t.z, maxZoom: t.z, zoomControl: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, dragging: cfg.drag, maxBounds: bounds, maxBoundsViscosity: 1 });
      L.tileLayer(el.getAttribute('data-tiles') + '{z}/{x}/{y}.png', { bounds, minZoom: t.z, maxZoom: t.z, attribution: 'Relief: USGS 3DEP and SRTM elevation (AWS Terrain Tiles)' }).addTo(map);
      cfg.points.forEach((p) => {
        const home = p.kind === 'home';
        const m = L.circleMarker([p.lat, p.lng], { radius: home ? 7 : 6, color: '#ffffff', weight: 2, fillColor: home ? '#A88450' : '#0F100E', fillOpacity: 1 }).addTo(map);
        // Leaflet treats tooltip and popup strings as HTML: escape the data (site check 2026-10-22, SEC-001).
        const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
        const safeHref = p.href && !/^\s*(javascript|data|vbscript):/i.test(p.href) ? p.href : '';
        if (!home) m.bindTooltip(h(p.label), { permanent: true, direction: 'right', className: 'pin-tip', offset: [8, 0] });
        m.bindPopup('<strong>' + h(p.label) + '</strong>' + (p.sub ? '<br>' + h(p.sub) : '') + (safeHref ? '<br><a href="' + h(safeHref) + '">Open</a>' : ''));
      });
      // the key of the pins belongs to the map: it is drawn with it (a phone has no map, so no key)
      const key = el.getAttribute('data-key');
      if (key) { const k = document.createElement('p'); k.className = 'map-key'; k.innerHTML = ('<span class="mk mk-home" aria-hidden="true"></span>' + __TEXT__.app.k.s01 + '<span class="mk mk-city" aria-hidden="true"></span>'); k.appendChild(document.createTextNode(key)); el.after(k); }
      setTimeout(() => { map.invalidateSize(); map.setView(cfg.center, cfg.zoom); }, 250);
    });
  };
  if (document.readyState === 'complete') init(); else addEventListener('load', init);
}

/* ---------------- phones: the home bio folds to nine lines (round 1 D30) ---------------- */
function bioFold() {
  $$('[data-clamp]').forEach((box) => {
    let b = null;
    const fit = () => {
      if (!PHONE.matches) { b?.remove(); b = null; box.classList.remove('is-open'); return; }
      if (b || (box.scrollHeight <= box.clientHeight + 2 && ![...box.children].some((c) => getComputedStyle(c).display === 'none'))) return;
      b = document.createElement('button'); b.type = 'button'; b.className = 't-more'; b.textContent = box.dataset.clamp; b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', () => { const o = box.classList.toggle('is-open'); b.textContent = o ? 'Show less' : box.dataset.clamp; b.setAttribute('aria-expanded', String(o)); ScrollTrigger.refresh(); });
      box.after(b);
    };
    fit(); PHONE.addEventListener?.('change', fit); onLoad(fit);
  });
}

/* ---------------- details that fold on phones only (Property details, article FAQs) ---------------- */
function wideOpen() {
  const ds = $$('details[data-wide-open]'); if (!ds.length) return;
  const fit = () => ds.forEach((d) => { d.open = !PHONE.matches; });
  fit(); PHONE.addEventListener?.('change', fit);
}

/* ---------------- the footer wordmark fills its margin box exactly (round 2 D04) ---------------- */
function fitWord() {
  const w = $('.ftr-word'); if (!w) return;
  // clean-up 2026-11-14: with the motion off every element has a .01 ms transition (style.css, .motion-off *), so the size
  // reset below read back as the old one and each fit (font load, page load, every resize) shrank the word by half a percent
  // (the letters too: they inherit the size, and their own lagging size made the second pass shrink the word again)
  [w, ...w.querySelectorAll('span, em')].forEach((e) => e.style.setProperty('transition', 'none', 'important'));
  const fit = () => {
    w.style.fontSize = '';
    const cs = getComputedStyle(w), avail = w.clientWidth;
    const ink = w.scrollWidth; if (!avail || !ink) return;
    w.style.fontSize = (parseFloat(cs.fontSize) * avail / ink * .995) + 'px';
    // second pass: the letters' own box (scrollWidth may round)
    const r = w.getBoundingClientRect(), last = w.lastElementChild.getBoundingClientRect();
    if (last.right > r.right) w.style.fontSize = (parseFloat(w.style.fontSize) * (r.width / (last.right - r.left)) * .995) + 'px';
  };
  fit(); document.fonts?.ready.then(fit); onLoad(fit);
  let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fit, 150); });
}

/*@m terrainMap*//* ---------------- map.js (the 3D valleys), fetched only when the valleys come near (speed fix 3, 2026-10-19) ---------------- */
// The page names the bundle in body[data-map3d]; it is added when the valleys section is within one and a half screens.
// Where map.js would keep the still anyway (static page, phones under 600 px) it is never fetched, and the section says
// why exactly as map.js would. ?capture (stills.mjs) loads it at once.
{
  const src = document.body.dataset.map3d, vs = $('[data-valleys]');
  if (src && vs) {
    let done = false;
    const off = (why) => { vs.dataset.glOff = why; window.__mapOff = why; console.info('[valleys] still map: ' + why); };
    // a map.js that fails to load keeps the designed still, and says so like every other way out
    const load = () => { if (done) return; done = true; const s = document.createElement('script'); s.src = src; s.async = true; s.onerror = () => off('map.js failed to load'); document.body.appendChild(s); };
    if (__REVIEW__ && /[?&]capture=/.test(location.search)) load();
    else if (root.classList.contains('static')) off('motion is off (static page)');
    else if (matchMedia('(max-width: 599px)').matches) off('narrow screen (under 600 px): phone layout');
    else if ('IntersectionObserver' in window) { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '150% 0px' }); io.observe(vs); }
    else load();
  }
}

/*@/m*//* ---------------- boot ---------------- */
// Round 1 D23: each motion part runs on its own (one failing never stops the others), and if any of them failed, or the
// boot never finished, every hidden start state is lifted after 4 s (html.reveal-safe), so no content stays invisible.
const safely = (name, fn) => { try { fn(); return true; } catch (err) { console.warn(`$$pfx: ${name} failed`, err); return false; } };
Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => root.classList.add('fonts'));
[/*@m film*/heroFilm, bgFilms, /*@/m*/rails, quotes, marquee, quoteCards, guideNav, lightbox, pagers, filters, chips, forms, /*@m calculator*/calc, /*@/m*/maps, /*@m film*/films, /*@/m*/bioFold, wideOpen, fitWord].forEach((f) => safely(f.name, f));
let booted = !MOTION;
if (MOTION) {
  // lines are split after the fonts arrive, so the breaks are the real ones; the wait is capped at 800 ms so the first view is never held back longer
  Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]).then(() => {
    const ok = [safely('stacks', stacks), safely('reveals', reveals)/*@m terrainMap*/, safely('valleys', valleys)/*@/m*/];
    /*@m terrainMap*/if (!ok[2]) $('[data-valleys]')?.classList.add('v-fallback');/*@/m*/
    booted = ok.every(Boolean);
    safely('refresh', () => ScrollTrigger.refresh());
  });
  setTimeout(() => { if (!booted) root.classList.add('reveal-safe'); }, 4000);
}
onLoad(() => ScrollTrigger.refresh());
// v5.2: any later change of the page's height (late images, fonts, folds, the calculator, the dwell margins) moves the
// sections below it, so every ScrollTrigger is measured again (debounced); without it, scrubbed parts lower on the page
// (dims, drifts, the valleys story) ran against stale positions
// ScrollTrigger measures where things sit at the moment it refreshes; a CSS-sticky layer that is stuck at that moment would
// lend its stuck position to every trigger inside or after it. While it measures (synchronously, never painted), every
// sticky layer goes back to its place in the flow (html.st-measure), so a refresh gives the same answer at any scroll.
if (MOTION) { ScrollTrigger.addEventListener('refreshInit', () => root.classList.add('st-measure')); ScrollTrigger.addEventListener('refresh', () => root.classList.remove('st-measure')); }
if (MOTION && 'ResizeObserver' in window) { let h0 = 0, rt = 0; new ResizeObserver(() => { const h = document.documentElement.scrollHeight; if (Math.abs(h - h0) < 2) return; h0 = h; clearTimeout(rt); rt = setTimeout(() => ScrollTrigger.refresh(), 250); }).observe(document.body); }
