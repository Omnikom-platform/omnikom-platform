import fs from 'node:fs';
import path from 'node:path';
import { seedProfile } from '../../scripts/lib-browser-profile.mjs';
const ROOT = path.join(process.env.READER_HOME || process.cwd(), '.profiles');
const STORE = path.join(ROOT, 'profiles.json');
function load(){ try { return JSON.parse(fs.readFileSync(STORE,'utf8')); } catch { return {}; } }
function save(db){ fs.mkdirSync(ROOT,{recursive:true}); fs.writeFileSync(STORE, JSON.stringify(db,null,1)); }
export function getProfile(id='default', egress='direct'){
  const db = load();
  const dir = path.join(ROOT, id);
  seedProfile(dir);   // before any launch: an unseeded new profile logs on to the Windows account with an empty password (lockout)
  const now = new Date().toISOString();
  db[id] = db[id] || { id, dir, egress, status:'active', createdAt: now };
  db[id].egress = egress; db[id].lastUsedAt = now;
  save(db);
  return db[id];
}
export function retire(id, reason){ const db=load(); if(db[id]){ db[id].status='retired'; db[id].retiredReason=reason; save(db);} }
export function list(){ return load(); }
