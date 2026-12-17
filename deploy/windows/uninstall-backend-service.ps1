# Removes the Inventory System backend startup task. The till app then goes back to
# starting and stopping the backend itself. Run via uninstall-backend-service.bat as administrator.

$ErrorActionPreference = "Stop"
$TaskName = "InventorySystemBackend"
$InstallDir = "C:\InventorySystem\backend"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "ERROR: Run this as administrator." -ForegroundColor Red
    exit 1
}

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Startup task removed."
} else {
    Write-Host "Startup task was not installed."
}

Get-CimInstance Win32_Process -Filter "Name = 'javaw.exe' OR Name = 'java.exe'" |
    Where-Object { $_.CommandLine -like "*$InstallDir*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Write-Host "Backend stopped. Files in $InstallDir were left in place (logs included); delete the folder if not needed."
