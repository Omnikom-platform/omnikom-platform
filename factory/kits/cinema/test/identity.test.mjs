// KIT-CINEMA part 3 R1: named identity. The client's email, phone, hours, origin, social links, outside hosts and licence numbers are
// named values under pack.json "identity"; no pack text holds them any more, and the kit reads them by name (a changed value changes the build).
// Needs CINEMA_PACK (else SKIPPED). The build tests change one identity value in a COPY of the pack and build over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACK, readPackJson, packCopy, buildKit, LAUNCH_ENV, readAll } from './pack-copy.mjs';

const SKIP = PACK ? false : 'SKIPPED: set CINEMA_PACK to run the identity proof';
const KEYS = ['email', 'phone', 'hours', 'origin', 'social', 'hosts', 'licence'];

test('pack.json names email, phone, hours, origin, social, hosts and licence numbers under identity', { skip: SKIP }, () => {
  const id = readPackJson().identity || {};
  for (const k of KEYS) assert.ok(id[k] !== undefined, 'identity.' + k + ' is missing');
  assert.match(id.email, /^[^@\s]+@[^@\s]+\.[a-z]+$/i);
  assert.match(id.phone, /^\d{10}$/);
  assert.match(id.origin, /^https:\/\/[^/]+$/);
  for (const s of ['instagram', 'facebook', 'youtube', 'tiktok']) assert.match(id.social[s] || '', /^https:\/\//, 'identity.social.' + s);
  assert.match(id.hosts.mls || '', /^[a-z0-9.-]+$/i, 'identity.hosts.mls');
  assert.match(id.licence.agent || '', /^\d{8}$/, 'identity.licence.agent');
  assert.match(id.licence.broker?.number || '', /^\d{8}$/, 'identity.licence.broker.number');
});

test('no pack text holds a value that is named under identity (one place for each)', { skip: SKIP }, () => {
  const p = readPackJson(), id = p.identity || {}, text = JSON.stringify(p.text);
  const values = [id.email, id.phone, id.origin, ...Object.values(id.social || {}), id.hosts?.mls, id.licence?.agent, id.licence?.broker?.number].filter(Boolean);
  assert.ok(values.length >= 9, 'identity holds only ' + values.length + ' of the named values');
  const dup = values.filter((v) => text.includes(v));
  assert.deepEqual(dup, [], 'these identity values are still typed in pack text');
});

test('the kit reads each identity value by name (default view: one value changed in a copy of the pack)', { skip: SKIP, timeout: 120000 }, () => {
  const patch = { email: 'qa-identity@example.test', phone: '5105550123', hours: 'Tuesday to Thursday, 10 AM to 4 PM', origin: 'https://qa-identity.example.test' };
  const old = readPackJson().identity;
  const dir = packCopy((j) => { Object.assign(j.identity, patch); j.identity.social.instagram = 'https://www.instagram.com/qa-identity'; j.identity.hosts.mls = 'qa-identity.example.test'; });
  const b = buildKit(dir, 'identity');
  assert.equal(b.status, 0, b.log.slice(-1500));
  const files = readAll(b.out), has = (s) => files.filter(([, t]) => t.includes(s)).map(([f]) => f);
  const miss = [];
  for (const [what, s] of [['email', patch.email], ['phone', '(510) 555-0123'], ['phone tel', 'tel:+15105550123'], ['hours', patch.hours], ['origin', patch.origin], ['instagram', 'qa-identity'], ['mls host', 'qa-identity.example.test']]) if (!has(s).length) miss.push(what);
  assert.deepEqual(miss, [], 'the build does not show the changed value of: ' + miss.join(', '));
  const left = [['email', old.email], ['phone', '744-7653'], ['origin', old.origin], ['mls host', old.hosts.mls], ['instagram', old.social.instagram]].filter(([, s]) => has(s).length).map(([w, s]) => w + ' in ' + has(s)[0]);
  assert.deepEqual(left, [], 'an old identity value is still in the output');
});

test('the kit reads the licence numbers by name (launch view)', { skip: SKIP, timeout: 120000 }, () => {
  const old = readPackJson().identity.licence;
  const dir = packCopy((j) => { j.identity.licence.agent = '09999991'; j.identity.licence.broker.number = '09999992'; });
  const b = buildKit(dir, 'identity-lic', LAUNCH_ENV());
  assert.equal(b.status, 0, b.log.slice(-1500));
  const files = readAll(b.out), has = (s) => files.filter(([, t]) => t.includes(s)).map(([f]) => f);
  assert.ok(has('09999991').length && has('09999992').length, 'the changed licence numbers are not in the output');
  assert.deepEqual([old.agent, old.broker.number].filter((s) => has(s).length), [], 'an old licence number is still in the output');
});
