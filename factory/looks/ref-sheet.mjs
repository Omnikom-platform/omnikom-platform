#!/usr/bin/env node
// One command: a reference (an address, or a long page picture at desktop and at phone width) is measured into a design sheet.
//   node factory/looks/ref-sheet.mjs --ref <address> --out <folder> [--beat <file>]
//   node factory/looks/ref-sheet.mjs --desktop <picture> --phone <picture> --out <folder> [--beat <file>]
//   node factory/looks/ref-sheet.mjs --check <design-sheet.json>
// Writes <folder>/design-sheet.json and <folder>/sheet.html (the reference beside what was measured). The beat file is the written read of the
// pictures by a person or a Claude step: "by: <who, date>", then one "- " line per point. The reference's words, photos and logo are never
// copied into the sheet. Exit 0 written or check passed, 1 refused (a gap in the format, or copied words), 2 usage or blocked.
import fs from 'node:fs';
import path from 'node:path';
import { makeSheet, checkSheet, unsureSections, copied, readBeat } from './lib/ref-sheet.mjs';
import { renderHtml } from './lib/ref-html.mjs';

const USAGE = 'usage: ref-sheet.mjs (--ref <http address> | --desktop <picture> --phone <picture>) --out <folder> [--beat <file>] | --check <design-sheet.json>';
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null; };
const stop = (code, message) => { console.error('ref-sheet: ' + message); process.exitCode = code; };

async function fromPictures(files, out) {
  const { measurePicture } = await import('./lib/ref-picture.mjs');
  const views = {}, shots = {};
  for (const [name, width] of [['phone', 390], ['desktop', 1440]]) {
    const copy = path.join(out, 'shot-' + name + '.png');
    if (fs.readFileSync(files[name]).subarray(1, 4).toString('latin1') === 'PNG') fs.copyFileSync(files[name], copy);
    else await (await import('./lib/ref-page.mjs')).toPng(files[name], copy);
    views[name] = measurePicture(copy, width);
    shots[name] = 'shot-' + name + '.png';
  }
  const source = path.basename(files.desktop) + ' and ' + path.basename(files.phone);
  return { views, shots, words: [], kind: 'image', source, readAt: fs.statSync(files.desktop).mtime.toISOString().slice(0, 10) };
}

async function fromAddress(url, out) {
  const { measurePage } = await import('./lib/ref-page.mjs');
  const views = await measurePage(url, out);
  const words = [...views.phone.words, ...views.desktop.words];
  return { views, shots: { phone: 'shot-phone.png', desktop: 'shot-desktop.png' }, words, kind: 'url', source: url, readAt: new Date().toISOString().slice(0, 10) };
}

async function main() {
  if (args.includes('--check')) {
    const file = opt('check');
    if (!file) return stop(2, USAGE);
    const problems = checkSheet(JSON.parse(fs.readFileSync(file, 'utf8')));
    return problems.length ? stop(1, 'refused\n' + problems.join('\n')) : console.log('ref-sheet: the sheet is whole');
  }
  const ref = opt('ref'), out = opt('out'), files = { desktop: opt('desktop'), phone: opt('phone') };
  if (!out || (ref ? !/^https?:\/\//i.test(ref) : !files.desktop || !files.phone)) return stop(2, USAGE);
  let beat = null;
  try { if (opt('beat')) beat = readBeat(fs.readFileSync(opt('beat'), 'utf8')); } catch (e) { return stop(2, e.message); }
  fs.mkdirSync(out, { recursive: true });
  const read = ref ? await fromAddress(ref, out) : await fromPictures(files, out);
  const sheet = makeSheet({ ...read, beat });
  const json = JSON.stringify(sheet, null, 1) + '\n', html = renderHtml(sheet, read.shots);
  const problems = checkSheet(sheet), leaks = copied(read.words, json, html);
  if (leaks.length) problems.push(leaks.length + ' sentence(s) of the reference would be copied into the sheet');
  if (problems.length) return stop(1, 'refused\n' + problems.join('\n'));
  fs.writeFileSync(path.join(out, 'design-sheet.json'), json);
  fs.writeFileSync(path.join(out, 'sheet.html'), html);
  console.log('ref-sheet: ' + (unsureSections(sheet) ?? sheet.pageTypes.home.length + ' sections (' + sheet.pageTypes.home.join(', ') + ')') + ', ' + sheet.notMeasured.length + ' rows not measured -> ' + out);
}

main().catch((e) => stop(2, e.message));
