@echo off
REM ============================================================
REM  Setup-GitHubSync.cmd  -  EINFACH DOPPELKLICKEN
REM  Richtet den 15-Min-GitHub-Sync ein und macht den ersten Lauf.
REM ============================================================
echo.
echo  Richte AgenticFlow GitHub-Sync ein (alle 15 Minuten)...
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\_setup-run.ps1"
echo.
echo  Fertig. Details siehe:  tools\_setup-status.txt  und  tools\github-sync.log
echo.
pause
