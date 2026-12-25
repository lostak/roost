# Roost phone sync: runs a read-only, sync-only copy of Roost on 127.0.0.1:5030 that `tailscale serve`
# publishes to the tailnet (port 47813, path /roost). It keeps itself up to date: see code\phonesync\host.js.
# This file lives next to three folders: code (a git clone of Roost), data (its config.json) and logs.
# Started by the scheduled task "Claude local - Roost phone sync" (at logon). Starts node again whenever it ends.
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'server.log'
$maxLog = 5MB
New-Item -ItemType Directory -Force $logDir | Out-Null

function Write-Log([string]$line) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt $maxLog) {
    Move-Item -Force $log "$log.1"   # keep one previous log; total stays around 5-10 MB
  }
  Add-Content -Path $log -Value $line -Encoding utf8
}

$env:ROOST_HOME = Join-Path $root 'data'
$env:PORT = '5030'
$env:ROOST_TAILNET_ONLY = '1'
$env:ROOST_HOST = '127.0.0.1'

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }

while ($true) {
  Write-Log "[$(Get-Date -Format s)] starting"
  & $node (Join-Path $root 'code\phonesync\host.js') 2>&1 | ForEach-Object { Write-Log "$_" }
  $ended = $LASTEXITCODE
  if ($ended -eq 75) { Write-Log "[$(Get-Date -Format s)] updated; starting the new version"; continue }
  Write-Log "[$(Get-Date -Format s)] node exited ($ended); restarting in 10s"
  Start-Sleep -Seconds 10
}
