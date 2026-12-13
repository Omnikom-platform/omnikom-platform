import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// The names the engine and the database really have, read from their own files, so a test row can never use an invented one.
const REPO = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const read = (...p: string[]) => readFileSync(resolve(REPO, ...p), 'utf8');

const pipeline = JSON.parse(read('skills/programmatic-enterprise-web-performance/pipeline.json')) as { steps: { id: string }[] };
/** Every step id of pipeline.json. */
export const STEP_IDS: string[] = pipeline.steps.map(x => x.id);

/** The 14 client families (migration 60, the check on client_family). */
export const FAMILY_IDS: string[] = [...(/family in \(([^)]*)\)/.exec(read('supabase/migrations/20261206000060_client_families.sql'))?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]!);

const m61 = read('supabase/migrations/20261206000061_client_entries.sql');
/** The measure sources (migration 61). */
export const MEASURE_SOURCES: string[] = [...(/source in \(([^)]*)\)/.exec(m61)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]!);
/** The valid source/method pairs (migration 61). */
export const MEASURE_PAIRS: string[] = [...new Set([...m61.matchAll(/'([a-z]+\/[a-z-]+)'/g)].map(m => m[1]!))];

/** The industries a client can be added under: one file each in rules/industries. */
export const INDUSTRY_SLUGS: string[] = readdirSync(resolve(REPO, 'skills/programmatic-enterprise-web-performance/rules/industries')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
