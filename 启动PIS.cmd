@echo off
rem Check Node.js, install missing dependencies, and open the local PIS studio.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22 LTS, then run this file again.
  pause
  exit /b 1
)
rem An older checkout may have node_modules but lack a new runtime dependency.
if exist node_modules (
  node -e "const fs = require('node:fs'); for (const name of Object.keys(require('./package.json').dependencies)) if (!fs.existsSync('node_modules/' + name + '/package.json')) process.exit(1)"
  if errorlevel 1 call npm.cmd install --no-save --registry=https://registry.npmjs.org
) else (
  call npm.cmd ci --registry=https://registry.npmjs.org
)
if errorlevel 1 (
  pause
  exit /b 1
)
powershell.exe -NoProfile -WindowStyle Hidden -Command "try { $taskHealth=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:5173/api/health' -TimeoutSec 1; if($taskHealth.StatusCode -eq 200){Start-Process 'http://127.0.0.1:5173'; exit 0} } catch {}; exit 1" >nul 2>nul
if not errorlevel 1 exit /b 0
start "" /b powershell.exe -NoProfile -WindowStyle Hidden -Command "$taskReady=$false; for($taskTry=0;$taskTry -lt 30;$taskTry++){try{$taskHealth=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:5173/api/health' -TimeoutSec 1; if($taskHealth.StatusCode -eq 200){$taskReady=$true;break}}catch{}; Start-Sleep -Milliseconds 500}; if($taskReady){Start-Process 'http://127.0.0.1:5173'}" >nul 2>nul
call npm.cmd run dev
pause
