// The industries a client can be added under: one per file of the skill's rules/industries folder, read at build time (never a typed list).
// The value is the file name without .json (add_client stores it; the engine reads rules/industries/<slug>.json). The label is the slug in plain words.
const FILES = import.meta.glob('../../../../../skills/programmatic-enterprise-web-performance/rules/industries/*.json');

export function industryOptions(paths: string[]): { value: string; label: string }[] {
  return paths.map(p => (p.split('/').pop() ?? '').replace(/\.json$/, '')).filter(Boolean).sort().map(value => {
    const words = value.replace(/-/g, ' ');
    return { value, label: words.charAt(0).toUpperCase() + words.slice(1) };
  });
}

export const INDUSTRIES = industryOptions(Object.keys(FILES));
