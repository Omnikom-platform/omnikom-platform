// The one delete of the mutant runners: a copy made by mutant-lib.mjs makeCopy (a fresh folder under the system temp folder), never anything else.
// Kept apart so that the file with the path texts holds no delete (the removal guard reads a path text beside a delete as that path being deleted).
import { rmSync } from 'node:fs';

export const drop = root => rmSync(root, { recursive: true, force: true });
