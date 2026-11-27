# Restarts the "Pit Wall Rings server" logon task.
# Stop-ScheduledTask only ends the hidden console host; the node.exe under it
# would keep port 5175, so stop that explicitly before starting the task again.

$task = "Pit Wall Rings server"
if (-not (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue)) {
  Write-Error "Task '$task' is not registered. See README: 'start the server at Windows logon'."
  exit 1
}

Stop-ScheduledTask -TaskName $task
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'server[\\/]server\.mjs' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500

Start-ScheduledTask -TaskName $task
Start-Sleep -Seconds 1
try {
  $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://127.0.0.1:5175/api/settings
  Write-Output "Server restarted: http://localhost:5175"
} catch {
  Write-Error "Server did not come back. Run 'npm run serve' to see the error."
  exit 1
}
