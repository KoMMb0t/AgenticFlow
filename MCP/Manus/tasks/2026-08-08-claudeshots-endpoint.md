# Doku-Änderungspaket: Neuer REST-Endpoint /claudeshots/toggle

**Datum:** 2026-08-08 · **Quelle:** Claude Code · **Betrifft:** `src/api-server.js`, DOCUMENTATION.md §5 (REST-API-Tabelle)

## Was ist neu

`POST /claudeshots/toggle` — öffnet/schließt das lokale **ClaudeShots-Panel**
(KI-Cam-Aufnahme-Panel aus der SkriptBibliothek:
`C:\Users\ModBot\SkriptBibliothek\Medien\Show-CamPanel\Show-CamPanel.ps1 -Toggle`).

- Zweck: Brücke für die AgenticWebBubble-Browser-Erweiterung (Sandbox kann keine
  lokalen Prozesse starten). Die Shot-Bubble in der Rand-Schiene und der
  KI-Cam-Header-Button rufen diesen Endpoint (Port-Probe 3001–3010).
- Antwort: `{ ok: true, app: "agenticflow" }` · 404 wenn Skript fehlt · fire-and-forget
  (Einzelinstanz/Toggle regelt das Skript selbst per Mutex).
- Bitte in DOCUMENTATION.md §5 in die Endpoint-Tabelle aufnehmen. Hinweis: dort
  fehlt auch noch `GET /keys` (Keys-Hub) — bei der Gelegenheit ergänzen.

## Sicherheitshinweis (dokumentieren)

CORS ist `*` und die API hat keine Auth — der Endpoint ist bewusst harmlos
(nur Panel ein/aus, keine Daten). Falls die API später sensiblere Aktionen
bekommt, Token-Check nachrüsten.
