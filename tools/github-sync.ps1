#requires -Version 5.1
<#
    github-sync.ps1   (C:\Users\ModBot\AgenticFlow\tools)
    -----------------------------------------------------
    Haelt den lokalen GitHub-Ordner (C:\Users\ModBot\GitHub) mit dem
    GitHub-Konto KoMMb0t synchron:
      * Listet ALLE Repos des Kontos (inkl. privater).
      * KLONT fehlende Repos lokal nach $Root.
      * AKTUALISIERT vorhandene Repos: git fetch + git pull --ff-only.
        (ff-only = es werden NIE lokale, uncommittete Aenderungen ueberschrieben;
         laesst sich ein Repo nicht sauber vorspulen, wird nur gewarnt.)

    Repo-Liste wird ermittelt ueber (in dieser Reihenfolge):
      1. GitHub CLI:  gh repo list KoMMb0t --limit 500 ...   (bevorzugt)
      2. REST-API mit Token aus ENV GITHUB_TOKEN (Personal Access Token)

    Schreibt KEINE Prosa, nutzt KEINE KI -> schnell + guenstig.

    Aufruf:
      manuell:        powershell -NoProfile -File github-sync.ps1
      Scheduled (BG): powershell -NoProfile -File github-sync.ps1 -Background
      Nur pruefen:    powershell -NoProfile -File github-sync.ps1 -DryRun
#>

[CmdletBinding()]
param(
    # Lokaler Sammelordner fuer alle Klone.
    [string]$Root  = "C:\Users\ModBot\GitHub",
    # GitHub-Konto / Owner, dessen Repos gespiegelt werden.
    [string]$Owner = "KoMMb0t",
    # Nur anzeigen was passieren wuerde, nichts klonen/pullen.
    [switch]$DryRun,
    # Im Hintergrund (versteckt) neu starten und sofort zurueckkehren.
    [switch]$Background
)
# SingleInstanceGuard (Einzelfix 2026-12-06): exit if a previous run is still active,
# otherwise slow runs pile up under load and the whole PC lags.
$__sig = New-Object System.Threading.Mutex($false, 'Local\SB-github-sync')
try { if (-not $__sig.WaitOne(0)) { exit 0 } } catch [System.Threading.AbandonedMutexException] { }


$Self = $PSCommandPath
if (-not $Self) { $Self = "C:\Users\ModBot\AgenticFlow\tools\github-sync.ps1" }

if ($Background) {
    $bgArgs = @("-NoProfile", "-File", "`"$Self`"", "-Root", "`"$Root`"", "-Owner", "`"$Owner`"")
    if ($DryRun) { $bgArgs += "-DryRun" }
    Start-Process -FilePath "powershell.exe" -ArgumentList $bgArgs -WindowStyle Hidden | Out-Null
    return
}

$toolsDir = "C:\Users\ModBot\AgenticFlow\tools"
$logFile  = Join-Path $toolsDir "github-sync.log"
if (-not (Test-Path $toolsDir)) { New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null }
if (-not (Test-Path $Root))     { New-Item -ItemType Directory -Path $Root -Force | Out-Null }

function Write-Log([string]$m) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Add-Content -Path $logFile -Value "[$ts] $m" -Encoding UTF8
    Write-Host "[$ts] $m"
}

# ── Voraussetzung: git ───────────────────────────────────────────
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) { Write-Log "FEHLER: 'git' nicht im PATH gefunden. Abbruch."; return }

Write-Log "=== github-sync Start (Owner=$Owner, Root=$Root, DryRun=$DryRun) ==="

# ── Repo-Liste ermitteln ────────────────────────────────────────
# Ergebnis: Array von Objekten mit .name und .url (https-Clone-URL)
$repos = @()

$gh = Get-Command gh -ErrorAction SilentlyContinue
if ($gh) {
    try {
        $raw = & gh repo list $Owner --limit 500 --json name,url,sshUrl 2>$null
        if ($LASTEXITCODE -eq 0 -and $raw) {
            $repos = $raw | ConvertFrom-Json
            Write-Log "Repo-Liste via gh CLI: $($repos.Count) Repos."
        } else {
            Write-Log "gh vorhanden, aber 'gh repo list' lieferte nichts (evtl. nicht eingeloggt: 'gh auth login')."
        }
    } catch {
        Write-Log "gh-Fehler: $($_.Exception.Message)"
    }
}

if ($repos.Count -eq 0 -and $env:GITHUB_TOKEN) {
    try {
        $headers = @{ Authorization = "token $($env:GITHUB_TOKEN)"; "User-Agent" = "agenticflow-sync" }
        $page = 1
        do {
            $url  = "https://api.github.com/user/repos?per_page=100&page=$page&affiliation=owner"
            $resp = Invoke-RestMethod -Uri $url -Headers $headers -Method Get
            foreach ($r in $resp) { $repos += [pscustomobject]@{ name = $r.name; url = $r.clone_url } }
            $page++
        } while ($resp.Count -eq 100)
        Write-Log "Repo-Liste via REST-API (GITHUB_TOKEN): $($repos.Count) Repos."
    } catch {
        Write-Log "REST-API-Fehler: $($_.Exception.Message)"
    }
}

if ($repos.Count -eq 0) {
    Write-Log "ABBRUCH: Keine Repo-Liste verfuegbar. Bitte EINES einrichten:"
    Write-Log "  a) GitHub CLI installieren + 'gh auth login'  (empfohlen), ODER"
    Write-Log "  b) Personal Access Token in ENV GITHUB_TOKEN (repo-Scope) setzen."
    return
}

# ── Sync-Schleife ───────────────────────────────────────────────
$cloned = 0; $updated = 0; $skipped = 0; $warned = 0
foreach ($r in ($repos | Sort-Object name)) {
    $name = $r.name
    $url  = $r.url
    if (-not $name -or -not $url) { continue }
    $dir = Join-Path $Root $name

    if (-not (Test-Path $dir)) {
        # Fehlendes Repo -> klonen
        if ($DryRun) { Write-Log "[DRY] WUERDE KLONEN: $name"; $cloned++; continue }
        Write-Log "KLONE neues Repo: $name"
        & git clone $url $dir 2>&1 | ForEach-Object { Write-Log "  git: $_" }
        if ($LASTEXITCODE -eq 0) { $cloned++ } else { Write-Log "  WARN: clone fehlgeschlagen ($name)"; $warned++ }
        continue
    }

    if (-not (Test-Path (Join-Path $dir ".git"))) {
        Write-Log "UEBERSPRINGE $name (Ordner existiert, ist aber kein git-Repo)."
        $skipped++; continue
    }

    # Vorhandenes Repo -> sicher aktualisieren (ff-only, nie lokale Arbeit ueberschreiben)
    if ($DryRun) { Write-Log "[DRY] WUERDE AKTUALISIEREN: $name"; $updated++; continue }
    & git -C $dir fetch --all --prune --quiet 2>&1 | ForEach-Object { Write-Log "  fetch[$name]: $_" }
    $pull = & git -C $dir pull --ff-only 2>&1
    if ($LASTEXITCODE -eq 0) {
        if ($pull -match "Already up to date") { } else { Write-Log "AKTUALISIERT: $name" }
        $updated++
    } else {
        Write-Log "WARN: $name nicht fast-forward-bar (lokale Aenderungen / divergiert) -> uebersprungen, manuell pruefen."
        $warned++
    }
}

Write-Log "=== Fertig: $cloned geklont, $updated aktuell/aktualisiert, $skipped uebersprungen, $warned Warnungen ==="
