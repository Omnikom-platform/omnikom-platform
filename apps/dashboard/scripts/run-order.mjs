// The Run page's order (RUNORDER): the stations in run order and, per step, its station and what it waits for, read from the engine's pipeline.json at build time.
// The module holds ids and the stations' one-line words only; the steps' scripts, args and key names never reach the public dashboard build.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'programmatic-enterprise-web-performance', 'pipeline.json');
const ID = 'virtual:run-order';

const PROFILE = '{pewp}/captures/local/profile.json';

export const runOrder = (file = FILE) => {
  const p = JSON.parse(readFileSync(file, 'utf8'));
  // the one DEFAULT step that writes the profile file the confirm-profile screen reads (an onDemand step, or one that declares what it replaces, is not the default; AUDIT 2026-12-13 06:03): none or two is a build error
  const writers = p.steps.filter((s) => (s.outputs ?? []).includes(PROFILE) && !s.onDemand && s.replaces == null).map((s) => s.id);
  if (writers.length !== 1) throw new Error('run-order: ' + (writers.length ? 'steps ' + writers.join(', ') + ' all write' : 'no step writes') + ' ' + PROFILE + '; exactly one must');
  return {
    stations: p.stations.map((s) => ({ id: s.id, what: s.what })),
    steps: p.steps.map((s) => ({ id: s.id, station: s.station, what: s.what, dependsOn: [...(s.dependsOn ?? [])] })),
    profileStep: writers[0],
  };
};

export const runOrderPlugin = (file = FILE) => ({
  name: 'run-order',
  resolveId: (id) => (id === ID ? '\0' + ID : null),
  load: (id) => (id === '\0' + ID ? 'export default ' + JSON.stringify(runOrder(file)) + ';\n' : null),
});
