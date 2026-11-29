// The machine-phrase gate (VE-P6, VE-PL row P6): a page holding a stock phrase of machine writing ("Let's dive in") stops the build.
// The list is lib/machine-phrases.json (phrase and source; 2+ words, never a single word). The audit found 19 of 33 posts opening with one.
//   text      the page's <main> with its forms removed (pageText of family-gate.mjs); one line per block, so a phrase never spans two blocks
//   match     case aside, straight and curly apostrophes the same, whitespace runs as one space, whole words only
//   allow     design.requiredWording ([{ text, reason }]): a phrase inside an allowed text is not counted
// checkPhrases({ html, path, allow }) -> [{ gate, msg }]; msg starts with the path, then the phrase, the count and the first sentence (80 characters).
import { readFileSync } from 'node:fs';
import { pageText } from './family-gate.mjs';

export const PHRASE_GATES = ['machine-phrase'];
const PHRASES = JSON.parse(readFileSync(new URL('./machine-phrases.json', import.meta.url), 'utf8')).map((e) => e.phrase);

const squash = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function checkPhrases({ html, path, allow = [] }) {
  // a newline in the source (a wrapped paragraph) is a space; only a block tag ends a line
  const lines = pageText(html.replace(/\s*\n\s*/g, ' ')).split('\n').map(squash).filter(Boolean);
  const ok = allow.map((e) => squash(String(e.text || ''))).filter(Boolean).sort((a, b) => b.length - a.length);
  const out = [];
  for (const phrase of PHRASES) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}'])${esc(squash(phrase))}(?![\\p{L}\\p{N}'])`, 'giu');
    let n = 0, first = '';
    for (let line of lines) {
      for (const a of ok) line = line.split(a).join(' | ');
      for (const m of line.matchAll(re)) {
        n++;
        if (!first) {
          const sentences = line.split(/(?<=[.!?])\s+/);
          first = sentences.find((s) => s.toLowerCase().includes(m[0].toLowerCase())) || line;
        }
      }
    }
    if (n) out.push({ gate: 'machine-phrase', msg: `${path}: machine phrase "${phrase}" x${n}: "${first.slice(0, 80)}"` });
  }
  return out;
}
