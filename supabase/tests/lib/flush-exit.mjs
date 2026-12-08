// End a process without losing output: Node writes to a pipe asynchronously on Linux, and process.exit drops what is still queued
// (TRAIN-1: CI lost the summary of the database walls twice). Waits until stdout and stderr have taken every byte, then exits with the code.
// Returns a promise that never settles, so `await exitAfterFlush(1)` also stops the code below it.
export function exitAfterFlush(code, out = process) {
  return new Promise(() => {
    let left = 2;
    const done = () => { if (--left === 0) out.exit(code); };
    out.stdout.write('', done);
    out.stderr.write('', done);
  });
}
