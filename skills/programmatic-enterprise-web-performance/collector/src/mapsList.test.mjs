import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCard, cardToData, cidFromHref, unwrapWebsite, parseRating, parseCategoryStreet, parseOpenAndPhone, searchUrl } from './mapsList.mjs';

// a card shaped exactly like EXTRACT_JS output; cid value is LeadForge's own live-verified example.
const rawCard = {
  name: 'Intero Real Estate Services',
  href: 'https://www.google.com/maps/place/Intero/data=!4m7!3m6!1s0x808fc0dc576aff5f:0xdc576aff5f40dc49!8m2!3d37.5485!4d-122.0086!16s',
  website: 'https://www.google.com/url?q=https://www.intero.com/&opi=79508299&sa=U&ved=abc&usg=xyz',
  lines: ['Intero Real Estate Services', '4.8(199)', 'Real estate agency · · 123 Main St', 'Open · Closes 5 PM · +1 510-555-1234'],
};

test('cidFromHref hex->decimal matches LeadForge live-verified value', () => {
  assert.equal(cidFromHref(rawCard.href), '15877276656365263945');
  assert.equal(cidFromHref('no cid here'), null);
});
test('unwrapWebsite decodes the google /url redirect', () => {
  assert.equal(unwrapWebsite(rawCard.website), 'https://www.intero.com/');
  assert.equal(unwrapWebsite('https://direct.com/'), 'https://direct.com/');
});
test('parseRating / category+street / open+phone', () => {
  assert.deepEqual(parseRating(rawCard.lines), { rating: '4.8', reviewCount: '199' });
  assert.deepEqual(parseCategoryStreet(rawCard.lines), { category: 'Real estate agency', street: '123 Main St' });
  assert.deepEqual(parseOpenAndPhone(rawCard.lines), { openState: 'Open', phone: '+1 510-555-1234' });
});
test('parseCard assembles the full record', () => {
  const p = parseCard(rawCard);
  assert.equal(p.name, 'Intero Real Estate Services');
  assert.equal(p.cid, '15877276656365263945');
  assert.equal(p.lat, 37.5485); assert.equal(p.lng, -122.0086);
  assert.equal(p.rating, '4.8'); assert.equal(p.reviewCount, '199');
  assert.equal(p.category, 'Real estate agency'); assert.equal(p.street, '123 Main St');
  assert.equal(p.phone, '+1 510-555-1234'); assert.equal(p.website, 'https://www.intero.com/');
});
test('parseCard returns null for a nameless card', () => { assert.equal(parseCard({ name: '', href: '', lines: [] }), null); });
test('cardToData builds address + city/country', () => {
  const d = cardToData(parseCard(rawCard), 'Fremont, CA', 'United States');
  assert.equal(d.address, '123 Main St, Fremont, CA');
  assert.equal(d.city, 'Fremont, CA'); assert.equal(d.cid, '15877276656365263945'); assert.equal(d.listOnly, true);
});
test('searchUrl shapes the maps/search viewport url', () => {
  assert.equal(searchUrl('real estate agent', 37.5485, -121.9886, 14), 'https://www.google.com/maps/search/real+estate+agent/@37.5485,-121.9886,14z?hl=en&gl=us');
});
