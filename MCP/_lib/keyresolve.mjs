/**
 * keyresolve.mjs — Brücke von den (ESM-)MCP-Servern zur zentralen lokalen Key-DB.
 *
 * Grundsatz (CLAUDE.md): ALLE lokalen Eigen-Apps holen Keys/OAuth/MCP-Server aus EINER
 * lokalen DB (C:\Users\ModBot\Keys\agentic-keys.local.json) — **erst lokal, dann online**.
 *
 * Auflösungs-Reihenfolge für einen Token:
 *   1) zentrale Key-DB (shared[name])      ← lokal zuerst
 *   2) ENV-Variable (envVar)               ← Online-/Fallback-Weg
 *
 * Die keylib liegt als CommonJS außerhalb des Repos; wir laden sie via createRequire.
 * Ort überschreibbar via ENV AGENTIC_KEYS_LIB (Datei) bzw. AGENTIC_KEYS_DIR (Ordner).
 */
import { createRequire } from 'module';
import * as path from 'path';
import * as os from 'os';

const require = createRequire(import.meta.url);

function loadKeylib() {
  const candidates = [
    process.env.AGENTIC_KEYS_LIB,
    path.join(process.env.AGENTIC_KEYS_DIR || path.join(os.homedir(), 'Keys'), 'lib', 'keylib.js'),
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (_) { /* nächsten Kandidaten versuchen */ }
  }
  return null;
}

const keylib = loadKeylib();

/** true, wenn die zentrale Key-DB erreichbar ist. */
export const hasLocalKeyDb = !!keylib;

/**
 * Token auflösen: erst lokale Key-DB, dann ENV.
 * @param {string} name   Credential-Name in der DB (z.B. 'notion', 'slack', 'github')
 * @param {string} envVar Name der ENV-Variable als Fallback (z.B. 'NOTION_TOKEN')
 * @returns {{ token: string, source: string }}
 */
export function resolveToken(name, envVar) {
  if (keylib && typeof keylib.resolveToken === 'function') {
    return keylib.resolveToken(name, envVar);
  }
  // Fallback, falls eine ältere keylib ohne resolveToken vorliegt
  if (keylib && typeof keylib.getKey === 'function') {
    const local = keylib.getKey(name);
    if (local) return { token: local, source: 'lokale Key-DB (agentic-keys.local.json)' };
  }
  if (envVar && process.env[envVar]) return { token: process.env[envVar], source: `ENV ${envVar}` };
  return { token: '', source: 'nicht gefunden' };
}

/** Registrierten MCP-Server-Eintrag holen (oder null). */
export function getMcpServer(name) {
  return keylib && keylib.getMcpServer ? keylib.getMcpServer(name) : null;
}

/** OAuth-/Browser-Connector-Eintrag holen (oder null). */
export function getConnector(name) {
  return keylib && keylib.getConnector ? keylib.getConnector(name) : null;
}
