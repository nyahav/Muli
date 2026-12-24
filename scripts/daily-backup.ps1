# Brings a fresh backup from the server to this computer. Windows Task Scheduler runs this every day ("Muli daily backup").
# Backups: data\server-backups, the newest 30. Log: data\backup.log
$root = Split-Path $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force data | Out-Null
$log = Join-Path $root 'data\backup.log'

function Write-Log($text) { Add-Content -Path $log -Encoding UTF8 -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" }

# Keep the log small.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item $log "$log.old" -Force }

foreach ($try in 1..3) {
    # cmd does the redirect, because PowerShell 5.1 treats normal progress on stderr as an error.
    cmd /c "node --env-file=.env.local scripts/server.ts backup >> `"$log`" 2>&1"
    if ($LASTEXITCODE -eq 0) {
        # By count and not by age, so a computer that was off for a month keeps its old backups.
        Get-ChildItem data\server-backups\muli-*.dump | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item -Confirm:$false
        Write-Log 'OK'
        exit 0
    }
    Write-Log "Attempt $try failed"
    if ($try -lt 3) { Start-Sleep -Seconds 300 }
}
Write-Log 'FAILED: no backup today'
exit 1
