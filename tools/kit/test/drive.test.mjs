// T-F1: drive-install.ps1 under powershell.exe: the installer must carry a valid Google signature, else it is removed and never run.
// T-F2: doctor names the Drive folder when it is absent. Windows only (the file skips itself elsewhere; run.mjs is never edited).
// Start-Process and Get-AuthenticodeSignature are shadowed by recording functions in a wrapper; no installer runs, no UAC, no network.
import { existsSync, readFileSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'drive-install.ps1');
const PS = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const win = process.platform === 'win32';

// wrapper: shadows, then dot-sources the script with its flags (its exit ends the wrapper with the same code)
// The faked installer "installs" (puts GoogleDriveFS.exe under the root) when it exits 0. installer = a .ps1 body: then the real
// Start-Process runs it (without -Verb, so no UAC), and -Wait / -PassThru behave as they do on a machine.
let runs = 0;
function run(ctx, { google = false, sig = null, fakeExit = 0, flags = [], url = '', root, drive, installer, declined = false } = {}) {
  root = root || join(ctx.dir, 'no-drive-installed-' + (++runs));
  if (google) sig = { status: 'Valid', subject: 'CN=Google LLC, O=Google LLC, L=Mountain View, S=California, C=US' };
  const calls = join(ctx.dir, 'calls.txt');
  writeFileSync(calls, '');   // one recording per run
  const w = join(ctx.dir, 'wrap.ps1');
  const record = "function Start-Process { param($FilePath, $ArgumentList, $Verb, [switch]$Wait, [switch]$PassThru) Add-Content -LiteralPath '" + calls + "' -Value (\"Start-Process $FilePath \" + ($ArgumentList -join ' ') + \" verb=$Verb\"); ";
  let start = record + (fakeExit === 0 ? "New-Item -ItemType Directory -Force '" + join(root, '1.0.0') + "' | Out-Null; Set-Content '" + join(root, '1.0.0', 'GoogleDriveFS.exe') + "' x; " : '')
    + "$o = [pscustomobject]@{ ExitCode = " + fakeExit + "; Handle = 1 }; $o | Add-Member ScriptMethod WaitForExit { $true }; $o }";
  if (installer) {
    const f = join(ctx.dir, 'installer-' + runs + '.ps1'); put(f, installer.split('ROOT').join(root));
    start = record + "Microsoft.PowerShell.Management\\Start-Process -FilePath '" + PS + "' -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '\"" + f + "\"' -WindowStyle Hidden -Wait:$Wait -PassThru:$PassThru }";
  }
  if (declined) start = record + '}';
  put(w, [
    start,
    sig ? "function Get-AuthenticodeSignature { param($FilePath) [pscustomobject]@{ Status = '" + sig.status + "'; SignerCertificate = " + (sig.subject ? "[pscustomobject]@{ Subject = '" + sig.subject.replace(/'/g, "''") + "' }" : '$null') + " } }" : '',
    ". '" + SCRIPT + "' " + flags.join(' ') + " -InstallRoot '" + root + "'",
    'exit $LASTEXITCODE',   // the script's own exit ends only the dot-sourced file
  ].join('\r\n') + '\r\n');
  const env = { ...ctx.env, KIT_DRIVE_URL: url, ...(drive ? { KIT_DRIVE_DIR: drive } : {}) };
  const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', w], { encoding: 'utf8', timeout: 120000, env });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), calls: readFileSync(calls, 'utf8') };
}

