// Shared by the two tests of the parts board: the engine's part list, the part_mode values, the real staging answer, and the one helper that makes the cases it lacks.
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fixture from './__fixtures__/client-board.staging.json';
import type { BoardPart, PartMode } from './parts-view';

/** An assert that fails by name: a value that is not there stops the test with what was looked for. */
export function need<T>(x: T | undefined | null, what: string): T {
  if (x === undefined || x === null) throw new Error(`not found: ${what}`);
  return x;
}

const REPO = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
/** The engine's part ids and their order: the schema the board is drawn from (never a literal count in a test). */
export const ENGINE_IDS: string[] = (JSON.parse(readFileSync(resolve(REPO, 'skills/programmatic-enterprise-web-performance/schemas/engine-parts.json'), 'utf8')) as { id: string }[]).map(p => p.id);
/** The values of public.part_mode, read from the migration that creates the type. */
const ENUM = /create type public\.part_mode as enum \(([^)]*)\)/.exec(readFileSync(resolve(REPO, 'supabase/migrations/20261204000056_beta_tables.sql'), 'utf8'));
export const MODES = (ENUM?.[1] ?? '').split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean);

export const client = need(fixture.clients[0], 'the first client of the staging answer');
export const parts: BoardPart[] = client.parts as BoardPart[];

/** The part of a list by id; fails by that id. */
export const partOf = (list: BoardPart[], id: string): BoardPart => need(list.find(p => p.part === id), `part ${id}`);
/** The one helper that makes the cases the staging answer lacks (it has every part on): a copy with one part's mode, reason and held flag changed (its data key stays as the answer has it, so a part that is off still carries one). */
export function withPart(list: BoardPart[], id: string, mode: PartMode, reason: string | null, held: boolean): BoardPart[] {
  expect(MODES, 'the part_mode values were read from migration 56').toContain(mode);
  partOf(list, id);
  return list.map(p => (p.part === id ? { ...p, mode, reason, held_by_manager: held } : p));
}
