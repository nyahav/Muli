# Downloads new price files. Windows Task Scheduler runs this every morning ("Muli daily prices").
# Log: data\prices.log
$root = Split-Path $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force data | Out-Null
$log = Join-Path $root 'data\prices.log'

function Write-Log($text) { Add-Content -Path $log -Encoding UTF8 -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" }
# cmd does the redirect, because PowerShell 5.1 treats normal progress on stderr as an error.
function Invoke-Logged($command) { cmd /c "$command >> `"$log`" 2>&1"; return $LASTEXITCODE }

# Keep the log small.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item $log "$log.old" -Force }

Write-Log 'Start'
cmd /c 'docker info >nul 2>&1'
if ($LASTEXITCODE -ne 0) {
    Write-Log 'Docker is off, starting it'
    Invoke-Logged 'docker desktop start' | Out-Null
}
if ((Invoke-Logged 'docker compose --env-file .env.local up -d --wait') -ne 0) {
    Write-Log 'FAILED: the database did not start'
    exit 1
}
$env:PYTHONPATH = ''
foreach ($try in 1..3) {
    $code = Invoke-Logged 'services\prices\.venv\Scripts\python.exe -m muli_prices'
    if ($code -eq 0) { Write-Log 'OK'; exit 0 }
    Write-Log "Attempt $try failed with code $code"
    if ($try -lt 3) { Start-Sleep -Seconds 300 }   # the portal or Wi-Fi may need a moment
}
Write-Log 'FAILED: no prices today'
exit 1
