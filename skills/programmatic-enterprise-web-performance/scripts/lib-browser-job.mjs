// The browser is started INSIDE a Windows job object with kill-on-close (BROWSER-JOB-OBJECT, HEAD 2026-12-11 23:32).
// WHY: killTree() uses the tree kill of Windows, which walks parent links. A browser process whose parent already ended is not reached, so an orphan
// (PROC-C3 review, PID 13572) stayed alive and held the profile folder. A job object follows no parent link: every process the browser
// starts, orphans included, is in the job, and when the job's one handle closes Windows ends all of them.
// HOW: Node has no job object API (measured 2026-12-11: v24.22.1, no "job" key in process, none in child_process). The smallest way is one
// HOLDER process started by our own spawn(): powershell loads a 2-function C# class (OmniJob), CreateJobObject with
// JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, CreateProcess of the browser SUSPENDED, AssignProcessToJobObject, ResumeThread (so no child can start
// outside the job), prints "OMNIKOM-JOB name=<job> pid=<browser pid>", then waits for the browser. The holder is the one process we kill: its
// end closes the handle. The browser path and args travel as argv (never a shell string).
// COST: the holder compiles the class with Add-Type on every launch (route r1), or compiles it ONCE into a git-ignored cache folder keyed by the
// source hash and loads the dll later (route r2). Numbers: BROWSER-JOB-OBJECT return.md. No binary is committed (.gitignore: .job-cache/).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const POWERSHELL = path.join(process.env.SystemRoot || process.env.windir || "", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"); // Windows PowerShell 5.1: Add-Type -OutputAssembly exists only there

export const JOB_CS = String.raw`
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class OmniJob {
  const int KILL_ON_JOB_CLOSE = 0x2000;
  const uint CREATE_SUSPENDED = 0x4, CREATE_NO_WINDOW = 0x08000000;
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr attrs, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, int len);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
  [DllImport("kernel32.dll", SetLastError = true)] static extern int ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr proc, uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern int GetCurrentProcessId();
  static string Quote(string a) { // CommandLineToArgvW rules
    if (a.Length > 0 && a.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return a;
    StringBuilder b = new StringBuilder("\""); int bs = 0;
    foreach (char c in a) {
      if (c == '\\') { bs++; continue; }
      if (c == '"') { b.Append('\\', bs * 2 + 1).Append('"'); bs = 0; continue; }
      b.Append('\\', bs).Append(c); bs = 0;
    }
    return b.Append('\\', bs * 2).Append('"').ToString();
  }
  // argv[0] = the program, the rest = its arguments. Returns the program's exit code.
  public static int Run(string[] argv) {
    string name = "OmnikomBrowserJob-" + GetCurrentProcessId();
    IntPtr job = CreateJobObjectW(IntPtr.Zero, name);
    if (job == IntPtr.Zero) { Console.Error.WriteLine("CreateJobObject failed: " + Marshal.GetLastWin32Error()); return 90; }
    int size = IntPtr.Size == 8 ? 144 : 112; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION; LimitFlags sits at offset 16
    IntPtr info = Marshal.AllocHGlobal(size);
    for (int i = 0; i < size; i++) Marshal.WriteByte(info, i, 0);
    Marshal.WriteInt32(info, 16, KILL_ON_JOB_CLOSE);
    if (!SetInformationJobObject(job, 9, info, size)) { Console.Error.WriteLine("SetInformationJobObject failed: " + Marshal.GetLastWin32Error()); return 91; }
    StringBuilder cmd = new StringBuilder();
    for (int i = 0; i < argv.Length; i++) { if (i > 0) cmd.Append(' '); cmd.Append(Quote(argv[i])); }
    STARTUPINFO si = new STARTUPINFO(); si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(argv[0], cmd, IntPtr.Zero, IntPtr.Zero, false, CREATE_SUSPENDED | CREATE_NO_WINDOW, IntPtr.Zero, null, ref si, out pi)) { Console.Error.WriteLine("CreateProcess failed: " + Marshal.GetLastWin32Error()); return 92; }
    if (!AssignProcessToJobObject(job, pi.hProcess)) { Console.Error.WriteLine("AssignProcessToJobObject failed: " + Marshal.GetLastWin32Error()); TerminateProcess(pi.hProcess, 1); return 93; }
    ResumeThread(pi.hThread);
    Console.WriteLine("OMNIKOM-JOB name=" + name + " pid=" + pi.dwProcessId);
    Console.Out.Flush();
    WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
    uint code; GetExitCodeProcess(pi.hProcess, out code);
    return (int)code;
  }
}
`;

