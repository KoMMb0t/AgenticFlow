/**
 * keysync.js — gemeinsame, git-freie Key-Persistenz für AgenticFlow & AgenticBubble.
 *
 * Speichert API-Keys/OAuth in der ZENTRALEN, geteilten Key-DB im reinstall-festen
 * Schlüsselordner (C:\Users\ModBot\Keys\agentic-keys.local.json), NICHT im Git-Repo.
 * Kompatibel mit Keys\lib\keylib.js (gleiche `shared`-Sektion, `catalog` bleibt erhalten).
 * So bleiben Keys bei Update/Neuinstallation erhalten und gelten für beide Apps.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const KEYS_DIR = process.env.AGENTIC_KEYS_DIR || path.join(os.homedir(), 'Keys');
const SHARED = path.join(KEYS_DIR, 'agentic-keys.local.json');

// kanonischer Provider-Name → AgenticFlow-Feld in store.apiKeys
const MAP = {
  anthropic: 'claude', openai: 'openai', gemini: 'gemini',
  openrouter: 'openrouter', perplexity: 'perplexity',
  groq: 'groq', mistral: 'mistral', deepseek: 'deepseek'
};

function read() {
  try {
    let t = fs.readFileSync(SHARED, 'utf8');
    if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1); // evtl. BOM entfernen (PowerShell schreibt mit BOM)
    return JSON.parse(t);
  } catch { return {}; }
}
function write(obj) {
  try { fs.mkdirSync(path.dirname(SHARED), { recursive: true }); fs.writeFileSync(SHARED, JSON.stringify(obj, null, 2), 'utf8'); }
  catch (e) { console.warn('[keysync] schreiben fehlgeschlagen:', e.message); }
}

// Beim Start: DB → Store (vorhandene Live-Werte gewinnen; geteilte Provider überschreiben)
function restore(store) {
  const f = read();
  const live = store.get('apiKeys', {}) || {};
  const merged = { ...((f.agenticflow && f.agenticflow.apiKeys) || {}), ...live };
  if (f.shared) for (const [canon, field] of Object.entries(MAP)) { if (f.shared[canon]) merged[field] = f.shared[canon]; }
  store.set('apiKeys', merged);
  return merged;
}

// Bei Key-Änderung: Store → DB (eigene Sektion + geteilte Provider; catalog/andere bleiben erhalten)
function persist(store) {
  const ak = store.get('apiKeys', {}) || {};
  const f = read();
  f.agenticflow = { apiKeys: ak };
  f.shared = f.shared || {};
  for (const [canon, field] of Object.entries(MAP)) { if (ak[field]) f.shared[canon] = ak[field]; }
  write(f);
  mirrorToWebBubble(f.shared);
}

// Hält die keys.local.json der AgenticWebBubble (Browser-Sandbox kann selbst nicht schreiben)
// aktuell → dort greift beim Reload das Merge-Restore. Provider-Feld = <provider>Key.
const WB_DIR = process.env.AGENTIC_WEBBUBBLE_DIR || path.join(os.homedir(), 'GitHub', 'AgenticWebBubble');
const WB_FIELD = { anthropic: 'anthropicKey', openai: 'openaiKey', gemini: 'geminiKey', openrouter: 'openrouterKey', perplexity: 'perplexityKey', groq: 'groqKey', mistral: 'mistralKey', deepseek: 'deepseekKey' };
function mirrorToWebBubble(shared) {
  try {
    if (!fs.existsSync(WB_DIR)) return;
    const file = path.join(WB_DIR, 'keys.local.json');
    let wb = {};
    try { let t = fs.readFileSync(file, 'utf8'); if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1); wb = JSON.parse(t); } catch {}
    wb.settings = wb.settings || {};
    let changed = false;
    for (const [canon, field] of Object.entries(WB_FIELD)) {
      if (shared[canon] && wb.settings[field] !== shared[canon]) { wb.settings[field] = shared[canon]; changed = true; }
    }
    if (changed) fs.writeFileSync(file, JSON.stringify(wb, null, 2), 'utf8');
  } catch (e) { console.warn('[keysync] mirrorToWebBubble:', e.message); }
}

// Connector zentral registrieren (queryable durch andere Apps; Partition merken).
// Multi-Account: Konten werden in accounts[] gesammelt (dedupe per Partition).
function registerConnector(name, patch = {}) {
  if (!name) return;
  const f = read(); f.connectors = f.connectors || {};
  const cur = f.connectors[name] || {};
  const accounts = Array.isArray(cur.accounts) ? cur.accounts.slice() : [];
  const acc = patch.account;
  if (acc && acc.partition && !accounts.some(a => a.partition === acc.partition)) accounts.push(acc);
  const merged = { ...cur, ...patch, accounts };
  delete merged.account;
  f.connectors[name] = merged;
  write(f);
}
function listConnectors() { const f = read(); return Object.keys(f.connectors || {}).filter(k => k[0] !== '_'); }
function getConnectorLaunch(name) {
  const f = read(); const c = (f.connectors || {})[name]; if (!c) return null;
  return { name, url: c.url || c.launchUrl || '', partition: c.partition || ('persist:agentic-' + name), accounts: c.accounts || [], auth: c.auth || 'none', access: c.access || 'browser' };
}

// Modell-Liste eines kanonischen Providers aus dem catalog (für Auswahl-Dropdowns)
function listModels(provider) {
  const f = read();
  const p = f.catalog && f.catalog[provider];
  return (p && Array.isArray(p.models)) ? p.models.map(m => (typeof m === 'string' ? m : m.id)).filter(Boolean) : [];
}
function getKey(provider) { const f = read(); return (f.shared && f.shared[provider]) || ''; }

// Momentaufnahme für den lokalen REST-Hub (Browser-Erweiterung holt Keys von hier)
function snapshot() {
  const f = read();
  const catalog = {};
  for (const [p, c] of Object.entries(f.catalog || {})) catalog[p] = (c.models || []).map(m => (typeof m === 'string' ? m : m.id)).filter(Boolean);
  return { shared: f.shared || {}, catalog };
}

// Live: DB-Datei beobachten → Store aktualisieren, wenn eine ANDERE App einen Key ändert
function watch(store, onChange) {
  let timer = null;
  try {
    return fs.watch(SHARED, () => {
      clearTimeout(timer);
      timer = setTimeout(() => { try { restore(store); if (onChange) onChange(); } catch {} }, 300);
    });
  } catch { return null; }
}

module.exports = { restore, persist, watch, listModels, getKey, snapshot, registerConnector, listConnectors, getConnectorLaunch, SHARED, KEYS_DIR, MAP };
