# run-e2e.ps1: the 14 checks C0..C13 of the kit end-to-end test, run in Windows Sandbox as WDAGUtilityAccount (plan sec. 6).
# Reads C:\kit-in\params.json. For each id in params.mutate it plants that check's fault just before the check and undoes it just
# after, so plants never meet. Writes C:\kit-out\result-<stamp>.log ("PASS|FAIL Cn <evidence>" lines, then the summary line),
# copies it to done-<stamp>.txt, then shuts the sandbox down.
$ErrorActionPreference = 'Continue'
$p = Get-Content -Raw -Encoding UTF8 C:\kit-in\params.json | ConvertFrom-Json  # 5.1 reads a BOM-less file as ANSI without -Encoding
$stamp = $p.stamp; $mut = @($p.mutate)
$log = "C:\kit-out\result-$stamp.log"
Start-Transcript -Path "C:\kit-out\transcript-$stamp.txt" | Out-Null
$ws = 'C:\Omnikom Platform'; $claude = Join-Path $env:USERPROFILE '.claude'; $inStart = (Get-ChildItem C:\kit-in -Name | Sort-Object) -join ','
$passed = 0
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
    $n, $a = $t -split ' '
    $line = @(& $n $a 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -match '\d+\.\d+' })[0]
    [pscustomobject]@{ n = $n; v = (Ver $line); line = $line }
  }
}
# the registry PATH, as a new powershell sees it (the same rule as bootstrap.ps1 Update-PathNow)
function Update-PathNow { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + (Join-Path $env:USERPROFILE '.local\bin') }
function Run-Capped([string]$exe, [string]$argLine, [string]$stdin, [int]$sec) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = $exe; $psi.Arguments = $argLine
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false
  $pr = [System.Diagnostics.Process]::Start($psi); $pr.StandardInput.Write($stdin); $pr.StandardInput.Close()
  $o = $pr.StandardOutput.ReadToEndAsync(); $e = $pr.StandardError.ReadToEndAsync()
  if (-not $pr.WaitForExit($sec * 1000)) { $pr.Kill(); return @{ code = -1; out = 'timeout' } }
  return @{ code = $pr.ExitCode; out = ($o.Result + $e.Result) }
}
$git = 'git'
$bootArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$env:TEMP\kit-bootstrap.ps1", '-Workspace', $ws, '-Ref', $p.ref, '-ProfileBundle', 'C:\kit-in\cortex-os.bundle', '-HeadPack', 'C:\kit-in\head-pack.json.gz', '-NoSignIn')

# C0: the in map is read-only
$script:c0 = 'C:\kit-in\w.txt'
Check 'C0' { $script:c0 = 'C:\kit-out\w.txt' } {
  try { Set-Content -Path $script:c0 -Value x -ErrorAction Stop } catch { return 'ro-write-denied' }
  throw "write to $($script:c0) succeeded"
} { Remove-Item C:\kit-out\w.txt -Force -ErrorAction SilentlyContinue }

