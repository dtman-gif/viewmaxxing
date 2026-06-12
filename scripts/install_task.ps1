# Import the gardener nightly Task Scheduler entry.
# Usage:
#   Right-click PowerShell -> Run as Administrator
#   cd C:\Users\Diggy\projects\viewmaxxing
#   .\scripts\install_task.ps1

$xmlPath = Join-Path $PSScriptRoot 'viewmaxxing-gardener.task.xml'
$taskName = 'viewmaxxing-gardener'

# Remove any existing task with the same name
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "-> removing existing task: $taskName"
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
}

Register-ScheduledTask -Xml (Get-Content $xmlPath -Raw) -TaskName $taskName -Force
Write-Host "-> installed task: $taskName"
Write-Host "-> trigger: daily at 02:00 with up to 2hr random delay"
Write-Host "-> view in Task Scheduler -> Task Scheduler Library -> $taskName"
