// The equality proof of a landing train (commands/train.mjs, commands/land.mjs): the -U0 patch-id of a commit over every path except icm/.
// With zero context a clean cherry-pick beside a changed neighbour line keeps its id (plain context ids differ then); icm/ is left out because the
// index is regenerated once at the train tip, never taken from a slice.
// the one name a landing train has (train.mjs writes land/train-<trainStamp>); land takes it and the pre-push hook allows it, nothing else under land/
export const TRAIN_BRANCH = /^land\/train-\d{8}-\d{6}$/;
export const NOT_ICM = ['--', '.', ':(exclude)icm'];

// [{ id, sha }] for the commits from..to, oldest first, that change something outside icm/ (one git log, one git patch-id)
export function pidsOf(git, from, to) {
  const log = git.run(['log', '-p', '-U0', '--reverse', '--no-merges', '--no-color', '--no-ext-diff', `${from}..${to}`, ...NOT_ICM], { timeout: 300000 });
  if (!log.ok || !log.out) return [];
  const p = git.run(['patch-id', '--stable'], { input: `${log.out}\n`, timeout: 300000 });
  return p.ok && p.out ? p.out.split('\n').map(l => { const [id, sha] = l.trim().split(/\s+/); return { id, sha }; }) : [];
}

// the lines land prints after a train: one IN MASTER line per check/ branch on the remote whose changes (outside icm/) are all in master now,
// then the delete lines for those branches and the train branch. Printed only: nothing is deleted.
export function trainTail(git, remote, master, trainBranch) {
  const ls = git.run(['ls-remote', remote, 'refs/heads/check/*'], { timeout: 180000 });
  if (!ls.ok || !ls.out) return [];
  git.run(['fetch', '-q', remote, 'refs/heads/check/*'], { timeout: 600000 });
  const done = [], out = [];
  for (const l of ls.out.split('\n')) {
    const [tip, ref] = l.trim().split(/\s+/);
    const base = git.run(['merge-base', master, tip]);
    if (!base.ok) continue;
    const mine = pidsOf(git, base.out, tip);
    if (!mine.length) continue;
    const inMaster = new Map(pidsOf(git, base.out, master).map(c => [c.id, c.sha]));
    if (!mine.every(c => inMaster.has(c.id))) continue;
    const branch = ref.replace(/^refs\/heads\//, '');
    done.push(branch);
    out.push(`land: IN MASTER ${branch} (${tip}) as ${inMaster.get(mine[mine.length - 1].id)}`);
  }
  return [...out, ...[...done, trainBranch].map(b => `land: delete (not run): git push ${remote} --delete ${b}`)];
}
