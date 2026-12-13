// Loads the pack's contract and rows, and checks them with the platform's own validate.mjs:
// the contract must be VALID, and every row must pass as a DRAFT (what the preview shows). The publish check is also run and
// summarised: those are the things still missing before launch (mostly "[client to confirm]" text, photo rights and dates).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as PK from './pack.mjs';

// The platform's own validator, imported from the repo by a relative path (the real rule, no switch to loosen it).
// SIGNAL_CONTRACTS_DIR is PROOF-ONLY: the same-as-source test points it at the contracts export the baseline was built with.
export const PLATFORM = process.env.SIGNAL_CONTRACTS_DIR || fileURLToPath(new URL('../../../../contracts', import.meta.url));
export const CONTRACT_FILE = PK.at(PK.P.files.contract);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = await import(pathToFileURL(`${PLATFORM}/validate.mjs`).href);
const P = await import(pathToFileURL(`${PLATFORM}/place.mjs`).href);
export const { validateContract, validateItem, mergeCore } = V;
export const { place, publicData } = P;

export function load() {
  const contract = JSON.parse(fs.readFileSync(CONTRACT_FILE, 'utf8'));
  const rows = JSON.parse(fs.readFileSync(PK.at(PK.P.files.rows), 'utf8'));
  return { contract, rows };
}

export function check({ contract, rows }) {
  const out = { contract: validateContract(contract), draft: [], publish: {}, publishRows: 0 };
  const ids = new Set(rows.map((r) => r.id));
  const byColl = (coll, id) => rows.some((r) => r.id === id && r.collection === coll);
  const dup = rows.map((r) => r.id).filter((id, i, a) => a.indexOf(id) !== i);
  if (dup.length) out.draft.push({ id: dup.join(','), code: 'DUP-ID', path: '', msg: 'duplicate row id' });
  for (const r of rows) {
    for (const pr of validateItem(contract, r.collection, r.data, { mode: 'draft', exists: byColl })) out.draft.push({ id: r.id, ...pr });
    const pub = validateItem(contract, r.collection, r.data, { mode: 'publish', exists: byColl });
    if (pub.length) out.publishRows++;
    for (const pr of pub) out.publish[pr.code] = (out.publish[pr.code] || 0) + 1;
  }
  const pages = new Set(rows.filter((r) => r.collection === 'pages').map((r) => r.data.path));
  for (const pg of contract.pages) if (!pages.has(pg.path)) out.draft.push({ id: pg.path, code: 'NO-PAGE-ROW', path: '', msg: 'contract page has no row' });
  for (const r of rows.filter((x) => x.collection === 'pages')) {
    const pg = contract.pages.find((x) => x.path === r.data.path);
    if (!pg) out.draft.push({ id: r.id, code: 'NOT-IN-CONTRACT', path: 'path', msg: 'page not in the contract' });
    else if (pg.type !== r.data.type) out.draft.push({ id: r.id, code: 'TYPE', path: 'type', msg: `type ${r.data.type} != contract ${pg.type}` });
  }
  void ids;
  return out;
}

if (V.isMain(import.meta.url)) {
  const d = load(); const r = check(d);
  for (const pr of r.contract) console.log(`CONTRACT ${pr.code} ${pr.path} ${pr.msg}`);
  for (const pr of r.draft) console.log(`DRAFT ${pr.id} ${pr.code} ${pr.path} ${pr.msg}`);
  console.log(`contract: ${r.contract.length ? 'INVALID' : 'VALID'}; rows: ${d.rows.length}, draft problems: ${r.draft.length}; publish: ${r.publishRows} rows not yet publishable ${JSON.stringify(r.publish)}`);
  process.exit(r.contract.length || r.draft.length ? 1 : 0);
}
