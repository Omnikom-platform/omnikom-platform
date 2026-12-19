@echo off
rem Makes the desktop shortcut "Omnikom Profiles" to warm-panel.cmd. Run once.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Omnikom Profiles.lnk'); $s.TargetPath='%~dp0warm-panel.cmd'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
echo Shortcut "Omnikom Profiles" made on the desktop.
