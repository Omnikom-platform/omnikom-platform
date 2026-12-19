import fs from 'node:fs';

// Which installed browser the collector launches (never a download). Chrome first, else Edge, else none.
// exists is injectable so a test runs with a fake machine.
const L = process.env.LOCALAPPDATA || '';
export const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ...(L ? [L + '\\Google\\Chrome\\Application\\chrome.exe'] : []),
];
export const EDGE_PATHS = [   // the same two places us-browser-reader.mjs edgeExe() looks in
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
export const NO_BROWSER_LINE = 'no installed Chrome or Edge | unblocks: install Chrome';

export function pickChannel(exists = fs.existsSync) {
  if (CHROME_PATHS.some((p) => exists(p))) return 'chrome';
  if (EDGE_PATHS.some((p) => exists(p))) return 'msedge';
  return null;
}
