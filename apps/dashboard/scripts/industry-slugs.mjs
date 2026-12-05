// The add form's industry pick (6a-3): one slug per file of the skill's rules/industries folder, read here at build time. The module holds the file names only;
// the files' text (the engine's rules) never reaches the public dashboard build.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'programmatic-enterprise-web-performance', 'rules', 'industries');
const ID = 'virtual:industry-slugs';

export const industrySlugs = (dir = DIR) => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

export const industrySlugsPlugin = (dir = DIR) => ({
  name: 'industry-slugs',
  resolveId: (id) => (id === ID ? '\0' + ID : null),
  load: (id) => (id === '\0' + ID ? 'export default ' + JSON.stringify(industrySlugs(dir)) + ';\n' : null),
});
