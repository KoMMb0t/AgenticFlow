# 🔌 Keys / OAuth / MCP / Connectors — zentral & local-first

Diese App nutzt die **zentrale lokale Key-DB** (`C:\Users\ModBot\Keys\agentic-keys.local.json`, git-frei).
**Verbindlicher Standard:** `C:\Users\ModBot\Keys\lib\AGENTIC-INTEGRATION-STANDARD.md`.

**Regel:** „Holen/Verbinden" fragt **zuerst lokal** (über `keylib`), öffnet **erst dann** den Online-Weg, und speichert das Ergebnis **sofort lokal** zurück.

**Anbindung in AgenticFlow:**
- `src/keysync.js` lädt beim Start API-Keys aus der DB (`shared`) in den Store und schreibt Änderungen zurück (geteilt mit AgenticBubble).
- `src/main.js` reicht per IPC `keys-models` / `keys-get` an den Renderer durch (Modell-Dropdown aus `catalog`, Key local-first).
- MCP-Server (`MCP/_lib/keyresolve.mjs`) lösen Tokens local-first auf (DB → ENV).
- Web-Connectors: persistente Session-Partition (`connectors[].partition`) → Logins bleiben erhalten.

Secrets gehören **nie** ins Repo (`keys.local.json`, `agentic-keys.local.json` sind gitignored).
