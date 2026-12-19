import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedProfile } from '../../scripts/lib-browser-profile.mjs';
// Browser profiles live OUTSIDE every checkout (worktrees share them, no repository carries them): OMNIKOM_COLLECTOR_PROFILES, else READER_HOME\.profiles (the old place; a machine that sets READER_HOME keeps control, tests isolate by it), else %LOCALAPPDATA%\omnikom-collector-profiles. Never the working folder.
const ROOT = process.env.OMNIKOM_COLLECTOR_PROFILES || (process.env.READER_HOME ? path.join(process.env.READER_HOME, '.profiles') : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'omnikom-collector-profiles'));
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
// Two browsers open at the same time never share a folder (a persistent context cannot open a folder twice). An id asked for while it is open takes the next free "-p<n>",
// so the number of folders stays bounded by how many browsers are open at once.
const held = new Set();   // the folders open in this process; lower case because Windows folder names ignore case
export async function openProfile(id, egress, open){
  let free = id;
  for (let n = 1; held.has(free.toLowerCase()); n++) free = id + '-p' + n;
  const key = free.toLowerCase(); held.add(key);
  try {
    const profile = getProfile(free, egress), ctx = await open(profile.dir);
    ctx.on('close', () => held.delete(key));
    return { ctx, profile };
  } catch (e) { held.delete(key); throw e; }
}
export function retire(id, reason){ const db=load(); if(db[id]){ db[id].status='retired'; db[id].retiredReason=reason; save(db);} }
export function list(){ return load(); }
