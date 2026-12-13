// A stand-in for the claude executable, used only by feeder-seam.test.mjs.
// FAKE_MODE: echo (default) prints what it was given; fail exits 3; hang never exits.
import fs from 'node:fs';
const mode = process.env.FAKE_MODE || 'echo';
if (mode === 'hang-tree') { // a hung child with a grandchild, as claude.exe has: the grandchild pid goes to FAKE_PIDFILE.
  // On Windows the grandchild leaves the child's job object (as the real CLI's children do), so only a tree kill ends it.
  const { spawn } = await import('node:child_process');
  const g = spawn(process.execPath, [process.argv[1]], { env: { ...process.env, FAKE_MODE: 'hang' }, stdio: 'ignore', detached: process.platform === 'win32' });
  fs.writeFileSync(process.env.FAKE_PIDFILE, String(g.pid));
  setTimeout(() => process.exit(0), 12000);
} else if (mode === 'hang') { setTimeout(() => process.exit(0), 12000); } else { // a hung child ends itself after 12 s, so a broken kill leaves no orphan
  const args = process.argv.slice(2);
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => {
    if (mode === 'fail') { process.stderr.write('fake failure'); process.exit(3); }
    process.stdout.write(JSON.stringify({ pid: process.pid, args, stdinChars: input.length, stdinHead: input.slice(0, 40), stdinTail: input.slice(-20) }));
  });
}
