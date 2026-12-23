// The industries a client can be added under: one per file of the skill's rules/industries folder, read at build time (never a typed list).
// The slugs come from scripts/industry-slugs.mjs (file names only): the files' text, the engine's rules, never reaches the public build.
// The value is the file name without .json (add_client stores it; the engine reads rules/industries/<slug>.json). The label is the slug in plain words.
import slugs from 'virtual:industry-slugs';
import { t } from '../../plan';

/** The engine's file for every trade that has none of its own: offered last, in words a person understands. It is a file, not a kind of business. */
export const GENERAL = 'general';

export function industryOptions(paths: string[]): { value: string; label: string }[] {
  const last = (v: string) => (v === GENERAL ? 1 : 0);
  return paths.map(p => (p.split('/').pop() ?? '').replace(/\.json$/, '')).filter(Boolean).sort((a, b) => last(a) - last(b) || (a < b ? -1 : 1)).map(value => {
    const words = value === GENERAL ? t('DP-1.7-13', 'any other trade') : value.replace(/-/g, ' ');
    return { value, label: words.charAt(0).toUpperCase() + words.slice(1) };
  });
}

export const INDUSTRIES = industryOptions(slugs);
