# tools/kit/drive-install.ps1 [-NoWait]: installs Google Drive for desktop from Google's own installer (trusted vendor, latest, no sha pin).
# Exit: 0 PASS | 3 BLOCKED drive: <what>; unblocks: <what>. UAC and the Drive sign-in are OWNER CLICKS on a real machine.
# -InstallRoot and the three waits are parameters (never environment switches) so a test can point the present check and the waits elsewhere.
# -InstallSeconds caps the installer itself, -AppSeconds the wait for GoogleDriveFS.exe after it, -WaitSeconds the wait for the sign-in.
param([switch]$NoWait, [string]$InstallRoot = 'C:\Program Files\Google\Drive File Stream', [int]$WaitSeconds = 900, [int]$InstallSeconds = 600, [int]$AppSeconds = 120)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
# a PowerShell 7 parent leaves its own PSModulePath: Windows PowerShell 5.1 then cannot autoload Microsoft.PowerShell.Security (Get-AuthenticodeSignature)
$env:PSModulePath = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
function Say($m) { Write-Host "[kit] $m" }
function Stop-Drive($what, $unblock) { Write-Host "BLOCKED drive: $what; unblocks: $unblock"; exit 3 }

# (1) already installed: GoogleDriveFS.exe under <root>\<version>\
function Get-DriveApp { Get-ChildItem -Path (Join-Path $InstallRoot '*\GoogleDriveFS.exe') -ErrorAction SilentlyContinue | Sort-Object { $_.Directory.Name } | Select-Object -Last 1 }
$fs = Get-DriveApp
if ($fs) { Say "drive present $($fs.Directory.Name)" }
else {
  # (2) download; KIT_DRIVE_URL changes only where the file comes from, never the signer rule in (3)
  $url = if ($env:KIT_DRIVE_URL) { $env:KIT_DRIVE_URL } else { 'https://dl.google.com/drive-file-stream/GoogleDriveSetup.exe' }
  $f = Join-Path $env:TEMP 'GoogleDriveSetup.exe'
  try { Invoke-WebRequest $url -OutFile $f -UseBasicParsing } catch { Stop-Drive $_.Exception.Message 'network; run again' }
  # (3) guard: a valid Authenticode signature by Google LLC, else the file is removed and never run. The O= part must EQUAL
  # "Google LLC" (case-sensitive; commas inside a quoted value do not split): "O=Google LLC Tools" or OU="O=Google LLC" is refused.
  $sig = Get-AuthenticodeSignature -FilePath $f
  $subject = if ($sig.SignerCertificate) { "$($sig.SignerCertificate.Subject)" } else { 'none' }
  if ($sig.Status -ne 'Valid' -or (($subject -split ',\s*(?=(?:[^"]*"[^"]*")*[^"]*$)') -cnotcontains 'O=Google LLC')) {
    Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
    Stop-Drive "signer $subject (status $($sig.Status))" 'TOOLS checks the installer' }
  Say 'ONE CLICK: allow the Windows prompt (UAC) for the Google Drive installer.'
  # never -Wait: it also waits for every process the installer leaves running (Drive itself)
  $p = Start-Process $f -ArgumentList '--silent', '--desktop_shortcut' -Verb RunAs -PassThru
  if (-not $p) { Stop-Drive 'the installer did not start' 'run again; UAC must be allowed' }
  $null = $p.Handle   # without the handle 5.1 loses ExitCode
  if (-not $p.WaitForExit($InstallSeconds * 1000)) { Stop-Drive "installer still running after $InstallSeconds s" 'finish or close the installer window; run again' }
  if ($p.ExitCode -ne 0) { Stop-Drive "installer exit $($p.ExitCode)" 'run again; UAC must be allowed' }
  # the installer may hand over to a process of its own: the program itself must arrive
  $end = (Get-Date).AddSeconds($AppSeconds)
  while (-not (Get-DriveApp) -and (Get-Date) -lt $end) { Start-Sleep -Seconds 1 }
  if (-not (Get-DriveApp)) { Stop-Drive "no GoogleDriveFS.exe under $InstallRoot after $AppSeconds s" 'run again; TOOLS checks the installer' }
}

# (4) the sign-in: Drive creates its folder on the first free letter from G:
if (-not $NoWait) {
  $dir = if ($env:KIT_DRIVE_DIR) { $env:KIT_DRIVE_DIR } else { 'G:\My Drive' }
  Say 'ONE CLICK: sign in to Google Drive with the work account'
  $end = (Get-Date).AddSeconds($WaitSeconds)
  while (-not (Test-Path -LiteralPath $dir) -and (Get-Date) -lt $end) { Start-Sleep -Seconds 1 }
  if (-not (Test-Path -LiteralPath $dir)) { Stop-Drive "$dir absent" 'Drive sign-in, work account' }
}
exit 0
