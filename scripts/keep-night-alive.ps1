param(
    [Parameter(Mandatory = $true)]
    [string]$ShiftId,
    [double]$Hours = 0,
    [int]$MaxFixes = 0,
    [string]$Drill = "",
    [switch]$Resume
)

$ErrorActionPreference = "Stop"

Write-Host "[keep-alive] Starting keep-alive for shift $ShiftId"

$argsList = "--shift-id $ShiftId"
if ($Hours -gt 0) {
    $hoursStr = $Hours.ToString([System.Globalization.CultureInfo]::InvariantCulture)
    $argsList += " --hours $hoursStr"
}
if ($MaxFixes -gt 0) {
    $argsList += " --max-fixes $MaxFixes"
}
if ($Drill -ne "") {
    $argsList += " --drill $Drill"
}

$repoPath = "/home/krish/graveyard-shift"
$donePath = "$repoPath/runs/$ShiftId/done.json"
$stoppedPath = "$repoPath/runs/$ShiftId/stopped.json"
$firstIteration = $true

while ($true) {
    wsl.exe -d Ubuntu -u krish -- bash -lc "test -f $donePath"
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[keep-alive] Shift $ShiftId is done. Stopping keep-alive loop."
        break
    }
    if (-not ($Resume -and $firstIteration)) {
        wsl.exe -d Ubuntu -u krish -- bash -lc "test -f $stoppedPath"
        if ($LASTEXITCODE -eq 0) {
            $stoppedOutput = wsl.exe -d Ubuntu -u krish -- bash -lc "$repoPath/scripts/night-shift-once.sh $argsList"
            if ($stoppedOutput) {
                Write-Host $stoppedOutput
            }
            break
        }
    }

    $timestamp = Get-Date -Format "HH:mm:ss"
    Write-Host "[$timestamp] Checking crew status for shift $ShiftId..."

    $resumeArg = if ($Resume -and $firstIteration) { " --resume" } else { "" }
    $wslCmd = "$repoPath/scripts/night-shift-once.sh $argsList$resumeArg"
    $firstIteration = $false
    $output = wsl.exe -d Ubuntu -u krish -- bash -lc "$wslCmd"
    if ($output) {
        Write-Host $output
    }

    Start-Sleep -Seconds 60
}
