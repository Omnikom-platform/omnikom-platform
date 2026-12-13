// CORE-FORM-AREA: on a family member page (one page per place) a form's select that lists the places starts on this page's place.
// Invented client "Marlow Finch Homes". Run: node --test factory/gen/test/core-form-area.test.mjs. Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildFormArea } from './form-area-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = join(HERE, '..', 'core');
const { markAreaOption } = await import(pathToFileURL(join(CORE, 'lib', 'view.mjs')).href);
const { render, loadPartials } = await import(pathToFileURL(join(CORE, 'lib', 'render.mjs')).href);
const partials = loadPartials(join(CORE, 'templates'));

let B;
before(() => { B = buildFormArea(); });
const page = (route) => { const f = join(B.out, route.replace(/^\/|\/$/g, ''), 'index.html'); assert.ok(existsSync(f), route + ' was built'); return readFileSync(f, 'utf8'); };
const selectOf = (html, name) => { const m = new RegExp('<select id="f-[\\w-]+-' + name + '"[^>]*>.*?</select>').exec(html); assert.ok(m, 'select ' + name); return m[0]; };
const form = (fields) => ({ id: 'f1', action: '/api/lead', submit: 'Send', consent: 'c', hidden: [], draftNote: '', fields: fields.map((x) => ({ name: x.name, type: x.type || 'text', label: x.name, required: !!x.required, isSelect: x.type === 'select', isTextarea: x.type === 'textarea', isInput: x.type !== 'select' && x.type !== 'textarea', options: x.options || [] })) });
const htmlOf = (f) => render(partials.form, f, partials, 'form');

test('member pages: the place select starts on the page\'s own place, one option has "selected", the others do not', () => {
  for (const [route, name] of [['/buy/alder-bay/', 'Alder Bay'], ['/buy/port-wren/', 'Port Wren'], ['/buy/quince-hollow/', 'Quince Hollow']]) {
    const s = selectOf(page(route), 'city');
    assert.equal((s.match(/ selected/g) || []).length, 1, route + ': one selected');
    assert.ok(s.includes('<option selected>' + name + '</option>'), route + ': ' + name + ' is selected');
    assert.deepEqual([...s.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]), ['Alder Bay', 'Port Wren', 'Quince Hollow'], route + ': plan order');
  }
});

test('a select with no option equal to the area name, and every non-select field, render as before', () => {
  const html = page('/buy/port-wren/');
  assert.equal(selectOf(html, 'timing'), '<select id="f-contact-timing" name="timing"><option>In 3 months</option><option>In 6 months</option><option>Not sure yet</option></select>');
  assert.ok(html.includes('<input id="f-contact-name" name="name" type="text" required>'));
  assert.ok(html.includes('<textarea id="f-contact-message" name="message" rows="5"></textarea>'));
  const f = form([{ name: 'a', type: 'select', options: ['X', 'Y'] }, { name: 'n' }, { name: 'm', type: 'textarea' }]);
  const h = htmlOf(f);
  assert.equal(markAreaOption(h, f, 'Port Wren'), h, 'no match: byte-equal');
  assert.equal(markAreaOption(h, f, ''), h, 'no area: byte-equal');
});

test('a form on a page that is not a family member is not marked', () => {
  for (const route of ['/contact/', '/buy/']) {
    const html = page(route);
    assert.ok(html.includes('<select id="f-contact-city"'), route + ' has the form');
    assert.ok(!html.includes('<option selected>'), route + ': nothing selected');
  }
  for (const route of ['/', '/sell/', '/about/', '/areas/alder-bay/']) assert.ok(!page(route).includes('<option selected>'), route);
});

test('markAreaOption: trimmed and case-insensitive; only the matching option of the matching select; first of equal options; other options keep order', () => {
  const f = form([{ name: 'n' }, { name: 'c', type: 'select', options: ['Alder Bay', '  port WREN ', 'Quince Hollow', 'Port Wren'] }, { name: 'z', type: 'select', options: ['Port Wren'] }, { name: 'm', type: 'textarea' }]);
  const h = htmlOf(f);
  const out = markAreaOption(h, f, ' port wren');
  assert.equal((out.match(/ selected/g) || []).length, 2, 'one in each select that has the place');
  assert.ok(out.includes('<option>Alder Bay</option><option selected>  port WREN </option><option>Quince Hollow</option><option>Port Wren</option></select>'));
  assert.ok(out.includes('<select id="f-f1-z" name="z"><option selected>Port Wren</option></select>'));
  assert.equal(out.replace(/ selected/g, ''), h, 'the only change is the attribute');
});

test('markAreaOption: an option text with markup characters is matched by its text', () => {
  const f = form([{ name: 'c', type: 'select', options: ['Mill & Dale', 'Quince <Hollow>'] }]);
  const h = htmlOf(f);
  assert.ok(markAreaOption(h, f, 'Mill & Dale').includes('<option selected>Mill &amp; Dale</option><option>Quince &lt;Hollow&gt;</option>'));
  const g = form([{ name: 'c', type: 'select', options: ['Port Wren', 'Port (Wren)+', 'St_ Mary'] }]);
  const gh = htmlOf(g);
  assert.ok(markAreaOption(gh, g, 'Port (Wren)+').includes('<option>Port Wren</option><option selected>Port (Wren)+</option><option>St_ Mary</option>'), 'regex characters in the place name are plain text');
  assert.equal(markAreaOption(gh, g, 'St. Mary'), gh, 'a dot in the place name is not a wildcard');
});