/** The holder script. mode "cache" (r2): compile once into the cache folder, later launches load the dll. mode "compile" (r1): Add-Type on every launch. */
export function holderScript(mode = "cache", cs = JOB_CS) {
  const hash = crypto.createHash("sha256").update(cs).digest("hex").slice(0, 16);
  const body = mode === "compile"
    ? "Add-Type -TypeDefinition $src\n"
    : "$dll = Join-Path $PSScriptRoot 'OmniJob-" + hash + ".dll'\n" +
      "if (-not (Test-Path -LiteralPath $dll)) {\n" +
      "  $tmp = $dll + '.' + $PID + '.tmp'\n" +
      "  Add-Type -TypeDefinition $src -OutputAssembly $tmp\n" +
      "  try { Move-Item -LiteralPath $tmp -Destination $dll -ErrorAction Stop } catch { [IO.File]::Delete($tmp) }\n" + // a second launch won the race: its dll is the same bytes
      "}\n" +
      "Add-Type -LiteralPath $dll\n";
  const text = "$ErrorActionPreference = 'Stop'\n$src = @'\n" + cs + "'@\n" + body + "exit ([OmniJob]::Run([string[]]$args))\n";
  return { hash, text, name: "holder-" + mode + "-" + hash + ".ps1" };
}

/** The git-ignored cache folder (.job-cache/ beside this file); OMNIKOM_JOB_CACHE overrides it; a folder that cannot be written falls back to the temp folder. */
export function cacheDir(env = process.env) {
  for (const d of [env.OMNIKOM_JOB_CACHE, path.join(here, ".job-cache"), path.join(os.tmpdir(), "omnikom-job-cache")].filter(Boolean)) {
    try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); return d; } catch { /* next */ }
  }
  throw new Error("no writable folder for the job holder cache");
}

// TEST SEAM (UNIFY fix-winreports2, HEAD 2026-12-19 23:39): the TEST-PRELOAD guard (netguard-import.mjs) refuses every powershell, so a test that starts a
// browser on Windows names a FAKE holder: PEWP_FAKE_JOB_HOLDER=<file>. The fake appends the holder's command line (one JSON line { program, args }) to that
// file, so the test can assert the line the real holder would run, and starts the browser itself as a plain child (no job, no holder). It is obeyed ONLY
// while the guard rides in NODE_OPTIONS (a guarded test child); without the flag, or without the guard, the real holder runs exactly as before.
export const FAKE_HOLDER_ENV = "PEWP_FAKE_JOB_HOLDER";
export function fakeHolderFile(env = process.env) {
  const f = env[FAKE_HOLDER_ENV];
  return f && /netguard-import\.mjs/.test(String(env.NODE_OPTIONS || "")) ? f : null;
}

/** Start argv[0] with argv.slice(1) inside a kill-on-close job. Returns the HOLDER child (our own spawn): proc.pid is the one pid to kill, its end ends every process
 *  in the job. proc.job = { name, browserPid } once the holder printed it (event "job"). proc.holderErr = the holder's last stderr text. */
export function spawnInJob({ exe, args = [], options = {}, mode = "cache", cs = JOB_CS }, io = {}) {
  const dir = io.cacheDir || cacheDir();
  const h = holderScript(mode, cs);
  const script = path.join(dir, h.name);
  if (!fs.existsSync(script) || fs.readFileSync(script, "utf8") !== h.text) { const t = script + "." + process.pid + ".tmp"; fs.writeFileSync(t, h.text); fs.renameSync(t, script); }
  const program = io.powershell || POWERSHELL, holderArgs = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, exe, ...args];
  const fake = fakeHolderFile(io.env || process.env);
  if (fake) { fs.appendFileSync(fake, JSON.stringify({ program, args: holderArgs }) + "\n"); return (io.spawn || nodeSpawn)(exe, args, options); } // the test seam above
  const proc = (io.spawn || nodeSpawn)(program, holderArgs, { ...options, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  proc.holderErr = "";
  proc.job = null;
  const ev = proc.stdout ? proc.stdout : new EventEmitter();
  let buf = "";
  ev.on?.("data", (d) => {
    buf += String(d);
    const m = !proc.job && buf.match(/OMNIKOM-JOB name=(\S+) pid=(\d+)/);
    if (m) { proc.job = { name: m[1], browserPid: Number(m[2]) }; proc.emit("job", proc.job); }
  });
  proc.stderr?.on("data", (d) => { proc.holderErr = (proc.holderErr + String(d)).slice(-400); });
  return proc;
}
