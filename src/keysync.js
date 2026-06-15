/**
 * keysync.js — gemeinsame, git-freie Key-Persistenz für AgenticFlow & AgenticBubble.
 *
 * Speichert API-Keys/OAuth in einer GEMEINSAMEN Datei im zentralen, reinstall-festen
 * Schlüsselordner (C:\Users\ModBot\Keys), NICHT im Git-Repo. So bleiben Keys bei
 * Update/Neuinstallation erhalten und werden zwischen beiden Apps geteilt
 * (gleiche `shared`-Sektion → der Claude/Anthropic-Key gilt für beide).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

// Zentraler Schlüsselordner (überschreibbar via ENV); Fallback ins Home-Verzeichnis.
const KEYS_DIR = process.env.AGENTIC_KEYS_DIR || path.join(os.homedir(), 'Keys');
const SHARED = path.join(KEYS_DIR, 'agentic-keys.local.json');

// kanonischer Name → AgenticFlow-Feld in store.apiKeys
const MAP = {
  anthropic: 'claude', openai: 'openai', gemini: 'gemini',
  openrouter: 'openrouter', perplexity: 'perplexity',
  groq: 'groq', mistral: 'mistral', deepseek: 'deepseek'
};

function read() {
  try { return JSON.parse(fs.readFileSync(SHARED, 'utf8')); } catch { return {}; }
}
function write(obj) {
  try { fs.mkdirSync(path.dirname(SHARED), { recursive: true }); fs.writeFileSync(SHARED, JSON.stringify(obj, null, 2), 'utf8'); }
  catch (e) { console.warn('[keysync] schreiben fehlgeschlagen:', e.message); }
}

// Beim Start: Datei → Store (vorhandene Live-Werte gewinnen; geteilte Provider überschreiben)
function restore(store) {
  const f = read();
  const live = store.get('apiKeys', {}) || {};
  const merged = { ...((f.agenticflow && f.agenticflow.apiKeys) || {}), ...live };
  if (f.shared) for (const [canon, field] of Object.entries(MAP)) { if (f.shared[canon]) merged[field] = f.shared[canon]; }
  store.set('apiKeys', merged);
  return merged;
}

// Bei Key-Änderung: Store → Datei (eigene Sektion + geteilte Provider aktualisieren)
function persist(store) {
  const ak = store.get('apiKeys', {}) || {};
  const f = read();
  f.agenticflow = { apiKeys: ak };
  f.shared = f.shared || {};
  for (const [canon, field] of Object.entries(MAP)) { if (ak[field]) f.shared[canon] = ak[field]; }
  write(f);
}

module.exports = { restore, persist, SHARED, KEYS_DIR };
