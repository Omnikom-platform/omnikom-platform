// Loads the pack's contract and rows, and checks them with the platform's own validate.mjs:
// the contract must be VALID, and every row must pass as a DRAFT (what the preview shows). The publish check is also run and
// summarised: those are the things still missing before launch (mostly "[client to confirm]" text, photo rights and dates).
import fs from 'node:fs';
import path from 'node:path';
import * as PK from './pack.mjs';

// The platform's own validator and the content check built on it live in lib/platform.mjs (the pack checker uses the same ones).
import * as PL from './platform.mjs';
export const { PLATFORM, validateContract, validateItem, mergeCore, place, publicData, check } = PL;
export const CONTRACT_FILE = PK.at(PK.P.files.contract);

export function load() {
  const contract = JSON.parse(fs.readFileSync(CONTRACT_FILE, 'utf8'));
  const rows = JSON.parse(fs.readFileSync(PK.at(PK.P.files.rows), 'utf8'));
  return { contract, rows };
}

if (PL.isMain(import.meta.url)) {
  const d = load(); const r = check(d);
  for (const pr of r.contract) console.log(`CONTRACT ${pr.code} ${pr.path} ${pr.msg}`);
  for (const pr of r.draft) console.log(`DRAFT ${pr.id} ${pr.code} ${pr.path} ${pr.msg}`);
  console.log(`contract: ${r.contract.length ? 'INVALID' : 'VALID'}; rows: ${d.rows.length}, draft problems: ${r.draft.length}; publish: ${r.publishRows} rows not yet publishable ${JSON.stringify(r.publish)}`);
  process.exit(r.contract.length || r.draft.length ? 1 : 0);
}
