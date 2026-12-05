// The industries a client can be added under: one per file of the skill's rules/industries folder, read at build time (never a typed list).
// The slugs come from scripts/industry-slugs.mjs (file names only): the files' text, the engine's rules, never reaches the public build.
// The value is the file name without .json (add_client stores it; the engine reads rules/industries/<slug>.json). The label is the slug in plain words.
import slugs from 'virtual:industry-slugs';

export function industryOptions(paths: string[]): { value: string; label: string }[] {
  return paths.map(p => (p.split('/').pop() ?? '').replace(/\.json$/, '')).filter(Boolean).sort().map(value => {
    const words = value.replace(/-/g, ' ');
    return { value, label: words.charAt(0).toUpperCase() + words.slice(1) };
  });
}

export const INDUSTRIES = industryOptions(slugs);
