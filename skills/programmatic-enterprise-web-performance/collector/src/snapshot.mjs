import fs from 'node:fs';
import path from 'node:path';
function poolDir() { return process.env.DATA_POOL || path.join(process.env.READER_HOME || '.', '.datapool'); }
export function writeSnapshot(profile, snap) {
  const dir = path.join(poolDir(), profile.id);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = snap.at.replace(/[:.]/g, '-');
  const file = path.join(dir, stamp + '.json');
  const latest = path.join(dir, 'latest.json');
  let prev = null; try { prev = JSON.parse(fs.readFileSync(latest, 'utf8')); } catch {}
  snap.previousAt = prev ? prev.at : null;
  fs.writeFileSync(file, JSON.stringify(snap, null, 1));
  fs.writeFileSync(latest, JSON.stringify(snap, null, 1));
  return { file, hadPrevious: !!prev };
}
export function listSnapshots(clientId) {
  const dir = path.join(poolDir(), clientId);
  try { return fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'latest.json').sort(); } catch { return []; }
}
