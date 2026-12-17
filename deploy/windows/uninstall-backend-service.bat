@echo off
rem Double-click (or right-click > Run as administrator) to remove the backend startup task.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -Verb RunAs" & exit /b)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-backend-service.ps1"
pause