# C1: fetch bootstrap.ps1 at the ref and run it (not plantable after C1: the red run is --ref 5a3615a, a 404)
Check 'C1' $null {
  $url = "https://raw.githubusercontent.com/Omnikom-platform/omnikom-platform/$($p.ref)/tools/kit/bootstrap.ps1"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$env:TEMP\kit-bootstrap.ps1" -ErrorAction Stop
  $out = & powershell.exe @bootArgs 2>&1 | Out-String; $code = $LASTEXITCODE
  Set-Content "C:\kit-out\bootstrap-1-$stamp.txt" $out
  Need ($code -eq 0) "bootstrap exit $($code): $(($out -split '\r?\n' | Select-Object -Last 3) -join ' | ')"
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
  Need ($m.workspaceDir -eq 'C:/Omnikom Platform') "workspaceDir $($m.workspaceDir)"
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
& $node $packScript $listFile $posFile
$memKey = ($ws -replace '[^A-Za-z0-9]', '-'); $memMd = Join-Path $claude "projects\$memKey\memory\MEMORY.md"; $memBytes = if (Test-Path $memMd) { [IO.File]::ReadAllBytes($memMd) } else { $null }
Check 'C6' { if ($null -ne $memBytes -and $memBytes.Length -gt 0) { $b = [byte[]]$memBytes.Clone(); $b[0] = $b[0] -bxor 1 } else { $b = [byte[]]@(1); New-Item -ItemType Directory -Force (Split-Path $memMd) | Out-Null }; [IO.File]::WriteAllBytes($memMd, $b) } {
  $n = 0
  foreach ($row in (Get-Content -Encoding UTF8 $listFile)) {
    $a, $rel, $sha = $row -split '\|'
    if ($a -eq 'ws' -and $rel -eq 'head-of-operations/.claude/POSITION.md') { continue }
    $base = switch ($a) { 'memory' { Join-Path $claude "projects\$memKey\memory" } 'lean' { Join-Path $claude 'lean' } default { $ws } }
    $t = Join-Path $base ($rel -replace '/', '\')
    Need (Test-Path $t) "missing $a $rel"
    $h = (Get-FileHash -Algorithm SHA256 $t).Hash.ToLower(); Need ($h -eq $sha) "sha differs: $a $rel"
    $n++
  }
  Need (Test-Path $memMd) 'projects\...\memory\MEMORY.md missing'
  Need (Test-Path (Join-Path $ws '.claude\agents\tools-builder.md')) '.claude\agents\tools-builder.md not readable through the junction'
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
  Need ((Get-Item $brief).Length -le 41000) "brief is $((Get-Item $brief).Length) B (> 41000)"
  $model = ([IO.File]::ReadAllText((Join-Path $main 'tools\omnikom-cli\sessions\kinds.json')) | ConvertFrom-Json).head.model
  $c = [IO.File]::ReadAllText($cmdf)
  Need (-not $c.Contains('--resume')) 'launcher holds --resume'
  foreach ($need in 'set OMNIKOM_SESSION_KIND=head', 'cd /d "C:\Omnikom Platform"', "--model $model", 'RESUME-BRIEF.md') { Need ($c.Contains($need)) "launcher lacks: $need" }
  $pos = [IO.File]::ReadAllText($posf); Need ($pos.StartsWith($packPos)) 'POSITION.md does not start with the pack copy'
  $extra = @(($pos.Substring($packPos.Length) -split '\r?\n') | Where-Object { $_ -ne '' }); Need ($extra.Count -eq 1 -and $extra[0] -match 'HEAD: fresh start on') "POSITION.md added $($extra.Count) line(s), want exactly 1 'HEAD: fresh start on'"
  "brief and launcher ok, model $model, 1 fresh-start line"
} $null

# C8: kit doctor by %USERPROFILE%\.omnikom-kit\kit.cmd (bootstrap B5 writes it there)
$procExe = $null; try { $procExe = ([IO.File]::ReadAllText($mf) | ConvertFrom-Json).procExe } catch { }
Check 'C8' { Rename-Item $procExe ($procExe + '.away') } {
  $kitCmd = Join-Path $env:USERPROFILE '.omnikom-kit\kit.cmd'
  $out = & $kitCmd doctor --workspace $ws 2>&1 | Out-String; $code = $LASTEXITCODE
  Need ($code -eq 0) "doctor exit $($code): $(($out -split '\r?\n' | Where-Object { $_ -match 'FAIL' } | Select-Object -First 3) -join ' | ')"
  'doctor exit 0'
} { Rename-Item ($procExe + '.away') (Split-Path $procExe -Leaf) }

# C9: no credentials inside
Check 'C9' { $env:GH_TOKEN = 'x' } {
  Need (-not (Test-Path (Join-Path $claude '.credentials.json'))) '.credentials.json exists'
  & gh auth status 2>&1 | Out-Null; Need ($LASTEXITCODE -ne 0) 'gh auth status exit 0'
  & claude auth status 2>&1 | Out-Null; Need ($LASTEXITCODE -ne 0) 'claude auth status exit 0'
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
  $in = '{"cwd":"C:/Omnikom Platform","source":"startup"}'; $seen = @{}; $rec = @()
  foreach ($c in $cmds) {
    $r = Run-Capped $bash ('-c "' + ($c -replace '"', '\"') + '"') $in 30
    foreach ($k in 'position-session-start.mjs', 'cortex-session-start.mjs') { if ($c.Contains($k)) { $seen[$k] = $r.code } }
    $rec += "$(($c -split '\s+' | Select-Object -Last 1)) exit $($r.code)"
  }
  foreach ($k in 'position-session-start.mjs', 'cortex-session-start.mjs') { Need ($seen.ContainsKey($k)) "no startup command runs $k"; Need ($seen[$k] -eq 0) "$k exit $($seen[$k])" }
  "2 required hooks exit 0; all: $($rec -join '; ')"
} { [IO.File]::WriteAllBytes($posHook.FullName, $posHookBytes) }

# C11: bootstrap again is a no-op
$posBefore = if (Test-Path $posf) { ([IO.File]::ReadAllText($posf) -split '\r?\n' | Where-Object { $_ -match 'HEAD: fresh start on' }).Count } else { -1 }
$statef = Join-Path $env:USERPROFILE '.omnikom-kit\state.json'
Check 'C11' { Remove-Item $statef -Force } {
  $out = & powershell.exe @bootArgs 2>&1 | Out-String; $code = $LASTEXITCODE; Set-Content "C:\kit-out\bootstrap-2-$stamp.txt" $out
  Need ($code -eq 0) "second bootstrap exit $code"
  Need ($out -notmatch '(?m)installed') 'second bootstrap printed an "installed" line'
  Need ($out -match 'pack already applied') 'no "pack already applied" line'
  $n = ([IO.File]::ReadAllText($posf) -split '\r?\n' | Where-Object { $_ -match 'HEAD: fresh start on' }).Count; Need ($n -eq $posBefore -and $n -eq 1) "fresh start lines: $n (before $posBefore)"
  'exit 0, pack already applied, 1 fresh start line'
} $null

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

if ($mut.Count -eq 0 -and $passed -eq 14) { Add-Line 'SANDBOX PASS 14/14' } else { Add-Line "SANDBOX FAIL $passed/14" }
Copy-Item $log "C:\kit-out\done-$stamp.txt"
Stop-Transcript | Out-Null
shutdown /s /t 10
