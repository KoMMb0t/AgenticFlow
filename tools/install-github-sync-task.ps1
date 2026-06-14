#requires -Version 5.1
<#
    install-github-sync-task.ps1   (C:\Users\ModBot\AgenticFlow\tools)
    ------------------------------------------------------------------
    Registriert (oder erneuert) den Windows-Scheduled-Task
    "AgenticFlow-GitHubSync", der github-sync.ps1 ALLE 15 MINUTEN
    im Hintergrund ausfuehrt. Mirror-Pendant zu "AgenticFlow-DocWatch".

    EINMAL ausfuehren (kein Admin noetig, laeuft im Benutzerkontext):
      powershell -NoProfile -ExecutionPolicy Bypass -File install-github-sync-task.ps1

    Entfernen:
      Unregister-ScheduledTask -TaskName "AgenticFlow-GitHubSync" -Confirm:$false

    Sofort manuell ausloesen (das macht auch Claude on-demand):
      schtasks /run /tn "AgenticFlow-GitHubSync"
#>

[CmdletBinding()]
param(
    [string]$TaskName = "AgenticFlow-GitHubSync",
    [string]$Script   = "C:\Users\ModBot\AgenticFlow\tools\github-sync.ps1",
    [int]$IntervalMinutes = 15
)

if (-not (Test-Path $Script)) { Write-Host "FEHLER: Skript nicht gefunden: $Script"; return }

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Script`" -Background"

# Alle 15 Minuten, unbegrenzt, ab jetzt.
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew

# Im aktuellen Benutzerkontext (nutzt vorhandene git/gh-Anmeldung).
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Alten Task '$TaskName' entfernt (wird neu registriert)."
}

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal `
    -Description "Synchronisiert KoMMb0t-GitHub-Repos nach C:\Users\ModBot\GitHub (klont fehlende, pullt vorhandene). Alle $IntervalMinutes Min." | Out-Null

Write-Host "OK: Scheduled-Task '$TaskName' registriert - laeuft alle $IntervalMinutes Minuten."
Write-Host "Erster Lauf jetzt anstossen:  schtasks /run /tn `"$TaskName`""
