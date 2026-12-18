# raise-window.ps1 -- PANEL-ALERT: brings the panel's Chrome --app window to the front and flashes its taskbar button. Usage: powershell -File raise-window.ps1 -Title "Omnikom profiles"
param([string]$Title = "Omnikom profiles")
Add-Type @"
using System; using System.Runtime.InteropServices;
public class OmniRaise {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }
}
"@
$w = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq $Title } | Select-Object -First 1
if (-not $w) { Write-Output "panel window not found"; exit 3 }
$h = $w.MainWindowHandle
if ([OmniRaise]::IsIconic($h)) { [void][OmniRaise]::ShowWindow($h, 9) }
# Windows refuses SetForegroundWindow to a background process (the foreground lock); joined to the input of the window in front, the call is allowed
$me = [OmniRaise]::GetCurrentThreadId(); $them = [OmniRaise]::GetWindowThreadProcessId([OmniRaise]::GetForegroundWindow(), [IntPtr]::Zero)
$joined = ($them -ne 0) -and ($them -ne $me) -and [OmniRaise]::AttachThreadInput($me, $them, $true)
[void][OmniRaise]::BringWindowToTop($h)
[void][OmniRaise]::SetForegroundWindow($h)
if ($joined) { [void][OmniRaise]::AttachThreadInput($me, $them, $false) }
$front = [OmniRaise]::GetForegroundWindow() -eq $h
$f = New-Object OmniRaise+FLASHWINFO
$f.cbSize = [uint32][System.Runtime.InteropServices.Marshal]::SizeOf($f); $f.hwnd = $h; $f.dwFlags = 15; $f.uCount = 5; $f.dwTimeout = 0   # 15 = flash tray and caption until the window is in front
[void][OmniRaise]::FlashWindowEx([ref]$f)
if ($front) { Write-Output "raised"; exit 0 }
Write-Output "flashed only: Windows kept another window in front"; exit 4