export const tests = [
  { id: 'T-F1', needs: [], async run(ctx) {
    if (!win) return ctx.skip('windows only');
    // the fixture installer: a copy of this node.exe (signed, but not by Google)
    const fx = join(ctx.dir, 'fx', 'GoogleDriveSetup.exe'); mkdirSync(dirname(fx), { recursive: true }); copyFileSync(process.execPath, fx);
    const url = pathToFileURL(fx).href, dl = join(ctx.dir, 'GoogleDriveSetup.exe');
    // 1 not Google: exit 3 "signer", the download removed, no install call
    let r = run(ctx, { url, flags: ['-NoWait'] });
    ctx.ok(r.status === 3 && /BLOCKED drive: signer/.test(r.out), 'non-Google signer: exit ' + r.status + ' ' + r.out.slice(-500));
    ctx.ok(!existsSync(dl), 'the refused download was not removed');
    ctx.eq(r.calls, '', 'Start-Process ran for a non-Google file');
    // 2 Google signature (shadowed): the installer starts elevated and silent, exit 0 with -NoWait
    r = run(ctx, { url, google: true, flags: ['-NoWait'] });
    ctx.ok(r.status === 0, 'Google signer: exit ' + r.status + ' ' + r.out.slice(-500));
    ctx.ok(/GoogleDriveSetup\.exe --silent --desktop_shortcut verb=RunAs/.test(r.calls), 'install call: ' + r.calls);
    // 3 the installer exits non-zero: exit 3
    r = run(ctx, { url, google: true, fakeExit: 5, flags: ['-NoWait'] });
    ctx.ok(r.status === 3 && /BLOCKED drive/.test(r.out), 'installer exit 5: exit ' + r.status + ' ' + r.out.slice(-500));
    // 4 Drive already installed: version named, no download, no install call
    const root = join(ctx.dir, 'DriveFS'); put(join(root, '1.2.3', 'GoogleDriveFS.exe'), 'x');
    r = run(ctx, { url: 'file:///no/such/file.exe', root, flags: ['-NoWait'] });
    ctx.ok(r.status === 0 && /drive present 1\.2\.3/.test(r.out) && r.calls === '', 'present: exit ' + r.status + ' ' + r.out.slice(-400) + ' ' + r.calls);
    // 5 wait for the folder: absent = exit 3, present = exit 0
    const drv = join(ctx.dir, 'drive');
    r = run(ctx, { root, drive: drv, flags: ['-WaitSeconds', '1'] });
    ctx.ok(r.status === 3 && /ONE CLICK/.test(r.out) && /BLOCKED drive: .*absent/.test(r.out), 'folder absent: exit ' + r.status + ' ' + r.out.slice(-400));
    mkdirSync(drv, { recursive: true });
    r = run(ctx, { root, drive: drv, flags: ['-WaitSeconds', '1'] });
    ctx.ok(r.status === 0, 'folder present: exit ' + r.status + ' ' + r.out.slice(-400));
  } },
  // T-F4: the installer is waited for alone and for a bounded time: a program it leaves running (Drive itself) holds nothing,
  // then GoogleDriveFS.exe must be under the root within -AppSeconds. Real processes; the signature is shadowed.
  { id: 'T-F4', needs: [], windowsOnly: true, async run(ctx) {
    const fx = join(ctx.dir, 'fx', 'GoogleDriveSetup.exe'); put(fx, 'x');
    const url = pathToFileURL(fx).href, pids = join(ctx.dir, 'pids.txt');
    const install = "New-Item -ItemType Directory -Force 'ROOT\\1.0.0' | Out-Null; Set-Content 'ROOT\\1.0.0\\GoogleDriveFS.exe' x\r\n";
    const child = (cmd) => "$c = Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', '\"" + cmd.replace(/'/g, "''") + "\"' -WindowStyle Hidden -PassThru; Add-Content '" + pids + "' $c.Id\r\n";
    const go = (installer, ...flags) => { const t = Date.now(), r = run(ctx, { url, google: true, installer, flags: ['-NoWait', ...flags] }); return { ...r, secs: (Date.now() - t) / 1000 }; };
    try {
      let r = go(install + child('Start-Sleep -Seconds 60') + 'exit 0\r\n');
      ctx.ok(r.status === 0 && r.secs < 40, 'a program the installer leaves running: exit ' + r.status + ' after ' + r.secs + ' s ' + r.out.slice(-400));
      r = go('Start-Sleep -Seconds 60\r\n', '-InstallSeconds', '2');
      ctx.ok(r.status === 3 && /BLOCKED drive: installer still running after 2 s/.test(r.out) && r.secs < 40, 'an installer that does not end: exit ' + r.status + ' after ' + r.secs + ' s ' + r.out.slice(-400));
      r = go('exit 5\r\n');
      ctx.ok(r.status === 3 && /BLOCKED drive: installer exit 5/.test(r.out), 'installer exit 5: exit ' + r.status + ' ' + r.out.slice(-400));
      r = go('exit 0\r\n', '-AppSeconds', '2');
      ctx.ok(r.status === 3 && /BLOCKED drive: no GoogleDriveFS\.exe under /.test(r.out), 'nothing installed: exit ' + r.status + ' ' + r.out.slice(-400));
      // the installer hands over to a child that puts the program there after the installer has ended
      r = go(child("Start-Sleep -Seconds 4; New-Item -ItemType Directory -Force 'ROOT\\1.0.0'; Set-Content 'ROOT\\1.0.0\\GoogleDriveFS.exe' x") + 'exit 0\r\n', '-AppSeconds', '30');
      ctx.ok(r.status === 0, 'the program arrives after the installer ended: exit ' + r.status + ' ' + r.out.slice(-400));
      r = run(ctx, { url, google: true, declined: true, flags: ['-NoWait'] });
      ctx.ok(r.status === 3 && /BLOCKED drive: the installer did not start/.test(r.out), 'UAC declined: exit ' + r.status + ' ' + r.out.slice(-400));
    } finally {
      for (const pid of existsSync(pids) ? readFileSync(pids, 'utf8').split(/\s+/).filter(Boolean) : []) { try { process.kill(Number(pid)); } catch { /* gone */ } }
    }
  } },

  { id: 'T-F2', needs: [], async run(ctx) {
    if (!win) return ctx.skip('windows only');
    const fake = join(ctx.dir, 'fake.json');
    put(fake, JSON.stringify({ versions: { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: true, claudeSignedIn: true }));
    const drv = ctx.env.KIT_DRIVE_DIR;
    let r = ctx.kit(['doctor', '--workspace', join(ctx.dir, 'ws')], { env: { KIT_DOCTOR_FAKE: fake } });
    ctx.ok(r.out.split(/\r?\n/).some(l => l === 'INFO drive-absent ' + drv), 'no drive-absent line for ' + drv + ': ' + r.out.slice(0, 600));
    mkdirSync(drv, { recursive: true });
    r = ctx.kit(['doctor', '--workspace', join(ctx.dir, 'ws')], { env: { KIT_DOCTOR_FAKE: fake } });
    ctx.ok(!/drive-absent/.test(r.out), 'drive-absent although the folder exists: ' + r.out.slice(0, 600));
  } },

  // T-F3: the signer rule is exact: Status Valid AND an O= part equal to "Google LLC" (the real subject, read 2026-12-21 from
  // GoogleDriveFS.exe 135.0.1.0: "CN=Google LLC, O=Google LLC, L=Mountain View, ..."). Every other signature is refused and removed.
  { id: 'T-F3', needs: [], async run(ctx) {
    if (!win) return ctx.skip('windows only');
    const fx = join(ctx.dir, 'fx', 'GoogleDriveSetup.exe'); mkdirSync(dirname(fx), { recursive: true }); copyFileSync(process.execPath, fx);
    const dl = join(ctx.dir, 'GoogleDriveSetup.exe');
    const refuse = (what, r) => {
      ctx.ok(r.status === 3 && /BLOCKED drive: signer/.test(r.out), what + ': exit ' + r.status + ' ' + r.out.slice(-400));
      ctx.ok(!existsSync(dl), what + ': the refused download was not removed');
      ctx.eq(r.calls, '', what + ': Start-Process ran');
    };
    const url = pathToFileURL(fx).href;
    for (const [what, sig] of [
      ['another publisher, valid', { status: 'Valid', subject: 'CN=Evil Corp, O=Evil Corp, C=US' }],
      ['only contains Google', { status: 'Valid', subject: 'CN=Google, O=Google, C=US' }],
      ['O= starts with Google LLC', { status: 'Valid', subject: 'CN=Google LLC Tools, O=Google LLC Tools, C=US' }],
      ['O=Google LLC inside another part', { status: 'Valid', subject: 'CN=Evil, OU="O=Google LLC", O=Evil, C=US' }],
      ['lower case', { status: 'Valid', subject: 'CN=google llc, O=google llc, C=US' }],
      ['NotSigned', { status: 'NotSigned', subject: '' }],
      ['HashMismatch, Google subject', { status: 'HashMismatch', subject: 'CN=Google LLC, O=Google LLC, C=US' }],
    ]) refuse(what, run(ctx, { url, sig, flags: ['-NoWait'] }));
    // real signatures, no shadow: a node.exe copy with one byte changed (HashMismatch) and one cut short (a partial download)
    const bytes = readFileSync(process.execPath);
    const bad = Buffer.from(bytes); bad[4096] ^= 0xff; const fb = join(ctx.dir, 'fx', 'flipped.exe'); writeFileSync(fb, bad);
    refuse('one byte changed', run(ctx, { url: pathToFileURL(fb).href, flags: ['-NoWait'] }));
    const fc = join(ctx.dir, 'fx', 'cut.exe'); writeFileSync(fc, bytes.subarray(0, Math.floor(bytes.length / 2)));
    refuse('cut short', run(ctx, { url: pathToFileURL(fc).href, flags: ['-NoWait'] }));
    // the real Google subject still passes (shadowed Valid)
    const r = run(ctx, { url, sig: { status: 'Valid', subject: 'CN=Google LLC, O=Google LLC, L=Mountain View, S=California, C=US, SERIALNUMBER=3582691, OID.2.5.4.15=Private Organization' }, flags: ['-NoWait'] });
    ctx.ok(r.status === 0 && /--silent --desktop_shortcut verb=RunAs/.test(r.calls), 'real Google subject refused: exit ' + r.status + ' ' + r.out.slice(-400));
  } },
];
