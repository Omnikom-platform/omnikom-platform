import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedProfile } from '../../scripts/lib-browser-profile.mjs';
// Browser profiles live OUTSIDE every checkout (worktrees share them, no repository carries them): OMNIKOM_COLLECTOR_PROFILES, else %LOCALAPPDATA%\omnikom-collector-profiles.
const ROOT = process.env.OMNIKOM_COLLECTOR_PROFILES || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'omnikom-collector-profiles');
const STORE = path.join(ROOT, 'profiles.json');
function load(){ try { return JSON.parse(fs.readFileSync(STORE,'utf8')); } catch { return {}; } }
function save(db){ fs.mkdirSync(ROOT,{recursive:true}); fs.writeFileSync(STORE, JSON.stringify(db,null,1)); }
export function getProfile(id='default', egress='direct'){
  const db = load();
  const dir = path.join(ROOT, id);
  seedProfile(dir);   // before any launch: the first start of a browser on an unseeded profile is a failed Windows logon (lib-browser-profile.mjs)
  const now = new Date().toISOString();
  db[id] = db[id] || { id, dir, egress, status:'active', createdAt: now };
  db[id].egress = egress; db[id].lastUsedAt = now;
  save(db);
  return db[id];
}
export function retire(id, reason){ const db=load(); if(db[id]){ db[id].status='retired'; db[id].retiredReason=reason; save(db);} }
export function list(){ return load(); }
