# Installs (or updates) the Inventory System backend so it runs from Windows startup
# and keeps running while the PC is on, whether or not anyone is logged in.
#
# Run as administrator via install-backend-service.bat (double-click it, choose Yes).
# Re-run it after installing a new version of the app to update the backend.
#
# What it does:
#   1. Copies the backend jar to C:\InventorySystem\backend\
#      (out of the app folder, so app updates are not blocked by a running backend)
#   2. Writes run-backend.bat there: it starts the backend and restarts it 10s after any exit.
#   3. Registers the scheduled task "InventorySystemBackend": at startup (30s delay, so
#      PostgreSQL is up), as SYSTEM, hidden, no time limit.
#   4. Starts it now.
# The till app sees the task and uses this backend instead of starting its own.

param(
    [string]$JarPath = ""
)

$ErrorActionPreference = "Stop"
$TaskName = "InventorySystemBackend"
$JarName = "inventory-management-0.0.1-SNAPSHOT.jar"
$InstallDir = "C:\InventorySystem\backend"

function Fail($msg) {
    Write-Host ""
    Write-Host "ERROR: $msg" -ForegroundColor Red
    exit 1
}

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Fail "Run this as administrator (right-click install-backend-service.bat > Run as administrator)."
}

# --- find Java (must be visible to the SYSTEM account, so resolve the full path now) ---
$java = $null
if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\javaw.exe"))) {
    $java = Join-Path $env:JAVA_HOME "bin\javaw.exe"
} else {
    $cmd = Get-Command javaw.exe -ErrorAction SilentlyContinue
    if ($cmd) { $java = $cmd.Source }
}
if (-not $java) { Fail "Java not found. Install Java 17 (Temurin) with 'Add to PATH' / 'Set JAVA_HOME' ticked, then run this again." }
Write-Host "Java:  $java"

# --- find the backend jar ---
if (-not $JarPath) {
    $candidates = @(
        (Join-Path $PSScriptRoot $JarName),
        (Join-Path $env:LOCALAPPDATA "Programs\InventoryManagementSystem\resources\backend\$JarName"),
        (Join-Path $env:ProgramFiles "InventoryManagementSystem\resources\backend\$JarName")
    )
    $JarPath = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $JarPath -or -not (Test-Path $JarPath)) {
    Fail "Backend jar not found. Install the till app first, or put $JarName next to this script."
}
Write-Host "Jar:   $JarPath"

# --- stop an existing copy so the jar can be replaced ---
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Stopping the running backend for update..."
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}
# The task's batch loop runs java as a child; make sure the old java is gone.
Get-CimInstance Win32_Process -Filter "Name = 'javaw.exe' OR Name = 'java.exe'" |
    Where-Object { $_.CommandLine -like "*$InstallDir*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

# --- copy files ---
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir "logs") | Out-Null
Copy-Item -Path $JarPath -Destination (Join-Path $InstallDir $JarName) -Force

$runner = @"
@echo off
rem Inventory System backend runner (written by install-backend-service.ps1).
rem Restarts the backend 10 seconds after it stops for any reason.
cd /d "$InstallDir"
:loop
"$java" -Xmx512m -jar "$InstallDir\$JarName" --spring.jpa.show-sql=false --logging.level.com.picknpay=INFO --logging.file.name="$InstallDir\logs\backend.log" >nul 2>&1
timeout /t 10 /nobreak >nul
goto loop
"@
Set-Content -Path (Join-Path $InstallDir "run-backend.bat") -Value $runner -Encoding ASCII

# --- register the startup task ---
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$InstallDir\run-backend.bat`"" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$trigger.Delay = "PT30S"
$settings = New-ScheduledTaskSettingsSet `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Principal $taskPrincipal -Description "Runs the Inventory System backend from Windows startup." -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName

Write-Host ""
Write-Host "Backend installed and starting (allow about a minute on a slow PC)." -ForegroundColor Green
Write-Host "It will now start by itself whenever the PC starts."
Write-Host "Logs: $InstallDir\logs\backend.log"
Write-Host "To remove it: run uninstall-backend-service.bat as administrator."
