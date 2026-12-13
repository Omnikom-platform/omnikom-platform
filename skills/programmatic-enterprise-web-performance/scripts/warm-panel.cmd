@echo off
rem Omnikom Profiles: starts the local panel server (127.0.0.1 only) and shows it in its own Chrome app window.
rem The window uses its own profile omnikom-chrome-panel, never an audit profile.
set PORT=47600
rem Local State first: a new Chrome profile without it locks the Windows account (HEAD 19:32 rule 1)
node "%~dp0warm-panel.mjs" --seed-panel
if errorlevel 1 exit /b 1
start "" /min node "%~dp0warm-panel.mjs" --port %PORT%
timeout /t 2 /nobreak >nul
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://127.0.0.1:%PORT% --user-data-dir="%LOCALAPPDATA%\omnikom-chrome-panel" --window-size=1100,860 --autoplay-policy=no-user-gesture-required --no-first-run --no-default-browser-check --disable-sync
