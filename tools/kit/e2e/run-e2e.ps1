# run-e2e.ps1: the checks of the kit end-to-end test (the ids are listed in check-ids.json), run in Windows Sandbox as WDAGUtilityAccount.
# Reads C:\kit-in\params.json. For each id in params.mutate it plants that check's fault just before the check and undoes it just
# after, so plants never meet. Writes C:\kit-out\result-<stamp>.log ("PASS|FAIL Cn <evidence>" lines, then the summary line),
# copies it to done-<stamp>.txt, then shuts the sandbox down.
$ErrorActionPreference = 'Continue'
$env:GIT_TERMINAL_PROMPT = '0'; $env:GCM_INTERACTIVE = 'never'   # no credential window may wait for a person
$p = Get-Content -Raw -Encoding UTF8 C:\kit-in\params.json | ConvertFrom-Json  # 5.1 reads a BOM-less file as ANSI without -Encoding
$stamp = $p.stamp; $mut = @($p.mutate)
$log = "C:\kit-out\result-$stamp.log"
Start-Transcript -Path "C:\kit-out\transcript-$stamp.txt" | Out-Null
$claude = Join-Path $env:USERPROFILE '.claude'; $inStart = (Get-ChildItem C:\kit-in -Name | Sort-Object) -join ','
$passed = 0
# --- helpers
function Add-Line([string]$l) { Add-Content -Path $log -Value $l -Encoding UTF8 }
function Need($cond, [string]$msg) { if (-not $cond) { throw $msg } }
function Check([string]$Id, [scriptblock]$Plant, [scriptblock]$Body, [scriptblock]$Undo) {
  $planted = $mut -contains $Id
  try {
    try {
      if ($planted -and $Plant) { try { & $Plant } catch { throw ('plant failed: ' + $_.Exception.Message) } }
      $ev = & $Body; Add-Line "PASS $Id $ev"; $script:passed++ } catch { Add-Line ("FAIL $Id " + ($_.Exception.Message -replace '\s+', ' ')) }
  } finally { if ($planted -and $Undo) { try { & $Undo } catch { Add-Line "NOTE undo of $Id failed: $($_.Exception.Message)" } } }
}
function Ver([string]$text) { if ($text -match '(\d+)\.(\d+)(?:\.(\d+))?') { $pa = if ($Matches[3]) { $Matches[3] } else { '0' }; return [version]("$($Matches[1]).$($Matches[2]).$pa") } return $null }
# the first version line of each tool, one row per tool (gh --version prints a second line, the release URL, that also holds a version)
function Get-ToolVersions {
  foreach ($t in 'node --version', 'git --version', 'gh --version', 'gitleaks version', 'claude --version') {
    $n = ($t -split ' ')[0]; $r = Run-Tool $t
    $line = @($r.out -split '\r?\n' | Where-Object { $_ -match '\d+\.\d+' })[0]
    [pscustomobject]@{ n = $n; v = (Ver $line); line = $line }
  }
}
# the registry PATH, as a new powershell sees it (the same rule as bootstrap.ps1 Update-PathNow)
function Update-PathNow { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + (Join-Path $env:USERPROFILE '.local\bin') }
# stdin goes in as the bytes given (no BOM); every wait is bounded: a grandchild that keeps a pipe open cannot hold the run,
# and cannot take the text with it: both pipes are read in chunks into a buffer, and what arrived is kept
function Run-Capped([string]$exe, [string]$argLine, [string]$stdin, [int]$sec) {
  try { [Console]::InputEncoding = New-Object Text.UTF8Encoding $false } catch { }   # its preamble would reach the child
  $psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = $exe; $psi.Arguments = $argLine
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false
  $pr = [System.Diagnostics.Process]::Start($psi)
  $pipes = foreach ($s in $pr.StandardOutput.BaseStream, $pr.StandardError.BaseStream) {
    $c = @{ s = $s; buf = (New-Object byte[] 65536); all = (New-Object IO.MemoryStream) }; $c.read = $s.ReadAsync($c.buf, 0, $c.buf.Length); $c
  }
  try { $b = [Text.Encoding]::UTF8.GetBytes($stdin); $pr.StandardInput.BaseStream.Write($b, 0, $b.Length); $pr.StandardInput.Close() } catch { }
  # the process has $sec to exit; after that its pipes have 10 s to reach their end
  $clock = [Diagnostics.Stopwatch]::StartNew(); $done = $true; $end = $null
  while ($true) {
    $open = @($pipes | Where-Object { $_.read })
    if ($null -eq $end) {
      if ($pr.HasExited) { $end = $clock.ElapsedMilliseconds + 10000 }
      elseif ($clock.ElapsedMilliseconds -ge $sec * 1000) { $done = $false; & taskkill /T /F /PID $pr.Id 2>&1 | Out-Null; $end = $clock.ElapsedMilliseconds + 10000 }
    }
    if (-not $open.Count -and $pr.HasExited) { break }
    if ($null -ne $end -and $clock.ElapsedMilliseconds -ge $end) { & taskkill /T /F /PID $pr.Id 2>&1 | Out-Null; break }
    if ($open.Count) { [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($open | ForEach-Object { $_.read }), 100) } else { [void]$pr.WaitForExit(100) }
    foreach ($c in $open) {
      if (-not $c.read.IsCompleted) { continue }
      $n = if ($c.read.IsFaulted -or $c.read.IsCanceled) { 0 } else { $c.read.Result }
      if ($n -gt 0) { $c.all.Write($c.buf, 0, $n); $c.read = $c.s.ReadAsync($c.buf, 0, $c.buf.Length) } else { $c.read = $null }
    }
  }
  $enc = $pr.StandardOutput.CurrentEncoding
  $two = @($pipes | ForEach-Object { $enc.GetString($_.all.ToArray()).TrimStart([char]0xFEFF) }); $text = -join $two   # stdout, stderr
  if (-not $done) { return @{ code = -1; out = "timeout after $sec s; $text"; std = $two[0] } }
  return @{ code = $pr.ExitCode; out = $text; std = $two[0] }
}
$gitSec = 300; $kitSec = 300; $toolSec = 60   # the caps of a git call, a kit doctor, a gh or claude call
# every git call of the checks (& $git ...): capped, sets $LASTEXITCODE; writes stdout, and on a failure everything git said
function Git-Capped {
  $r = Run-Capped 'git' (($args | ForEach-Object { if ("$_" -match '\s') { "`"$_`"" } else { "$_" } }) -join ' ') '' $gitSec
  $global:LASTEXITCODE = $r.code
  $said = if ($r.code -eq 0) { $r.std } else { $r.out }
  $said -split '\r?\n' | Where-Object { $_ -ne '' }
}
function Run-Tool([string]$line) { Run-Capped $env:ComSpec ('/d /s /c "' + $line + '"') '' $toolSec }
# the lines of an output that say why, else its last 3 lines
function Why([string]$text) {
  $l = @($text -split '\r?\n' | Where-Object { $_.Trim() })
  $hit = @($l | Where-Object { $_ -match 'error|Cannot find|BLOCKED|FAIL|unknown verb|signer|refus|CONFLICT|failed|exit \d|timeout|differ|both sides' } | Select-Object -First 3)
  if (-not $hit.Count) { $hit = @($l | Select-Object -Last 3) }
  $t = ($hit -join ' | ').Trim(); if ($t.Length -gt 600) { $t = $t.Substring(0, 600) }; return $t
}
function Run-Kit([string]$rest, [int]$sec) { Run-Capped $env:ComSpec ('/d /s /c ""' + $kitCmd + '" ' + $rest + '"') '' $sec }
# the additionalContext of a hook's JSON answer, '' when there is none
function Get-Context([string]$text) {
  foreach ($l in ($text -split '\r?\n')) { if ($l.TrimStart().StartsWith('{')) { try { $j = $l | ConvertFrom-Json; if ($j.hookSpecificOutput.additionalContext) { return "$($j.hookSpecificOutput.additionalContext)" } } catch { } } }
  return ''
}
# a terminating error at script level must not end the run: note it (the judge fails the run on it) and go on
trap { Add-Line ('NOTE script error: ' + ($_.Exception.Message -replace '\s+', ' ')); continue }
# --- end helpers
$git = 'Git-Capped'

# --- workspace: any drive and folder name; read once here, every check uses $ws
$ws = if ($p.workspace) { ([string]$p.workspace).TrimEnd('\') } else { 'C:\Omnikom Platform' }
$wsError = ''
if ($ws -notmatch '^[A-Za-z]:\\.') { $wsError = "workspace '$ws' is not a folder on a drive letter" }
elseif (-not (Test-Path -LiteralPath ($ws.Substring(0, 3)))) {
  # a drive the sandbox does not have: a real volume from a small vhdx (a scheduled task sees it; it would not see a subst drive)
  $dp = Join-Path $env:TEMP 'kit-ws.diskpart.txt'
  $make = @("create vdisk file=`"$(Join-Path $env:TEMP 'kit-ws.vhdx')`" maximum=20480 type=expandable", 'attach vdisk', 'create partition primary', 'format fs=ntfs quick label=kitws', "assign letter=$($ws.Substring(0, 1))") -join "`r`n"
  [IO.File]::WriteAllText($dp, $make, [Text.Encoding]::Default)
  # the first diskpart of a sandbox that has just started also starts the disk service: a generous cap, then up to 60 s for the letter
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $r = Run-Capped 'diskpart.exe' ('/s "' + $dp + '"') '' 300
  $letterBy = (Get-Date).AddSeconds(60)
  do {
    Get-PSDrive -PSProvider FileSystem | Out-Null   # PowerShell learns the new drive letter
    $there = Test-Path -LiteralPath ($ws.Substring(0, 3))
    if ($there -or $r.code -ne 0) { break }
    Start-Sleep -Seconds 1
  } while ((Get-Date) -lt $letterBy)
  Write-Host "workspace drive: diskpart exit $($r.code), $([int]$sw.Elapsed.TotalSeconds) s"   # to the transcript
  if (-not $there) { $wsError = "workspace drive $($ws.Substring(0, 2)) could not be made (diskpart exit $($r.code): $(Why $r.out))" }
}
# --- end workspace
if ($wsError) { Add-Line "NOTE script error: $wsError"; Add-Line 'SANDBOX FAIL workspace'; Copy-Item $log "C:\kit-out\done-$stamp.txt"; Stop-Transcript | Out-Null; shutdown /s /t 10; exit 1 }

# --- before C1: the pull-only profile origin is trusted, and a :20 hourly run inside the sandbox does nothing
$utf8 = New-Object Text.UTF8Encoding $false   # PowerShell 5.1 would write UTF-16 or a BOM; git then fails on every call
[IO.File]::WriteAllText((Join-Path $env:USERPROFILE '.gitconfig'), "[safe]`n`tdirectory = C:/kit-out/sync-origin.git`n", $utf8)
New-Item -ItemType Directory -Force (Join-Path $env:USERPROFILE '.omnikom-kit') | Out-Null
[IO.File]::WriteAllText((Join-Path $env:USERPROFILE '.omnikom-kit\e2e-hold'), (Get-Date).ToUniversalTime().ToString('o'), $utf8)
# --- end before C1

# --- boot: the two bootstrap runs (C1, C11)
$bootArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$env:TEMP\kit-bootstrap.ps1", '-Workspace', $ws, '-Ref', $p.ref, '-ProfileBundle', 'C:\kit-out\sync-origin.git', '-HeadPack', 'C:\kit-in\head-pack.json.gz', '-NoSignIn')
# one command line for Run-Capped: the workspace holds a space. A hang, or a process left on the pipe, does not hold the run.
$bootLine = ($bootArgs | ForEach-Object { if ("$_" -match '\s') { "`"$_`"" } else { "$_" } }) -join ' '
$bootSec = 1800; $boot2Sec = 900   # the first run installs every tool; the second changes nothing
# --- end boot

# C0: the in map is read-only
$script:c0 = 'C:\kit-in\w.txt'
Check 'C0' { $script:c0 = 'C:\kit-out\w.txt' } {
  try { Set-Content -Path $script:c0 -Value x -ErrorAction Stop } catch { return 'ro-write-denied' }
  throw "write to $($script:c0) succeeded"
} { Remove-Item C:\kit-out\w.txt -Force -ErrorAction SilentlyContinue }

# C1: fetch bootstrap.ps1 at the ref and run it (not plantable after C1: the red run is --ref 5a3615a, a 404)
Check 'C1' $null {
  $url = "https://raw.githubusercontent.com/Omnikom-platform/omnikom-platform/$($p.ref)/tools/kit/bootstrap.ps1"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$env:TEMP\kit-bootstrap.ps1" -TimeoutSec 120 -ErrorAction Stop
  $r = Run-Capped 'powershell.exe' $bootLine '' $bootSec
  Set-Content "C:\kit-out\bootstrap-1-$stamp.txt" $r.out
  Need ($r.code -eq 0) "bootstrap exit $($r.code): $(Why $r.out)"
  'bootstrap exit 0'
} $null
# this process started before bootstrap installed git, node, gh and claude: read the registry PATH now (C3..C13 call them)
Update-PathNow

# C2: tool versions on the registry PATH. The minima equal bootstrap.ps1's and kit doctor's (plan 4.7; claude pinned 2.1.341).
$min = @{ node = [version]'24.22.1'; git = [version]'2.56.1'; gh = [version]'2.92.0'; gitleaks = [version]'8.30.1'; claude = [version]'2.1.341' }
$userPathBefore = [Environment]::GetEnvironmentVariable('Path', 'User')
Check 'C2' {
  New-Item -ItemType Directory -Force C:\kit-stub | Out-Null; Set-Content C:\kit-stub\node.cmd "@echo off`r`necho v20.0.0"
  [Environment]::SetEnvironmentVariable('Path', 'C:\kit-stub;' + $userPathBefore, 'User')
} {
  Update-PathNow; $ev = @()
  foreach ($t in Get-ToolVersions) {
    Need ($t.v -and $t.v -ge $min[$t.n]) "$($t.n) $($t.v) below $($min[$t.n]) (line: $($t.line))"
    $ev += "$($t.n) $($t.v)"
  }
  $ev -join ', '
} { [Environment]::SetEnvironmentVariable('Path', $userPathBefore, 'User'); Remove-Item C:\kit-stub -Recurse -Force -ErrorAction SilentlyContinue; Update-PathNow }

# C3: the profile clone is at profileSha and clean
Check 'C3' { Add-Content (Join-Path $claude 'CLAUDE.md') 'x' } {
  $head = (& $git -C $claude rev-parse HEAD).Trim(); $dirty = @(& $git -C $claude status --porcelain)
  Need ($head -eq $p.profileSha) "HEAD $head != profileSha $($p.profileSha)"
  Need ($dirty.Count -eq 0) "$($dirty.Count) dirty line(s): $($dirty -join ' | ')"
  "HEAD $head, 0 dirty lines"
} { & $git -C $claude checkout -- CLAUDE.md }

# C4: code/main at the ref
$main = Join-Path $ws 'code\main'; $mainHead = (& $git -C $main rev-parse HEAD 2>$null)
Check 'C4' { & $git -C $main checkout -q --detach HEAD~1 } {
  $head = (& $git -C $main rev-parse HEAD).Trim()
  if ($p.ref -match '^[0-9a-f]{40}$') { Need ($head -eq $p.ref) "HEAD $head != ref $($p.ref)"; "HEAD $head = ref" }
  else {
    & $git -C $main merge-base --is-ancestor $p.mainSha HEAD; Need ($LASTEXITCODE -eq 0) "mainSha $($p.mainSha) is not an ancestor of HEAD $head"
    $remote = ((& $git ls-remote https://github.com/Omnikom-platform/omnikom-platform.git refs/heads/master) -split '\s+')[0]
    Need ($head -eq $remote) "HEAD $head != master now $remote"; "HEAD $head = master"
  }
} { & $git -C $main checkout -q --detach $mainHead }

# C5: machine.local.json
$mf = Join-Path $claude 'machine.local.json'; $mfText = if (Test-Path $mf) { [IO.File]::ReadAllText($mf) } else { '' }
Check 'C5' { $o = $mfText | ConvertFrom-Json; $o | Add-Member -NotePropertyName x -NotePropertyValue 'D:/y' -Force; [IO.File]::WriteAllText($mf, ($o | ConvertTo-Json -Depth 8)) } {
  $m = [IO.File]::ReadAllText($mf) | ConvertFrom-Json
  Need ($m.workspaceDir -eq ($ws -replace '\\', '/')) "workspaceDir $($m.workspaceDir)"
  Need (Test-Path -PathType Leaf $m.claudeExe) "claudeExe $($m.claudeExe) is not a file"
  Need (Test-Path -PathType Leaf $m.procExe) "procExe $($m.procExe) is not a file"
  Need ([bool]$m.kitDevice) 'kitDevice not set'
  $d = @($m.PSObject.Properties | Where-Object { "$($_.Value)" -like 'D:/*' } | ForEach-Object { $_.Name })
  Need ($d.Count -eq 0) "D:/ value in key(s) $($d -join ',')"
  "keys ok, kitDevice $($m.kitDevice)"
} { [IO.File]::WriteAllText($mf, $mfText) }

# C6: every pack entry at its target (POSITION.md is C7's), the agents junction readable
$node = 'node'
$packScript = "C:\kit-out\pack-list-$stamp.mjs"
Set-Content $packScript @'
import { readFileSync, writeFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
const pack = JSON.parse(gunzipSync(readFileSync('C:/kit-in/head-pack.json.gz')).toString('utf8'));
writeFileSync(process.argv[2], pack.files.map(f => f.area + '|' + f.rel + '|' + f.sha256).join('\n') + '\n');
const pos = pack.files.find(f => f.area === 'ws' && f.rel === 'head-of-operations/.claude/POSITION.md');
writeFileSync(process.argv[3], Buffer.from(pos.b64, 'base64'));
'@
$listFile = "C:\kit-out\pack-list-$stamp.txt"; $posFile = "C:\kit-out\pack-position-$stamp.md"
$null = Run-Capped $node ('"' + $packScript + '" "' + $listFile + '" "' + $posFile + '"') '' 120
$memKey = ($ws -replace '[^A-Za-z0-9]', '-'); $memMd = Join-Path $claude "projects\$memKey\memory\MEMORY.md"; $memBytes = if (Test-Path $memMd) { [IO.File]::ReadAllBytes($memMd) } else { $null }
Check 'C6' { if ($null -ne $memBytes -and $memBytes.Length -gt 0) { $b = [byte[]]$memBytes.Clone(); $b[0] = $b[0] -bxor 1 } else { $b = [byte[]]@(1); New-Item -ItemType Directory -Force (Split-Path $memMd) | Out-Null }; [IO.File]::WriteAllBytes($memMd, $b) } {
  $n = 0
  foreach ($row in (Get-Content -Encoding UTF8 $listFile)) {
    $a, $rel, $sha = $row -split '\|'
    if ($a -eq 'ws' -and $rel -eq 'head-of-operations/.claude/POSITION.md') { continue }
    $base = switch ($a) { 'memory' { Join-Path $claude "projects\$memKey\memory" } 'lean' { Join-Path $claude 'lean' } default { $ws } }
    $t = Join-Path $base ($rel -replace '/', '\')
    Need (Test-Path -LiteralPath $t) "missing $a $rel"
    $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $t).Hash.ToLower(); Need ($h -eq $sha) "sha differs: $a $rel"
    $n++
  }
  Need (Test-Path $memMd) 'projects\...\memory\MEMORY.md missing'
  Need (Test-Path -LiteralPath (Join-Path $ws '.claude\agents\tools-builder.md')) '.claude\agents\tools-builder.md not readable through the junction'
  "$n entries equal, MEMORY.md and the agents junction present"
} { if ($null -ne $memBytes) { [IO.File]::WriteAllBytes($memMd, $memBytes) } else { Remove-Item $memMd -Force -ErrorAction SilentlyContinue } }

# C7: RESUME-BRIEF.md, the launcher, POSITION.md
$brief = Join-Path $ws 'head-of-operations\.claude\RESUME-BRIEF.md'; $cmdf = Join-Path $ws 'resume\resume-head-new-device.cmd'; $posf = Join-Path $ws 'head-of-operations\.claude\POSITION.md'
$script:expLast = $p.positionLastLine
Check 'C7' { $script:expLast = $p.positionLastLine + ' X' } {
  $packPos = [IO.File]::ReadAllText($posFile); $lastH2 = @($packPos -split '\r?\n' | Where-Object { $_ -match '^## ' } | Select-Object -Last 1)[0]
  $b = [IO.File]::ReadAllText($brief)
  Need ($b.Contains($script:expLast)) "brief lacks the position last line: $($script:expLast)"
  Need ($lastH2 -and $b.Contains($lastH2)) "brief lacks the last '## ' line: $lastH2"
  Need ((Get-Item -LiteralPath $brief).Length -le 41000) "brief is $((Get-Item -LiteralPath $brief).Length) B (> 41000)"
  $model = ([IO.File]::ReadAllText((Join-Path $main 'tools\omnikom-cli\sessions\kinds.json')) | ConvertFrom-Json).head.model
  $c = [IO.File]::ReadAllText($cmdf)
  Need (-not $c.Contains('--resume')) 'launcher holds --resume'
  foreach ($need in 'set OMNIKOM_SESSION_KIND=head', ('cd /d "' + $ws + '"'), "--model $model", 'RESUME-BRIEF.md') { Need ($c.Contains($need)) "launcher lacks: $need" }
  $pos = [IO.File]::ReadAllText($posf); Need ($pos.StartsWith($packPos)) 'POSITION.md does not start with the pack copy'
  $extra = @(($pos.Substring($packPos.Length) -split '\r?\n') | Where-Object { $_ -ne '' }); Need ($extra.Count -eq 1 -and $extra[0] -match 'HEAD: fresh start on') "POSITION.md added $($extra.Count) line(s), want exactly 1 'HEAD: fresh start on'"
  "brief and launcher ok, model $model, 1 fresh-start line"
} $null

# C8: kit doctor by %USERPROFILE%\.omnikom-kit\kit.cmd (bootstrap B5 writes it there)
$procExe = $null; try { $procExe = ([IO.File]::ReadAllText($mf) | ConvertFrom-Json).procExe } catch { }
Check 'C8' { Rename-Item $procExe ($procExe + '.away') } {
  $kitCmd = Join-Path $env:USERPROFILE '.omnikom-kit\kit.cmd'
  $r = Run-Kit ('doctor --workspace "' + $ws + '"') $kitSec
  Need ($r.code -eq 0) "doctor exit $($r.code): $(Why $r.out)"
  'doctor exit 0'
} { Rename-Item ($procExe + '.away') (Split-Path $procExe -Leaf) }

# C9: no credentials inside
Check 'C9' { $env:GH_TOKEN = 'x' } {
  Need (-not (Test-Path (Join-Path $claude '.credentials.json'))) '.credentials.json exists'
  # a call that hit its cap (-1) says nothing about the sign-in
  foreach ($t in 'gh auth status', 'claude auth status') { $r = Run-Tool $t; Need ($r.code -gt 0) "$t exit $($r.code), want above 0: $(Why $r.out)" }
  $set = @('GH_TOKEN', 'GITHUB_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY' | Where-Object { [Environment]::GetEnvironmentVariable($_) }); Need ($set.Count -eq 0) "set: $($set -join ',')"
  'no credentials file; gh and claude not signed in; 4 env names empty'
} { Remove-Item Env:GH_TOKEN -ErrorAction SilentlyContinue }

# C10: the SessionStart startup commands of the cloned settings.json
$posHook = Get-ChildItem $claude -Recurse -Filter position-session-start.mjs -ErrorAction SilentlyContinue | Select-Object -First 1
$posHookBytes = if ($posHook) { [IO.File]::ReadAllBytes($posHook.FullName) } else { $null }
Check 'C10' { [IO.File]::WriteAllText($posHook.FullName, 'process.exit(1);' + [Environment]::NewLine) } {
  $bash = [Environment]::GetEnvironmentVariable('CLAUDE_CODE_GIT_BASH_PATH', 'User'); Need ($bash -and (Test-Path $bash)) "CLAUDE_CODE_GIT_BASH_PATH not a file: $bash"
  $s = [IO.File]::ReadAllText((Join-Path $claude 'settings.json')) | ConvertFrom-Json
  $cmds = @(); foreach ($e in @($s.hooks.SessionStart)) { if (-not $e.matcher -or "$($e.matcher)" -match 'startup') { foreach ($h in @($e.hooks)) { if ($h.command) { $cmds += $h.command } } } }
  $in = @{ cwd = ($ws -replace '\\', '/'); source = 'startup' } | ConvertTo-Json -Compress; $seen = @{}; $rec = @()
  foreach ($c in $cmds) {
    $r = Run-Capped $bash ('-c "' + ($c -replace '"', '\"') + '"') $in 30
    foreach ($k in 'position-session-start.mjs', 'cortex-session-start.mjs') { if ($c.Contains($k)) { $seen[$k] = $r.code } }
    $rec += "$(($c -split '\s+' | Select-Object -Last 1)) exit $($r.code)"
  }
  foreach ($k in 'position-session-start.mjs', 'cortex-session-start.mjs') { Need ($seen.ContainsKey($k)) "no startup command runs $k"; Need ($seen[$k] -eq 0) "$k exit $($seen[$k])" }
  "2 required hooks exit 0; all: $($rec -join '; ')"
} { [IO.File]::WriteAllBytes($posHook.FullName, $posHookBytes) }

# C11: bootstrap again is a no-op
$posBefore = if (Test-Path -LiteralPath $posf) { ([IO.File]::ReadAllText($posf) -split '\r?\n' | Where-Object { $_ -match 'HEAD: fresh start on' }).Count } else { -1 }
$statef = Join-Path $env:USERPROFILE '.omnikom-kit\state.json'
$stateBytes = if (Test-Path $statef) { [IO.File]::ReadAllBytes($statef) } else { $null }
Check 'C11' { Remove-Item $statef -Force } {
  $r = Run-Capped 'powershell.exe' $bootLine '' $boot2Sec; $out = $r.out; Set-Content "C:\kit-out\bootstrap-2-$stamp.txt" $out
  Need ($r.code -eq 0) "second bootstrap exit $($r.code): $(Why $out)"
  Need ($out -notmatch '(?m)installed') 'second bootstrap printed an "installed" line'
  Need ($out -match 'pack already applied') 'no "pack already applied" line'
  $n = ([IO.File]::ReadAllText($posf) -split '\r?\n' | Where-Object { $_ -match 'HEAD: fresh start on' }).Count; Need ($n -eq $posBefore -and $n -eq 1) "fresh start lines: $n (before $posBefore)"
  'exit 0, pack already applied, 1 fresh start line'
} { if ($null -ne $stateBytes) { [IO.File]::WriteAllBytes($statef, $stateBytes) } }

# C12: C:\kit-in is as at the start
Check 'C12' $null {
  $now = (Get-ChildItem C:\kit-in -Name | Sort-Object) -join ','; $want = $inStart; if ($mut -contains 'C12') { $want = $inStart + ',extra-name' }
  Need ($now -eq $want) "listing $now != $want"; "listing unchanged: $now"
} $null

# C13: pull only
$bundlePath = 'C:\kit-in\cortex-os.bundle'
Check 'C13' { & $git -C $claude remote set-url --push origin $bundlePath } {
  $push = (& $git -C $claude remote get-url --push origin).Trim(); Need ($push -eq 'no-push-kit-slice1') "push url $push"
  Need (-not (Get-ScheduledTask -TaskName cortex-os-sync-push -ErrorAction SilentlyContinue)) 'task cortex-os-sync-push exists'
  $skip = [Environment]::GetEnvironmentVariable('CLAUDE_SYNC_SKIP', 'User'); Need ($skip -eq '1') "CLAUDE_SYNC_SKIP=$skip"
  'push url no-push-kit-slice1, no sync task, CLAUDE_SYNC_SKIP=1'
} { & $git -C $claude remote set-url --push origin no-push-kit-slice1 }

# --- paths of the slice 2a checks (script level)
$main = Join-Path $ws 'code\main'; $mf = Join-Path $claude 'machine.local.json'
$memDir = Join-Path $claude ('projects\' + ($ws -replace '[^A-Za-z0-9]', '-') + '\memory'); $memMd = Join-Path $memDir 'MEMORY.md'
$kitDir = Join-Path $env:USERPROFILE '.omnikom-kit'; $kitCmd = Join-Path $kitDir 'kit.cmd'
# --- end paths

# C14: setup.ps1 step 2 writes machine.local.json without a BOM
$script:plantC14 = $false
Check 'C14' { $script:plantC14 = $true } {
  $setup = Join-Path $claude 'bootstrap\setup.ps1'; Need (Test-Path -LiteralPath $setup) 'bootstrap\setup.ps1 is absent'
  $src = [IO.File]::ReadAllText($setup); $a = $src.IndexOf('# 2. machine.local.json'); $b = $src.IndexOf('# 3. Skill junctions')
  Need ($a -ge 0 -and $b -gt $a) 'the step 2 block is not in setup.ps1'
  Need (Test-Path -LiteralPath $mf) 'machine.local.json is absent'
  $away = $mf + '.c14-away'; Move-Item -LiteralPath $mf -Destination $away -Force -ErrorAction Stop
  try {
    $ps1 = Join-Path $env:TEMP 'kit-c14-step2.ps1'
    $head = @('$ErrorActionPreference = ''Stop''', '$claude = Join-Path $env:USERPROFILE ''.claude''', '$say = { param($m) Write-Host "[cortex-os] $m" }', '$DryRun = $false') -join "`r`n"
    [IO.File]::WriteAllText($ps1, $head + "`r`n" + $src.Substring($a, $b - $a), (New-Object Text.UTF8Encoding $true))
    $r = Run-Capped 'powershell.exe' ('-NoProfile -ExecutionPolicy Bypass -File "' + $ps1 + '"') '' 120
    Need ($r.code -eq 0) "step 2 exit $($r.code): $(Why $r.out)"
    Need (Test-Path -LiteralPath $mf) 'step 2 wrote no machine.local.json'
    if ($script:plantC14) { [IO.File]::WriteAllBytes($mf, [byte[]](@(239, 187, 191) + [IO.File]::ReadAllBytes($mf))) }
    $by = [IO.File]::ReadAllBytes($mf)
    Need (-not ($by.Length -ge 3 -and $by[0] -eq 239 -and $by[1] -eq 187 -and $by[2] -eq 191)) 'BOM (EF BB BF) at the start of the new file'
    $r = Run-Capped $node ('-e "JSON.parse(require(''fs'').readFileSync(process.argv[1],''utf8''))" "' + $mf + '"') '' 60
    Need ($r.code -eq 0) "JSON.parse exit $($r.code): $(Why $r.out)"
    "no BOM, JSON.parse ok, $($by.Length) B"
  } finally { Move-Item -LiteralPath $away -Destination $mf -Force }
} { $script:plantC14 = $false }

# C15: drive-install.ps1 -NoWait installs Google Drive from Google's own installer
$notGoogle = ''; try { if ([IO.File]::ReadAllText((Join-Path $main 'tools\kit\bootstrap.ps1')) -match "n='git';[^\r\n]*url='([^']+)'") { $notGoogle = $Matches[1] } } catch { }
Check 'C15' { Need $notGoogle 'no PortableGit url in bootstrap.ps1'; $env:KIT_DRIVE_URL = $notGoogle } {
  $drive = Join-Path $main 'tools\kit\drive-install.ps1'; Need (Test-Path -LiteralPath $drive) 'tools\kit\drive-install.ps1 is absent'
  $r = Run-Capped 'powershell.exe' ('-NoProfile -ExecutionPolicy Bypass -File "' + $drive + '" -NoWait') '' 900   # above the script's own waits (600 + 120 s)
  Need ($r.code -eq 0) "drive-install.ps1 exit $($r.code): $(Why $r.out)"
  $fs = Get-ChildItem -Path 'C:\Program Files\Google\Drive File Stream\*\GoogleDriveFS.exe' -ErrorAction SilentlyContinue | Sort-Object { $_.Directory.Name } | Select-Object -Last 1
  Need $fs 'GoogleDriveFS.exe is not under Program Files'
  $sig = Get-AuthenticodeSignature -FilePath $fs.FullName
  Need ($sig.Status -eq 'Valid' -and "$($sig.SignerCertificate.Subject)" -cmatch '(^|, )O=Google LLC(,|$)') "signer $($sig.SignerCertificate.Subject) (status $($sig.Status))"
  "GoogleDriveFS $($fs.VersionInfo.FileVersion), signed by Google LLC"
} { Remove-Item Env:KIT_DRIVE_URL -ErrorAction SilentlyContinue; Remove-Item (Join-Path $env:TEMP 'GoogleDriveSetup.exe') -Force -ErrorAction SilentlyContinue }

# C16: the cortex index builds and finds
$modules = Join-Path $claude 'node_modules'
Check 'C16' { Rename-Item -LiteralPath $modules -NewName 'node_modules.away' -ErrorAction Stop } {
  $idx = Join-Path $claude 'scripts\cortex-index.mjs'; Need (Test-Path -LiteralPath $idx) 'scripts\cortex-index.mjs is absent'
  $r = Run-Capped $node ('"' + $idx + '" index') '' 300; Need ($r.code -eq 0) "index exit $($r.code): $(Why $r.out)"
  $r = Run-Capped $node ('"' + $idx + '" find "kit"') '' 300; Need ($r.code -eq 0) "find exit $($r.code): $(Why $r.out)"
  $found = 0; if ($r.out -match '(?s)(\[\s*\{.*\}\s*\])') { $rows = $Matches[1] | ConvertFrom-Json; $found = @($rows).Count }
  Need ($found -ge 1) "find gave no result: $(Why $r.out)"
  "index ok, find kit gave $found result(s)"
} { Rename-Item -LiteralPath ($modules + '.away') -NewName 'node_modules' -ErrorAction Stop }

# C17: every MCP server spec is pinned
$pinScript = 'C:\kit-out\mcp-pins-' + $stamp + '.mjs'
Set-Content -Encoding ASCII $pinScript @'
import { readFileSync, existsSync } from 'node:fs';
const [cfg, ps1] = process.argv.slice(2), bad = [], specs = [];
if (existsSync(cfg)) {
  const j = JSON.parse(readFileSync(cfg, 'utf8').replace(/^\uFEFF/, ''));
  for (const m of [j.mcpServers, ...Object.values(j.projects || {}).map(p => p && p.mcpServers)])
    for (const [n, s] of Object.entries(m || {})) for (const a of s.args || []) if (String(a).includes('@latest')) bad.push('@latest in ' + n + ': ' + a);
}
for (const line of readFileSync(ps1, 'utf8').split(/\r?\n/)) {
  if (/^\s*#/.test(line)) continue;
  for (const m of line.matchAll(/\bnpx(?:\.cmd)?\s+(?:(?:-y|--yes)\s+)?["']?([^\s"'`]+)/g)) {
    specs.push(m[1]);
    if (!/.@\d+\.\d+\.\d+$/.test(m[1]) || m[1].startsWith('@playwright/mcp')) bad.push('not allowed in mcp.ps1: ' + m[1]);
  }
}
if (!specs.length) bad.push('no npx spec in mcp.ps1');
console.log(bad.length ? 'error: ' + bad.join('; ') : 'specs ' + specs.join(', '));
process.exit(bad.length ? 1 : 0);
'@
Check 'C17' {
  $r = Run-Capped $env:ComSpec '/d /s /c "claude mcp add --scope user plantx -- cmd /c npx -y x@latest"' '' 120; Need ($r.code -eq 0) "claude mcp add exit $($r.code): $(Why $r.out)"
} {
  $r = Run-Capped $node ('"' + $pinScript + '" "' + (Join-Path $env:USERPROFILE '.claude.json') + '" "' + (Join-Path $claude 'bootstrap\mcp.ps1') + '"') '' 60
  Need ($r.code -eq 0) "MCP pins: $(Why $r.out)"
  "no @latest; $($r.out.Trim())"
} { $r = Run-Capped $env:ComSpec '/d /s /c "claude mcp remove --scope user plantx"' '' 120; Need ($r.code -eq 0) "claude mcp remove exit $($r.code)" }

# C18: the rotation of a 4 MB head file loses nothing
$rotDir = 'C:\rot-ws\head-of-operations\.claude'; $rotPos = $rotDir + '\POSITION.md'; $rotFix = 'C:\kit-in\position-fixture.md'
try { New-Item -ItemType Directory -Force $rotDir -ErrorAction Stop | Out-Null; Copy-Item -LiteralPath $rotFix -Destination $rotPos -Force -ErrorAction Stop } catch { }
$script:c18h = $null
# the plant: a handle without delete share, so the rename of step 4 fails
Check 'C18' { $script:c18h = [IO.File]::Open($rotPos, 'Open', 'Read', 'Read') } {
  Need (Test-Path -LiteralPath $rotPos) 'the rotation fixture was not copied'
  $r = Run-Kit 'position rotate --workspace "C:\rot-ws"' 300
  Need ($r.code -eq 0) "rotate exit $($r.code): $(Why $r.out)"
  Need ($r.out -match 'byte-equal') 'no integrity "byte-equal" line'
  $fix = [IO.File]::ReadAllBytes($rotFix); $kept = [IO.File]::ReadAllBytes($rotPos)
  $p1 = [Array]::IndexOf($kept, [byte]10); $p2 = [Array]::IndexOf($kept, [byte]10, $p1 + 1); $p3 = [Array]::IndexOf($kept, [byte]10, $p2 + 1)
  Need ($p1 -ge 0 -and $p2 -gt $p1 -and $p3 -gt $p2) 'the kept file has fewer than 3 lines'
  $rest = $kept.Length - $p3 - 1; Need ($rest -le 64000) "kept tail $rest B (> 64000)"
  $arcs = @(Get-ChildItem -LiteralPath ($rotDir + '\position-archive') -Filter 'POSITION-*.md' -ErrorAction SilentlyContinue); Need ($arcs.Count -eq 1) "$($arcs.Count) archive file(s), want 1"
  $arc = [IO.File]::ReadAllBytes($arcs[0].FullName)
  $ms = New-Object IO.MemoryStream; $ms.Write($kept, 0, $p2 + 1); $ms.Write($arc, 0, $arc.Length); $ms.Write($kept, $p3 + 1, $rest)
  $h = [Security.Cryptography.SHA256]::Create()
  Need ([BitConverter]::ToString($h.ComputeHash($ms.ToArray())) -eq [BitConverter]::ToString($h.ComputeHash($fix))) 'archive plus kept do not rebuild the fixture (sha differs)'
  $lastH = @([Text.Encoding]::UTF8.GetString($fix) -split '\r?\n' | Where-Object { $_.StartsWith('## ') })[-1]
  Need ([Text.Encoding]::UTF8.GetString($kept, $p2 + 1, $p3 - $p2).TrimEnd().EndsWith($lastH)) "the pointer line does not carry the last heading: $lastH"
  "kept $($kept.Length) B, archive $($arc.Length) B, together byte-equal to the fixture"
} { if ($script:c18h) { $script:c18h.Dispose() }; $script:c18h = $null }
Remove-Item 'C:\rot-ws' -Recurse -Force -ErrorAction SilentlyContinue

# C19: the memory guard warns on both write paths
$guard = Join-Path $claude 'hooks\memory-guard.mjs'; $cleanup = Join-Path $ws 'head-of-operations\memory-cleanup-list.md'
$ledger = Join-Path $claude 'state\memory-guard-ledger.json'
$c19mem = $null; $c19list = $null; $c19mf = $null
if (Test-Path -LiteralPath $memMd) { $c19mem = [IO.File]::ReadAllBytes($memMd) }
if (Test-Path -LiteralPath $cleanup) { $c19list = [IO.File]::ReadAllBytes($cleanup) }
if (Test-Path -LiteralPath $mf) { $c19mf = [IO.File]::ReadAllBytes($mf) }
Check 'C19' {
  $o = [IO.File]::ReadAllText($mf) | ConvertFrom-Json; $o | Add-Member -NotePropertyName workspaceDir -NotePropertyValue 'C:/Other' -Force
  [IO.File]::WriteAllText($mf, ($o | ConvertTo-Json -Depth 8))
} {
  Need (Test-Path -LiteralPath $guard) 'hooks\memory-guard.mjs is absent'
  Need (Test-Path -LiteralPath $memMd) 'MEMORY.md is absent'
  try {
    Remove-Item -LiteralPath $ledger -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $cleanup) { [IO.File]::WriteAllText($cleanup, '') }
    $r = Run-Capped $node ('"' + $guard + '" --session-start') '' 60; Need ($r.code -eq 0) "baseline run exit $($r.code): $(Why $r.out)"
    $long = 'x' * 200
    [IO.File]::AppendAllText($memMd, "`n- $long`n")
    $payload = @{ hook_event_name = 'PostToolUse'; tool_name = 'Write'; tool_input = @{ file_path = $memMd } } | ConvertTo-Json -Compress
    $r = Run-Capped $node ('"' + $guard + '"') $payload 60; $said = Get-Context $r.out
    Need ($r.code -eq 0 -and $said -match 'long' -and $said -match 'MEMORY\.md') "no warning after a tool write (exit $($r.code), context '$said')"
    Need ([IO.File]::ReadAllText($memMd).Contains($long)) 'the written line is gone'
    Add-Content -LiteralPath $memMd -Value ('- ' + ('z' * 200)) -Encoding ASCII
    $r = Run-Capped $node ('"' + $guard + '" --session-start') '' 60; $said = Get-Context $r.out
    Need ($r.code -eq 0 -and $said -match 'long' -and $said -match 'MEMORY\.md') "no warning at session start after a shell write (exit $($r.code), context '$said')"
    $rows = 0; if (Test-Path -LiteralPath $cleanup) { $rows = @([IO.File]::ReadAllLines($cleanup) | Where-Object { $_ -match '\|\s*MEMORY\.md\s*\|\s*long' }).Count }
    Need ($rows -eq 1) "rows $rows for the long line of MEMORY.md (want 1)"
    'both write paths warned; 1 long row for MEMORY.md'
  } finally {
    if ($null -ne $c19mem) { [IO.File]::WriteAllBytes($memMd, $c19mem) }
    if ($null -ne $c19list) { [IO.File]::WriteAllBytes($cleanup, $c19list) } else { Remove-Item -LiteralPath $cleanup -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $ledger -Force -ErrorAction SilentlyContinue
  }
} { if ($null -ne $c19mf) { [IO.File]::WriteAllBytes($mf, $c19mf) } }

# C20: kit update by the working-tree kit (never kit.cmd) makes the slot again
$c20Sha = ''; try { $c20Sha = "$(& $git -C $main rev-parse HEAD)".Trim() } catch { }
$kitCli = Join-Path $main 'tools\kit\cli.mjs'
$fewer = ''; try { $fewer = (@(Get-Content -LiteralPath (Join-Path $main 'tools\kit\slot-paths.txt') -ErrorAction Stop | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') -and $_ -ne 'tools/omnikom-cli/lib' }) -join ',') } catch { }
Check 'C20' { $env:KIT_UPDATE_SLOT_PATHS = $fewer } {
  Need ($c20Sha -match '^[0-9a-f]{40}$') "no 40-hex HEAD of the working tree (got '$c20Sha')"
  Remove-Item -LiteralPath (Join-Path $kitDir 'current.txt') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $kitDir ('bin\' + $c20Sha)) -Recurse -Force -ErrorAction SilentlyContinue
  $r = Run-Capped $node ('"' + $kitCli + '" update ' + "--ref $c20Sha") '' 600
  Need ($r.code -eq 0 -and $r.out.Contains("kit updated none -> $c20Sha")) "update exit $($r.code): $(Why $r.out)"
  Need ([IO.File]::ReadAllText($kitCmd).Contains('bin\' + $c20Sha + '\')) "kit.cmd does not name the slot $c20Sha"
  $r = Run-Kit 'selftest' 300; Need ($r.code -eq 0 -and $r.out -match '(?m)^selftest PASS') "selftest exit $($r.code): $(Why $r.out)"
  $r = Run-Kit ('doctor --workspace "' + $ws + '"') 300; Need ($r.code -eq 0) "doctor exit $($r.code): $(Why $r.out)"
  Need (Get-ScheduledTask -TaskName omnikom-kit-hourly -ErrorAction SilentlyContinue) 'task omnikom-kit-hourly does not exist'
  "slot $c20Sha"
} {
  Remove-Item Env:KIT_UPDATE_SLOT_PATHS -ErrorAction SilentlyContinue
  $r = Run-Capped $node ('"' + $kitCli + '" update ' + "--ref $c20Sha") '' 600; Need ($r.code -eq 0) "update exit $($r.code): $(Why $r.out)"
}

# C22: two-machine profile sync
$other = 'C:\other'
if (-not (Test-Path -LiteralPath $other)) { & $git clone -q 'C:\kit-out\sync-origin.git' $other 2>&1 | Out-Null }
# the harness's own commits carry their own identity; nothing is set globally (the product's identity is its own job)
function Commit-Harness([string]$repo, [string]$name, [string]$text) {
  [IO.File]::WriteAllText((Join-Path $repo $name), $text + "`n")
  $o = & $git -C $repo add -f -- $name 2>&1 | Out-String; Need ($LASTEXITCODE -eq 0) "git add $name : $(Why $o)"
  $o = & $git -C $repo -c user.name=kit-e2e -c user.email=kit-e2e@local commit -q -m "kit e2e $name" 2>&1 | Out-String; Need ($LASTEXITCODE -eq 0) "git commit $name : $(Why $o)"
}
function Send-Other([string]$name, [string]$text) {
  & $git -C $other fetch -q origin 2>&1 | Out-Null; & $git -C $other reset -q --hard origin/main 2>&1 | Out-Null
  Commit-Harness $other $name $text
  $o = & $git -C $other push -q origin HEAD:main 2>&1 | Out-String; Need ($LASTEXITCODE -eq 0) "push of $name : $(Why $o)"
}
$syncNote = Join-Path $claude 'state\sync-conflict.txt'
Check 'C22' { Send-Other 'mine.md' "from the other machine $stamp" } {
  $r = Run-Kit 'profile-sync --enable' 300; Need ($r.code -eq 0) "profile-sync exit $($r.code): $(Why $r.out)"
  # the hourly task must not run inside this check: it would hold .sync.lock and our run would do nothing
  Stop-ScheduledTask -TaskName cortex-os-sync-push -ErrorAction SilentlyContinue
  Disable-ScheduledTask -TaskName cortex-os-sync-push -ErrorAction SilentlyContinue | Out-Null
  $lock = Join-Path $claude '.sync.lock'; $end = (Get-Date).AddSeconds(120)
  while ((Test-Path -LiteralPath $lock) -and (Get-Date) -lt $end) { Start-Sleep -Seconds 2 }
  Need (-not (Test-Path -LiteralPath $lock)) '.sync.lock is still held'
  $skip = [Environment]::GetEnvironmentVariable('CLAUDE_SYNC_SKIP', 'User')
  if ($skip) { $env:CLAUDE_SYNC_SKIP = $skip } else { Remove-Item Env:CLAUDE_SYNC_SKIP -ErrorAction SilentlyContinue }
  & $git -C $claude fetch -q origin 2>&1 | Out-Null; $base = "$(& $git -C $claude rev-parse origin/main)".Trim()
  Send-Other 'other.md' "from the other machine $stamp"
  Commit-Harness $claude 'mine.md' "from this machine $stamp"
  Remove-Item -LiteralPath $syncNote -Force -ErrorAction SilentlyContinue
  $r = Run-Capped $node ('"' + (Join-Path $claude 'hooks\sync-push.mjs') + '"') '' 180
  if (Test-Path -LiteralPath $syncNote) {
    $t = [IO.File]::ReadAllText($syncNote)
    if ($t -match 'mine\.md') { throw 'CONFLICT in mine.md (sync-conflict.txt)' }
    throw "the sync stopped; its note says: $t"
  }
  $last = (@(Get-Content -LiteralPath (Join-Path $claude 'learning\sync.log') -ErrorAction SilentlyContinue | Select-Object -Last 2) -join ' | ')
  Need ($r.code -eq 0) "sync-push exit $($r.code): $last"
  & $git -C $claude fetch -q origin 2>&1 | Out-Null
  $files = @(& $git -C $claude ls-tree --name-only origin/main)
  Need ($files -contains 'other.md' -and $files -contains 'mine.md') "origin main lacks other.md or mine.md; sync log: $last"
  $merges = @(& $git -C $claude rev-list --merges "$base..origin/main").Count; Need ($merges -eq 0) "origin main is not linear: $merges merge commit(s)"
  'origin main holds other.md and mine.md, linear, no conflict note'
} {
  & $git -C $claude rebase --abort 2>&1 | Out-Null
  & $git -C $claude fetch -q origin 2>&1 | Out-Null
  $o = & $git -C $claude reset -q --hard origin/main 2>&1 | Out-String; Need ($LASTEXITCODE -eq 0) "reset exit $($LASTEXITCODE): $(Why $o)"
  Remove-Item -LiteralPath $syncNote -Force -ErrorAction SilentlyContinue
}

# C23: secrets round trip, fake values made at run time
$secScript = 'C:\kit-out\secrets-trip-' + $stamp + '.mjs'
Set-Content -Encoding ASCII $secScript @'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
const [mod, src, out, dst, device, flip] = process.argv.slice(2);
const { exportSecrets, importSecrets, D8_NAMES } = await import(pathToFileURL(mod).href);
for (const n of D8_NAMES) { const f = join(src, n); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, 'KIT_E2E_FAKE=' + randomBytes(16).toString('hex') + '\n'); }
const deps = { isRemovable: () => true, readPass: () => 'kit-e2e-pass', device, now: () => new Date() };
const { file, count } = exportSecrets({ ws: src, to: out, device }, deps);
if (flip) { const d = JSON.parse(readFileSync(file, 'utf8')); const b = Buffer.from(d.ct, 'base64'); b[0] ^= 1; d.ct = b.toString('base64'); writeFileSync(file, JSON.stringify(d)); }
try { importSecrets({ ws: dst, file }, deps); } catch (e) { console.log('exit 3 import: ' + e.message); process.exit(3); }
for (const n of D8_NAMES) if (!readFileSync(join(src, n)).equals(readFileSync(join(dst, n)))) { console.log('error: a file differs after import: ' + n); process.exit(1); }
if (existsSync(file)) { console.log('error: the .enc file is still there'); process.exit(1); }
console.log(count + ' files equal after import, .enc deleted');
'@
$script:plantC23 = $false
Check 'C23' { $script:plantC23 = $true } {
  $cur = "$(Get-Content -LiteralPath (Join-Path $kitDir 'current.txt') -ErrorAction SilentlyContinue)".Trim()
  $mod = Join-Path $kitDir ('bin\' + $cur + '\tools\kit\secrets.mjs'); Need ($cur -and (Test-Path -LiteralPath $mod)) 'secrets.mjs is not in the slot'
  $dev = ([IO.File]::ReadAllText($mf) | ConvertFrom-Json).kitDevice; Need $dev 'kitDevice not set'
  $flip = if ($script:plantC23) { ' --flip-one-byte' } else { '' }
  try {
    $r = Run-Capped $node ('"' + $secScript + '" "' + $mod + '" "C:\sec-src" "C:\sec-out" "C:\sec-in" "' + $dev + '"' + $flip) '' 300
    Need ($r.code -eq 0) "round trip exit $($r.code): $(Why $r.out)"
    # the command line has no environment switch: without a keyboard it refuses
    $env:KIT_SECRETS_REMOVABLE_OK = '1'; $env:KIT_SECRETS_PASS_FILE = 'C:\sec-src\pass.txt'
    [IO.File]::WriteAllText('C:\sec-src\pass.txt', 'kit-e2e-pass')
    $r2 = Run-Kit ('secrets export --to "C:\sec-x" --device ' + $dev) 120
    Need ($r2.code -eq 3) "export without a keyboard: exit $($r2.code), want 3: $(Why $r2.out)"
    "$($r.out.Trim()); CLI export without a keyboard exit 3"
  } finally {
    Remove-Item Env:KIT_SECRETS_REMOVABLE_OK, Env:KIT_SECRETS_PASS_FILE -ErrorAction SilentlyContinue
    foreach ($d in 'C:\sec-src', 'C:\sec-out', 'C:\sec-in', 'C:\sec-x') { Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue }
  }
} { $script:plantC23 = $false }

# C24: a second head pack merges three ways
$pack2 = 'C:\kit-in\head-pack-2.json.gz'; $c24 = $p.c24
# params c24: packNote and localNote are paths under the memory dir; mark is text the second pack adds to packNote
$packNote = ''; $localNote = ''
if ($c24) { $packNote = Join-Path $memDir ("$($c24.packNote)" -replace '^memory[\\/]', ''); $localNote = Join-Path $memDir ("$($c24.localNote)" -replace '^memory[\\/]', '') }
$c24saved = @{}; foreach ($f in $packNote, $localNote, (Join-Path $kitDir 'state.json')) { if ($f -and (Test-Path -LiteralPath $f -PathType Leaf)) { $c24saved[$f] = [IO.File]::ReadAllBytes($f) } }
Check 'C24' { [IO.File]::AppendAllText($packNote, "`nKIT-E2E-PLANT $stamp`n") } {
  Need ($c24 -and $c24.packNote -and $c24.localNote -and $c24.mark) 'params c24 {packNote, localNote, mark} is absent'
  Need (Test-Path -LiteralPath $pack2) 'head-pack-2.json.gz is absent'
  Need ((Test-Path -LiteralPath $packNote) -and (Test-Path -LiteralPath $localNote)) 'a c24 note is absent'
  $mine = "KIT-E2E-LOCAL $stamp"
  [IO.File]::AppendAllText($localNote, "`n$mine`n")
  $r = Run-Kit ('apply-pack --file "' + $pack2 + '" --workspace "' + $ws + '"') 300
  Need ($r.code -eq 0) "apply-pack exit $($r.code): $(Why $r.out)"
  Need ([IO.File]::ReadAllText($packNote).Contains("$($c24.mark)")) "the note of the pack was not taken: $(Why $r.out)"
  Need ([IO.File]::ReadAllText($localNote).Contains($mine)) 'the local note lost its change'
  'the note of the second pack taken, the local note kept'
} { foreach ($f in $c24saved.Keys) { [IO.File]::WriteAllBytes($f, $c24saved[$f]) } }

# C25: memory dupes with the real model
Remove-Item 'C:\dupes-work' -Recurse -Force -ErrorAction SilentlyContinue
try { Copy-Item -LiteralPath 'C:\kit-in\dupes' -Destination 'C:\dupes-work' -Recurse -Force -ErrorAction Stop } catch { }
Check 'C25' { [IO.File]::WriteAllText('C:\dupes-work\b.md', "Sea freight is billed by the cubic metre, with a minimum of one, and customs fees come on top.`n") } {
  Need (Test-Path -LiteralPath 'C:\dupes-work\b.md') 'the dupes fixture was not copied'
  $r = Run-Kit 'memory dupes --dir "C:\dupes-work" --threshold 0.9' 600
  Need ($r.code -eq 0) "dupes exit $($r.code): $(Why $r.out)"
  Need ($r.out -match 'memory dupes: (\d+) pair\(s\)') "no pair count: $(Why $r.out)"; $n = [int]$Matches[1]
  Need ($n -gt 0) '0 pairs named: the near-same pair was not found'
  $pairs = @($r.out -split '\r?\n' | Where-Object { $_ -match ' ~ ' })
  Need ($n -eq 1 -and $pairs.Count -eq 1 -and $pairs[0] -match '(^| ~ )b\.md ') "$n pairs named, want the one with b.md: $($pairs -join ' | ')"
  "1 pair named: $($pairs[0].Trim())"
} { Copy-Item -LiteralPath 'C:\kit-in\dupes\b.md' -Destination 'C:\dupes-work\b.md' -Force }

# C26: the role pack reaches a builder subagent
$route = Join-Path $claude 'hooks\memory-route.mjs'; $topic = Join-Path $memDir 'topics\builder.md'
$c26old = $null; if (Test-Path -LiteralPath $topic) { $c26old = [IO.File]::ReadAllBytes($topic) }
$c26mark = "KIT-E2E-PACK $stamp"
New-Item -ItemType Directory -Force (Split-Path $topic) | Out-Null; [IO.File]::WriteAllText($topic, "$c26mark`n- fixture line`n")
function Restore-C26 { if ($null -ne $c26old) { [IO.File]::WriteAllBytes($topic, $c26old) } else { Remove-Item -LiteralPath $topic -Force -ErrorAction SilentlyContinue } }
Check 'C26' { Remove-Item -LiteralPath $topic -Force } {
  try {
    Need (Test-Path -LiteralPath $route) 'hooks\memory-route.mjs is absent'
    $payload = @{ hook_event_name = 'SubagentStart'; agent_type = 'platform-builder'; cwd = ($ws -replace '\\', '/') } | ConvertTo-Json -Compress
    $r = Run-Capped $node ('"' + $route + '"') $payload 60; $said = Get-Context $r.out
    Need ($r.code -eq 0 -and $said.Contains($c26mark)) "no context with the fixture line, an empty pack (exit $($r.code), context '$said')"
    'SubagentStart context holds the builder pack'
  } finally { Restore-C26 }
} { Restore-C26 }

# --- summary
Remove-Item -LiteralPath (Join-Path $env:USERPROFILE '.omnikom-kit\e2e-hold') -Force -ErrorAction SilentlyContinue
$n = if ($p.checkIds) { @($p.checkIds).Count } else { 0 }
if ($n -gt 0 -and $mut.Count -eq 0 -and $passed -eq $n) { Add-Line "SANDBOX PASS $n/$n" } else { Add-Line "SANDBOX FAIL $passed/$n" }
Copy-Item $log "C:\kit-out\done-$stamp.txt"
Stop-Transcript | Out-Null
shutdown /s /t 10
