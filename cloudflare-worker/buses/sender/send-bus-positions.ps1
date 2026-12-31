# Reads each bus position from the government service and sends it to puduvairaksha.in.
# Works with the PowerShell that is part of Windows. Vehicle numbers stay on this computer.
param([switch]$Once)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$settings = Get-Content -Raw -Path (Join-Path $PSScriptRoot 'bus-settings.json') | ConvertFrom-Json
$ends = [DateTimeOffset]::Parse($settings.ends_at)
$inv = [Globalization.CultureInfo]::InvariantCulture
$last = @{}

# Keep the computer awake while this window is open.
try {
  Add-Type -Namespace Bus -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
  [void][Bus.Power]::SetThreadExecutionState([uint32]2147483649)
} catch { Write-Host 'Could not keep the computer awake. Please turn off sleep in Windows settings.' -ForegroundColor Yellow }

Write-Host 'Sending live bus positions. Keep this window open. Close it to stop.' -ForegroundColor Cyan
while ([DateTimeOffset]::Now -lt $ends) {
  $started = Get-Date
  $answered = 0
  $failedInARow = 0
  foreach ($vehicle in $settings.vehicles) {
    try {
      $r = Invoke-RestMethod -Uri ($settings.source_url + [Uri]::EscapeDataString($vehicle)) -TimeoutSec 8 -UseBasicParsing
      $failedInARow = 0
      $d = $r.data
      if ($r.status -and $d -and $d.gps_fix -eq 1) {
        $answered++
        $last[$vehicle] = @{
          lat = [double]$d.latitude
          lon = [double]$d.longitude
          at = ([string]$d.datetime).Replace(' ', 'T') + '+05:30'
          moving = ([double]$d.speed -ge 3)
        }
      }
    } catch {
      # The government service drops out at times. Stop this round and try again in the next one.
      $failedInARow++
      if ($failedInARow -ge 3) { break }
    }
  }
  $time = (Get-Date).ToString('HH:mm:ss', $inv)
  if ($last.Count -eq 0) {
    Write-Host "$time  The government service is not answering. Trying again." -ForegroundColor Yellow
  } else {
    try {
      $body = @{ buses = @($last.Values) } | ConvertTo-Json -Depth 4 -Compress
      $sent = Invoke-RestMethod -Method Post -Uri $settings.site_url -Headers @{ Authorization = "Bearer $($settings.key)" } -ContentType 'application/json' -Body $body -TimeoutSec 15 -UseBasicParsing
      Write-Host "$time  $answered of $(@($settings.vehicles).Count) buses answered. $($sent.shown) shown on the website." -ForegroundColor Green
    } catch {
      Write-Host "$time  Could not send to the website: $($_.Exception.Message)" -ForegroundColor Yellow
    }
  }
  if ($Once) { return }
  $wait = [int]$settings.every_seconds - ((Get-Date) - $started).TotalSeconds
  if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]($wait * 1000)) }
}
Write-Host 'Bus tracking has ended. You can close this window.' -ForegroundColor Cyan
