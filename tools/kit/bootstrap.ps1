# tools/kit/bootstrap.ps1: new-device entry of the Omnikom kit, slice 1. Idempotent. No admin, no winget.
# Exit: 0 PASS | 2 usage | 3 BLOCKED <step> (names the unblock) | 4 refused (a local file differs; nothing overwritten)
param([string]$Workspace = '', [string]$Ref = 'master', [string]$ProfileBundle = '', [string]$HeadPack = '',
      [switch]$NoSignIn, [string]$ToolsRoot = (Join-Path $env:LOCALAPPDATA 'Programs'))
$PSDefaultParameterValues.Clear()
$ErrorActionPreference = 'Continue'   # PS 5.1 'Stop' turns native stderr into errors; Assert-Exit reads native exits
$ProgressPreference = 'SilentlyContinue'
function Say($m) { Write-Host "[kit] $m" }
function Stop-Blocked($step, $what, $unblock) { Write-Host "BLOCKED kit bootstrap $step : $what ; unblocks: $unblock"; exit 3 }
function Assert-Exit($step, $unblock) {
  # a command that was not found never ran: $LASTEXITCODE is stale then (0 or an older code), so read the error list first
  $nf = @($Error | Where-Object { $_.FullyQualifiedErrorId -eq 'CommandNotFoundException' })
  $Error.Clear()
  if ($nf.Count -gt 0) { Stop-Blocked $step ("$($nf[0].TargetObject) not found") $unblock }
  if ($LASTEXITCODE -ne 0) { Stop-Blocked $step "exit $LASTEXITCODE" $unblock } }
function Update-PathNow {
  if ($env:KIT_BOOTSTRAP_TEST_PATH) { $env:Path = $env:KIT_BOOTSTRAP_TEST_PATH; return }   # T-A0 only
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + (Join-Path $env:USERPROFILE '.local\bin') }
function Add-UserPath($dir) {
  if ($env:KIT_BOOTSTRAP_TEST_PATH) { $env:KIT_BOOTSTRAP_TEST_PATH = "$dir;$env:KIT_BOOTSTRAP_TEST_PATH"; Update-PathNow; return }   # tests never write HKCU
  $up = [Environment]::GetEnvironmentVariable('Path','User')
  if (";$up;" -notlike "*;$dir;*") { [Environment]::SetEnvironmentVariable('Path', $(if ($up) { "$up;$dir" } else { $dir }), 'User') }
  Update-PathNow }
function Get-Ver($exe, $arg) {
  if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) { return $null }
  $l = (& $exe $arg 2>$null | Select-Object -First 1)
  if ("$l" -match '(\d+)\.(\d+)\.(\d+)') { return [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])" }; return $null }
if (-not $Workspace) { $Workspace = if (Test-Path 'E:\') { 'E:\Omnikom Platform' } else { Join-Path $env:SystemDrive 'Omnikom Platform' } }
if (-not [IO.Path]::IsPathRooted($Workspace)) { Write-Host 'usage: -Workspace must be absolute'; exit 2 }
if ($Ref -ne 'master' -and $Ref -notmatch '^[0-9a-f]{40}$') { Write-Host 'usage: -Ref is master or a 40-hex commit'; exit 2 }
New-Item -ItemType Directory -Force -Path $Workspace, $ToolsRoot | Out-Null
Update-PathNow

# B1 node, git, gh, gitleaks: user scope, pinned file, pinned sha256
$tools = @(
 @{n='node'; a='--version'; min='24.22.1'; bin='node-v24.22.1-win-x64'; url='https://nodejs.org/dist/v24.22.1/node-v24.22.1-win-x64.zip'; sha='d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5'},
 @{n='git'; a='--version'; min='2.56.1'; bin='cmd'; url='https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/PortableGit-2.56.1.2-64-bit.7z.exe'; sha='61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391'},
 @{n='gh'; a='--version'; min='2.92.0'; bin='bin'; url='https://github.com/cli/cli/releases/download/v2.92.0/gh_2.92.0_windows_amd64.zip'; sha='b6a8df3c8c6b9c80f290906387673bc4d272840f3789c5650e0e4e6e75522785'},
 @{n='gitleaks'; a='version'; min='8.30.1'; bin=''; url='https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_windows_x64.zip'; sha='d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e'})
foreach ($t in $tools) {
  $v = Get-Ver $t.n $t.a
  if ($v -and $v -ge [version]$t.min) { Say "$($t.n) $v"; continue }
  if ($env:KIT_BOOTSTRAP_OFFLINE) { Stop-Blocked "B1-$($t.n)" "'$v' is below $($t.min); downloads off (test)" 'network' }
  $dest = Join-Path $ToolsRoot "omnikom-$($t.n)"; $tmp = "$dest.kit-tmp"; $f = Join-Path $env:TEMP ([IO.Path]::GetFileName($t.url))
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }          # a half extract never looks done
  try { Invoke-WebRequest $t.url -OutFile $f -UseBasicParsing } catch { Stop-Blocked "B1-$($t.n)" $_.Exception.Message 'network; run again' }
  if ((Get-FileHash $f -Algorithm SHA256).Hash.ToLower() -ne $t.sha) { Remove-Item $f; Stop-Blocked "B1-$($t.n)" 'sha256 differs from the pin' 'TOOLS checks the release' }
  if ($f.EndsWith('.zip')) { Expand-Archive $f -DestinationPath $tmp -Force }
  else { $p = Start-Process $f -ArgumentList "-o`"$tmp`"", '-y' -Wait -PassThru -WindowStyle Hidden; if ($p.ExitCode -ne 0) { Stop-Blocked "B1-$($t.n)" "extract exit $($p.ExitCode)" 'run again' } }
  Remove-Item $f
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Move-Item $tmp $dest
  Add-UserPath $(if ($t.bin) { Join-Path $dest $t.bin } else { $dest })
  if ($t.n -eq 'git') { $bash = Join-Path $dest 'bin\bash.exe'; if (-not $env:KIT_BOOTSTRAP_TEST_PATH) { [Environment]::SetEnvironmentVariable('CLAUDE_CODE_GIT_BASH_PATH', $bash, 'User') }; $env:CLAUDE_CODE_GIT_BASH_PATH = $bash }
  $v = Get-Ver $t.n $t.a
  if (-not $v -or $v -lt [version]$t.min) { Stop-Blocked "B1-$($t.n)" "'$v' below $($t.min) after install" "PATH must hold $dest" }
  Say "$($t.n) $v installed" }

# B2 claude: Anthropic's official native installer, channel latest; never npm -g. Claude Code is EXEMPT from the 7-day rule and its own auto-updater stays on (owner 2026-12-20 10:55 PM: "anthropic team know what they are doing so lets make them an exeption to the rule"; HEAD 10:56 PM, replaces the 10:49 PM pin and the 10:52 PM updater)
$v = Get-Ver 'claude' '--version'
if (-not $v -or $v -lt [version]'2.1.341') {
  if ($env:KIT_BOOTSTRAP_OFFLINE) { Stop-Blocked 'B2-claude' 'downloads off (test)' 'network' }
  $inst = Join-Path $env:TEMP 'claude-install.ps1'
  try { Invoke-WebRequest 'https://claude.ai/install.ps1' -OutFile $inst -UseBasicParsing } catch { Stop-Blocked 'B2-claude' $_.Exception.Message 'network' }
  & powershell -NoProfile -ExecutionPolicy Bypass -File $inst latest; Assert-Exit 'B2-claude' 'run install.ps1 by hand'
  Remove-Item $inst; Add-UserPath (Join-Path $env:USERPROFILE '.local\bin')
  $v = Get-Ver 'claude' '--version'; if (-not $v) { Stop-Blocked 'B2-claude' 'claude not on PATH' '%USERPROFILE%\.local\bin on PATH' } }
Say "claude $v"

# B3 GitHub sign-in (real device only; OWNER CLICK G1)
if (-not $NoSignIn) {
  gh auth status --hostname github.com *> $null
  if ($LASTEXITCODE -ne 0) {
    Say 'ONE CLICK: type the code shown here at github.com/login/device, press Authorize.'
    gh auth login --hostname github.com --git-protocol https --web; Assert-Exit 'B3-gh' 'run: gh auth login --web' }
  gh auth setup-git; Assert-Exit 'B3-gh' 'run: gh auth setup-git' }

# B4 ~/.claude from cortex-os (the claude installer may already have made ~/.claude\downloads)
$claudeDir = Join-Path $env:USERPROFILE '.claude'
$origin = if ($ProfileBundle) { $ProfileBundle } else { 'https://github.com/AbdulrahmanAmer/cortex-os.git' }
if (-not (Test-Path (Join-Path $claudeDir '.git'))) {
  New-Item -ItemType Directory -Force -Path $claudeDir | Out-Null
  git -C $claudeDir init -b main | Out-Null; Assert-Exit 'B4-profile' 'git init failed'
  git -C $claudeDir remote add origin $origin; Assert-Exit 'B4-profile' 'git remote add failed' }
git -C $claudeDir fetch origin main; Assert-Exit 'B4-profile' 'gh auth status must pass (read on cortex-os)'
git -C $claudeDir rev-parse --verify -q HEAD *> $null
if ($LASTEXITCODE -ne 0) { git -C $claudeDir checkout -f -B main origin/main; Assert-Exit 'B4-profile' 'checkout failed' }
else { git -C $claudeDir merge --ff-only origin/main; Assert-Exit 'B4-profile' 'profile diverged; settle by hand' }
git -C $claudeDir branch -u origin/main main *> $null

# B5 code/main (public; no sign-in)
$main = Join-Path $Workspace 'code\main'
if (-not (Test-Path (Join-Path $main '.git'))) { git clone -o backup-gh -b master https://github.com/Omnikom-platform/omnikom-platform.git $main; Assert-Exit 'B5-main' 'network; run again' }
git -C $main fetch backup-gh master; Assert-Exit 'B5-main' 'network; run again'
if ($Ref -ne 'master') { git -C $main fetch backup-gh $Ref; Assert-Exit 'B5-main' "commit $Ref not on GitHub"; git -C $main checkout -q --detach $Ref; Assert-Exit 'B5-main' 'checkout failed' }
else {
  $dirty = @(git -C $main status --porcelain).Count
  if ($dirty -gt 0) { Write-Host "REFUSED code/main dirty: $dirty files; nothing pulled"; exit 4 }
  git -C $main checkout -q master; Assert-Exit 'B5-main' 'checkout master failed'
  git -C $main merge --ff-only backup-gh/master; Assert-Exit 'B5-main' 'code/main has local commits; nothing pulled' }
$kit = Join-Path $main 'tools\kit\cli.mjs'
if (-not (Test-Path $kit)) { Stop-Blocked 'B5-kit' "$kit absent at $Ref" 'TOOLS lands the kit on master' }
# icm/ is not committed (S25c): the checkout makes its own index
$icm = Join-Path $main 'tools\icm\index.mjs'
if (Test-Path $icm) { node $icm --quiet; Assert-Exit 'B5-icm' 'run: node tools/icm/index.mjs in code/main' }
$kitHome = Join-Path $env:USERPROFILE '.omnikom-kit'; New-Item -ItemType Directory -Force -Path $kitHome | Out-Null
Set-Content -Encoding ascii -Path (Join-Path $kitHome 'kit.cmd') -Value ('@node "' + $kit + '" %*')

# B6 machine.local.json (before setup.ps1)
node $kit machine-keys --write --workspace $Workspace; Assert-Exit 'B6-keys' 'read the line above'

# B7 cortex-os device setup, own process (no scope leak)
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $claudeDir 'bootstrap\setup.ps1'); Assert-Exit 'B7-setup' 'read the [cortex-os] lines above; run again'
# B7b pull only (D7): slice 1 never pushes the profile from a new machine. Two-machine sync is a later slice.
if (-not $env:KIT_BOOTSTRAP_TEST_PATH -and (Get-ScheduledTask -TaskName 'cortex-os-sync-push' -ErrorAction SilentlyContinue)) { Unregister-ScheduledTask -TaskName 'cortex-os-sync-push' -Confirm:$false }
git -C $claudeDir remote set-url --push origin 'no-push-kit-slice1'; Assert-Exit 'B7b-pull-only' 'git remote set-url failed'
if (-not $env:KIT_BOOTSTRAP_TEST_PATH) { [Environment]::SetEnvironmentVariable('CLAUDE_SYNC_SKIP', '1', 'User') }; $env:CLAUDE_SYNC_SKIP = '1'   # sync-push.mjs:77 skips

# B7c npm deps of the profile (S12b): locked install, no scripts; skipped only when every package the lock names (transformers and all the
# others, e.g. an S12a bump of sharp) is in node_modules at its locked version; an absent "optional" entry is another OS's (second run prints no "installed")
$lockFile = Join-Path $claudeDir 'package-lock.json'; $stale = 'no package-lock.json'
if (Test-Path $lockFile) {
  $lock = $null; try { $lock = (Get-Content $lockFile -Raw) -replace '"packages"\s*:\s*\{\s*""\s*:', '"packages":{"(root)":' | ConvertFrom-Json } catch { }   # PS 5.1 ConvertFrom-Json refuses the "" key
  $stale = if ($lock -and $lock.packages) { $null } else { 'package-lock.json unreadable' }
  if ($lock -and $lock.packages) { foreach ($e in $lock.packages.PSObject.Properties) {
    if ($e.Name -notlike 'node_modules/*' -or -not $e.Value.version) { continue }
    $pj = Join-Path $claudeDir ($e.Name + '/package.json'); $have = $null
    if (Test-Path $pj) { try { $have = (Get-Content $pj -Raw | ConvertFrom-Json).version } catch { } }
    elseif ($e.Value.optional -or $e.Value.devOptional) { continue }
    if ($have -ne $e.Value.version) { $stale = $e.Name; break } } } }
if (-not $stale) { Say 'npm deps present' }
else {
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Stop-Blocked 'B7c-npm' 'npm not on PATH' 'node install must bring npm; run again' }
  npm ci --prefix "$claudeDir" --ignore-scripts --no-audit --no-fund; Assert-Exit 'B7c-npm' 'read the npm lines above; run again' }

# B8a Google Drive for desktop (S16): only when no pack file is given; offline tests skip it like B1 (no download)
if (-not $HeadPack) {
  if ($env:KIT_BOOTSTRAP_OFFLINE) { Say 'SKIP B8a-drive (offline test)' }
  else { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $main 'tools\kit\drive-install.ps1'); Assert-Exit 'B8a-drive' 'read the BLOCKED drive line above; run again' } }

# B8 the head pack (real: the work Google Drive; never GitHub)
if (-not $HeadPack) {
  $drive = if ($env:KIT_DRIVE_DIR) { $env:KIT_DRIVE_DIR } else { 'G:\My Drive' }
  $HeadPack = Join-Path $drive 'omnikom-kit\head-pack.json.gz'
  if (-not (Test-Path $HeadPack)) { Stop-Blocked 'B8-pack' "$HeadPack absent" 'D1 Drive signed in; laptop: kit pack --publish' }
  $want = (Get-Content "$HeadPack.sha256" -ErrorAction SilentlyContinue | Select-Object -First 1)
  if ((Get-FileHash $HeadPack -Algorithm SHA256).Hash.ToLower() -ne "$want".Trim().ToLower()) { Stop-Blocked 'B8-pack' 'pack sha256 differs from head-pack.json.gz.sha256' 'wait for Drive sync; run again' } }
node $kit apply-pack --file $HeadPack --workspace $Workspace; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# B9 Claude sign-in (real device only; OWNER CLICK C1; normal login, never setup-token)
if (-not $NoSignIn) {
  claude auth status *> $null
  if ($LASTEXITCODE -ne 0) { Say 'ONE CLICK: sign in to Claude in the browser page that opens.'; claude auth login; Assert-Exit 'B9-claude' 'run: claude auth login' } }

# B10 doctor; B11 a fresh HEAD session
node $kit doctor --workspace $Workspace; Assert-Exit 'B10-doctor' 'read the doctor FAIL lines above'

# B12 kit self-update (S15): the kit moves to a slot and an hourly task keeps it current; skipped under the test path (no network, no task).
# A second run prints "kit current <sha>" and "task omnikom-kit-hourly present", never "installed" (Y8)
if (-not $env:KIT_BOOTSTRAP_TEST_PATH) {
  if ($Ref -match '^[0-9a-f]{40}$') { node $kit update --workspace $Workspace --ref $Ref } else { node $kit update --workspace $Workspace }; Assert-Exit 'B12-update' 'read the update lines above'
  node $kit hourly --register; Assert-Exit 'B12-task' 'read the task line above' }

# B11 a fresh HEAD session
if ($NoSignIn) { node $kit resume --workspace $Workspace --no-launch } else { node $kit resume --workspace $Workspace }
exit $LASTEXITCODE
