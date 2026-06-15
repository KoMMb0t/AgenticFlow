/**
 * AgenticFlow — Main Process
 * 3-Panel: Links (Clouds/Konneктoren) | Mitte (Chat/Projekt) | Rechts (Agenten/Apps)
 */

const { app, BrowserWindow, BrowserView, ipcMain, session, Menu, shell, screen } = require('electron');
const path  = require('path');
const Store = require('electron-store');
const { registerHandlers }    = require('./claude-api');
const { registerBleHandlers } = require('./ble');
const startApiServer          = require('./api-server');
const { registerPerfectMemory } = require('./perfect-memory');

const store = new Store({
  defaults: {
    windowBounds:    { width: 1500, height: 950 },
    leftCollapsed:   false,
    rightCollapsed:  false,
    leftWidth:       260,
    rightWidth:      360,
    connectors:      [],          // left-panel cloud/service connectors
    rightApps:       [],          // right-panel agent/browser apps
    activeCenterId:  null,        // null = project/chat mode
    activeRightId:   null,
    projects:        [],
    activeProjectId: null,
    perfectMemory:   [],
    apiKeys:         {},
    chatHistory:     [],
  }
});

// Lokale, git-freie Keys aus dem gemeinsamen Schlüsselordner laden (vor allem Claude/Anthropic).
// Bleibt bei Update/Neuinstallation erhalten und wird mit AgenticBubble geteilt.
const keysync = require('./keysync');
try { keysync.restore(store); } catch (e) { console.warn('[keysync] restore:', e.message); }
// Live: ändert eine andere App (AgenticBubble/OpenClaw) einen Key, sofort übernehmen
try { keysync.watch(store, () => { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('keys-updated'); } catch {} } }); } catch {}
// Renderer-Zugriff auf die zentrale Key-DB (Modelle aus catalog + Key local-first)
ipcMain.handle('keys-models', (_e, provider) => { try { return keysync.listModels(provider); } catch { return []; } });
ipcMain.handle('keys-get',    (_e, provider) => { try { return keysync.getKey(provider); } catch { return ''; } });
// Zentrale Connector-Liste (für „local-first": vorhandene Zugänge abfragen, statt neu einloggen)
ipcMain.handle('keys-connectors', () => { try { return keysync.listConnectors().map(n => keysync.getConnectorLaunch(n)); } catch { return []; } });

// Register Claude API & memory handlers (+ lernendes Perfect Memory)
const perfectMemory = registerPerfectMemory(store, ipcMain);
registerHandlers(store, perfectMemory);
registerBleHandlers(store);

// Start API Server (für Perplexity MCP-Konnektor)
let apiServer = null;
try {
  const apiKey = store.get('apiKeys.claude');
  apiServer = startApiServer(store, apiKey);
} catch (err) {
  console.warn('[API] API-Server konnte nicht starten:', err.message);
}

// ── Connector templates (left sidebar) ──────────────────────
const CONNECTOR_TEMPLATES = [
  // ☁ Cloud Storage
  { id: 'google-drive', name: 'Google Drive',  url: 'https://drive.google.com',     icon: '📁', color: '#0f9d58', cat: 'cloud'   },
  { id: 'onedrive',     name: 'OneDrive',       url: 'https://onedrive.live.com',    icon: '☁',  color: '#0078d4', cat: 'cloud'   },
  { id: 'dropbox',      name: 'Dropbox',        url: 'https://dropbox.com',          icon: '📦', color: '#0061ff', cat: 'cloud'   },
  { id: 'terabox',      name: 'TeraBox',        url: 'https://www.terabox.com',      icon: '🗃',  color: '#ff6b35', cat: 'cloud'   },
  { id: 'mega',         name: 'MEGA',           url: 'https://mega.nz',             icon: '🔒', color: '#d9272e', cat: 'cloud'   },
  { id: 'nextcloud',    name: 'Nextcloud',      url: '',                            icon: '🌩',  color: '#0082c9', cat: 'cloud'   },
  { id: 'icloud',       name: 'iCloud',         url: 'https://www.icloud.com',      icon: '🍎', color: '#888',    cat: 'cloud'   },
  // 📧 Kommunikation
  { id: 'gmail',           name: 'Gmail',            url: 'https://mail.google.com',              icon: '✉',  color: '#ea4335', cat: 'comms'   },
  { id: 'outlook',         name: 'Outlook',          url: 'https://outlook.live.com',             icon: '📧', color: '#0078d4', cat: 'comms'   },
  { id: 'protonmail',      name: 'ProtonMail',       url: 'https://mail.proton.me',               icon: '🛡',  color: '#6d4aff', cat: 'comms'   },
  { id: 'infomaniak-mail', name: 'Infomaniak Mail',  url: 'https://mail.infomaniak.com',          icon: '📮', color: '#1a73e8', cat: 'comms'   },
  // 🔧 Entwicklung / Tools
  { id: 'github',          name: 'GitHub',           url: 'https://github.com',                   icon: '⚡', color: '#58a6ff', cat: 'dev'     },
  { id: 'gitlab',          name: 'GitLab',           url: 'https://gitlab.com',                   icon: '🦊', color: '#fc6d26', cat: 'dev'     },
  { id: 'bitbucket',       name: 'Bitbucket',        url: 'https://bitbucket.org',                icon: '🪣', color: '#0052cc', cat: 'dev'     },
  { id: 'google-cloud',    name: 'Google Cloud',     url: 'https://console.cloud.google.com',     icon: '☁',  color: '#4285f4', cat: 'dev'     },
  { id: 'notion',       name: 'Notion',         url: 'https://notion.so',           icon: 'N',  color: '#fff',    cat: 'tool'    },
  { id: 'trello',       name: 'Trello',         url: 'https://trello.com',          icon: '📋', color: '#0052cc', cat: 'tool'    },
  { id: 'figma',        name: 'Figma',          url: 'https://figma.com',           icon: '🎨', color: '#a259ff', cat: 'tool'    },
  { id: 'perfect-memory', name: 'Perfect Memory', url: '',                          icon: '🧠', color: '#b85cff', cat: 'tool', localApp: 'Perfect Memory' },
  { id: 'custom',       name: 'Benutzerdefiniert', url: '',                         icon: '⚙',  color: '#888',    cat: 'custom'  },
];

// ── Right panel templates (agents & apps) ──────────────────
const RIGHT_TEMPLATES = [
  // 🤖 KI-Agenten
  { id: 'manus',        name: 'Manus',          url: 'https://manus.im',             icon: 'M',  color: '#6c63ff', cat: 'ai'      },
  { id: 'chatgpt',      name: 'ChatGPT',        url: 'https://chat.openai.com',      icon: '🤖', color: '#10a37f', cat: 'ai'      },
  { id: 'gemini',       name: 'Gemini',         url: 'https://gemini.google.com',    icon: '✦',  color: '#4285f4', cat: 'ai'      },
  { id: 'claude-web',   name: 'Claude',         url: 'https://claude.ai',            icon: '⚗',  color: '#cc785c', cat: 'ai'      },
  { id: 'perplexity',   name: 'Perplexity',     url: 'https://perplexity.ai',        icon: '◎',  color: '#20808d', cat: 'ai'      },
  { id: 'copilot',      name: 'Copilot',        url: 'https://copilot.microsoft.com',icon: '◈',  color: '#0078d4', cat: 'ai'      },
  { id: 'grok',         name: 'Grok',           url: 'https://grok.com',             icon: 'X',  color: '#aaa',    cat: 'ai'      },
  { id: 'monica',       name: 'Monica',         url: 'https://monica.im',            icon: '🌸', color: '#ff6b9d', cat: 'ai'      },
  // 💬 Kommunikation
  { id: 'slack',        name: 'Slack',          url: 'https://app.slack.com',        icon: 'S',  color: '#4a154b', cat: 'comms'   },
  { id: 'discord',      name: 'Discord',        url: 'https://discord.com/app',      icon: 'D',  color: '#5865f2', cat: 'comms'   },
  { id: 'telegram',     name: 'Telegram',       url: 'https://web.telegram.org',     icon: 'T',  color: '#0088cc', cat: 'comms'   },
  { id: 'whatsapp',     name: 'WhatsApp',       url: 'https://web.whatsapp.com',     icon: 'W',  color: '#25d366', cat: 'comms'   },
  { id: 'kchat',        name: 'kChat',          url: 'https://kchat.infomaniak.com', icon: '💬', color: '#1a73e8', cat: 'comms'   },
  { id: 'twitter',      name: 'X / Twitter',    url: 'https://x.com',               icon: 'X',  color: '#e7e9ea', cat: 'social'  },
  { id: 'custom',       name: 'Benutzerdefiniert', url: '',                          icon: '⚙',  color: '#888',    cat: 'custom'  },
];

// ── Window & View management ─────────────────────────────────
let mainWindow      = null;
let centerViews     = new Map(); // connectorId -> BrowserView
let rightViews      = new Map(); // appId       -> BrowserView
let activeCenterId  = store.get('activeCenterId');
let activeRightId   = store.get('activeRightId');
let centerBounds    = null;
let rightBounds     = null;

/** Begrenzt Fenster-Bounds auf den sichtbaren Arbeitsbereich (ohne Taskleiste). */
function fitToWorkArea(saved = {}, defWidth = 1500, defHeight = 950) {
  const hasPos  = Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const display = hasPos
    ? screen.getDisplayMatching({ x: saved.x, y: saved.y, width: saved.width || defWidth, height: saved.height || defHeight })
    : screen.getPrimaryDisplay();
  const wa = display.workArea;

  const width  = Math.min(saved.width  || defWidth,  wa.width);
  const height = Math.min(saved.height || defHeight, wa.height);
  let x = hasPos ? saved.x : wa.x + Math.round((wa.width  - width)  / 2);
  let y = hasPos ? saved.y : wa.y + Math.round((wa.height - height) / 2);
  x = Math.min(Math.max(x, wa.x), wa.x + wa.width  - width);
  y = Math.min(Math.max(y, wa.y), wa.y + wa.height - height);

  return { x, y, width, height };
}

function createMainWindow() {
  const { x, y, width, height } = fitToWorkArea(store.get('windowBounds'));

  mainWindow = new BrowserWindow({
    x, y, width, height,
    minWidth: 900, minHeight: 650,
    title: 'AgenticFlow',
    backgroundColor: '#09090f',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
    store.set('windowBounds', mainWindow.getBounds());
  };
  // Nach Verschieben/Resize: nie hinter der Taskleiste stehen lassen → zurückklemmen
  let clampTimer = null;
  const clampNow = () => {
    if (!mainWindow || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
    const cur = mainWindow.getBounds();
    const fit = fitToWorkArea(cur, cur.width, cur.height);
    if (fit.x !== cur.x || fit.y !== cur.y || fit.width !== cur.width || fit.height !== cur.height) {
      mainWindow.setBounds(fit);
    }
    saveBounds();
  };
  const clampSoon = () => { clearTimeout(clampTimer); clampTimer = setTimeout(clampNow, 350); };
  mainWindow.on('resize', () => {
    saveBounds();
    clampSoon();
    mainWindow.webContents.send('window-resized');
  });
  mainWindow.on('move', clampSoon);
  mainWindow.on('closed', () => { mainWindow = null; centerViews.clear(); rightViews.clear(); });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.webContents.on('did-finish-load', initApp);
}

function initApp() {
  const connectors = store.get('connectors');
  const rightApps  = store.get('rightApps');

  connectors.forEach(c => makeCenterView(c));
  rightApps.forEach(a => makeRightView(a));

  mainWindow.webContents.send('app-ready', {
    connectors,
    rightApps,
    activeCenterId,
    activeRightId,
    leftCollapsed:    store.get('leftCollapsed'),
    rightCollapsed:   store.get('rightCollapsed'),
    connTemplates:    CONNECTOR_TEMPLATES,
    rightTemplates:   RIGHT_TEMPLATES,
    projects:         store.get('projects'),
    activeProjectId:  store.get('activeProjectId'),
    apiKeys:          store.get('apiKeys', {}),
    chatHistory:      store.get('chatHistory'),
    perfectMemory:    store.get('perfectMemory', []),
  });
}

// ── BrowserView helpers ──────────────────────────────────────

function makeCenterView(conn) {
  if (centerViews.has(conn.instanceId)) return;
  const v = new BrowserView({ webPreferences: { partition: conn.partition, nodeIntegration: false, contextIsolation: true } });
  if (conn.url) v.webContents.loadURL(conn.url).catch(() => {});
  centerViews.set(conn.instanceId, v);
}

function makeRightView(app) {
  if (rightViews.has(app.instanceId)) return;
  const v = new BrowserView({ webPreferences: { partition: app.partition, nodeIntegration: false, contextIsolation: true } });
  if (app.url) v.webContents.loadURL(app.url).catch(() => {});
  rightViews.set(app.instanceId, v);
}

function refreshViews() {
  if (!mainWindow) return;
  mainWindow.getBrowserViews().forEach(v => mainWindow.removeBrowserView(v));

  if (activeCenterId && centerBounds && centerViews.has(activeCenterId)) {
    const v = centerViews.get(activeCenterId);
    mainWindow.addBrowserView(v);
    v.setBounds(centerBounds);
    v.setAutoResize({ width: true, height: true });
  }

  if (activeRightId && rightBounds && rightViews.has(activeRightId) && !store.get('rightCollapsed')) {
    const v = rightViews.get(activeRightId);
    mainWindow.addBrowserView(v);
    v.setBounds(rightBounds);
    v.setAutoResize({ width: true, height: true });
  }
}

// ── IPC: Layout ──────────────────────────────────────────────

ipcMain.on('update-layout', (_, bounds) => {
  centerBounds = bounds.center || null;
  rightBounds  = bounds.right  || null;
  refreshViews();
});

// ── IPC: Connectors (left) ───────────────────────────────────

ipcMain.handle('add-connector', (_, payload) => {
  const { templateId, label, customUrl, accountIndex } = payload || {};
  const tpl = CONNECTOR_TEMPLATES.find(t => t.id === templateId);

  // v1.0: Renderer (AccountManager) liefert komplette Account-Objekte mit
  // eigener instanceId + partition — diese WIEDERVERWENDEN (Multi-Account!).
  const instanceId = payload?.instanceId || `conn_${templateId || 'custom'}_${Date.now()}`;

  // Existiert schon? → vorhandenen Connector samt View zurückgeben
  const list = store.get('connectors');
  const existing = list.find(c => c.instanceId === instanceId);
  if (existing) {
    if (!existing.localApp && !centerViews.has(instanceId)) makeCenterView(existing);
    return existing;
  }

  const conn = {
    instanceId,
    templateId:   templateId || 'custom',
    name:         payload?.name  || tpl?.name  || 'App',
    label:        payload?.label || label || `Account ${accountIndex || 1}`,
    url:          payload?.url   || customUrl || tpl?.url || '',
    icon:         payload?.icon  || tpl?.icon  || '⚙',
    color:        payload?.color || tpl?.color || '#888',
    cat:          payload?.cat   || tpl?.cat   || 'service',
    localApp:     payload?.localApp || tpl?.localApp || null,
    partition:    payload?.partition || `persist:${instanceId}`,
  };

  if (!conn.localApp && !conn.url) return null; // nichts zu öffnen

  list.push(conn);
  store.set('connectors', list);
  if (!conn.localApp) makeCenterView(conn); // local apps get no BrowserView
  applyNetworkAccessToPartition(conn.partition);
  // Connector zentral in der Key-DB registrieren → andere Apps können ihn abfragen,
  // Login-Partition bleibt gemerkt (persistenter Zugang). Multi-Account: accounts[].
  try {
    const cKey = (conn.templateId && conn.templateId !== 'custom') ? conn.templateId : (conn.name || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    keysync.registerConnector(cKey, { label: conn.name, url: conn.url, auth: 'oauth', access: 'browser', partition: conn.partition, account: { instanceId: conn.instanceId, partition: conn.partition, label: conn.label } });
  } catch (e) { console.warn('[keysync] registerConnector:', e.message); }
  return conn;
});

ipcMain.on('remove-connector', (_, instanceId) => {
  const v   = centerViews.get(instanceId);
  const all = store.get('connectors');
  const c   = all.find(x => x.instanceId === instanceId);
  if (v) {
    mainWindow.removeBrowserView(v);
    if (c) session.fromPartition(c.partition).clearStorageData().catch(() => {});
    centerViews.delete(instanceId);
  }
  store.set('connectors', all.filter(x => x.instanceId !== instanceId));
  if (activeCenterId === instanceId) {
    activeCenterId = null;
    store.set('activeCenterId', null);
    refreshViews();
  }
  mainWindow.webContents.send('connector-removed', instanceId);
});

// ── IPC: Right apps ──────────────────────────────────────────

ipcMain.handle('add-right-app', (_, { templateId, label, customUrl, accountIndex }) => {
  const tpl = RIGHT_TEMPLATES.find(t => t.id === templateId);
  if (!tpl) return null;

  const instanceId = `rapp_${templateId}_${Date.now()}`;
  const appData = {
    instanceId,
    templateId,
    name:      tpl.name,
    label:     label || `Account ${accountIndex || 1}`,
    url:       customUrl || tpl.url,
    icon:      tpl.icon,
    color:     tpl.color,
    cat:       tpl.cat,
    partition: `persist:${instanceId}`,
  };

  const apps = store.get('rightApps');
  apps.push(appData);
  store.set('rightApps', apps);
  makeRightView(appData);
  return appData;
});

ipcMain.on('remove-right-app', (_, instanceId) => {
  const v   = rightViews.get(instanceId);
  const all = store.get('rightApps');
  const a   = all.find(x => x.instanceId === instanceId);
  if (v) {
    mainWindow.removeBrowserView(v);
    if (a) session.fromPartition(a.partition).clearStorageData().catch(() => {});
    rightViews.delete(instanceId);
  }
  store.set('rightApps', all.filter(x => x.instanceId !== instanceId));
  if (activeRightId === instanceId) {
    activeRightId = null;
    store.set('activeRightId', null);
    refreshViews();
  }
  mainWindow.webContents.send('right-app-removed', instanceId);
});

// ── IPC: Switching ───────────────────────────────────────────

ipcMain.on('switch-center', (_, id) => {
  activeCenterId = id;
  store.set('activeCenterId', id);
  refreshViews();
});

ipcMain.on('switch-right', (_, id) => {
  activeRightId = id;
  store.set('activeRightId', id);
  refreshViews();
});

ipcMain.on('set-left-collapsed',  (_, v) => { store.set('leftCollapsed', v); });
ipcMain.on('set-right-collapsed', (_, v) => { store.set('rightCollapsed', v); refreshViews(); });

ipcMain.on('reload-view', (_, { panel, instanceId }) => {
  const map = panel === 'center' ? centerViews : rightViews;
  map.get(instanceId)?.webContents.reload();
});

ipcMain.on('logout-account', (_, { panel, instanceId }) => {
  const map  = panel === 'center' ? centerViews : rightViews;
  const list = panel === 'center' ? store.get('connectors') : store.get('rightApps');
  const acc  = list.find(a => a.instanceId === instanceId);
  if (!acc) return;
  session.fromPartition(acc.partition).clearStorageData()
    .then(() => { map.get(instanceId)?.webContents.loadURL(acc.url).catch(() => {}); })
    .catch(() => {});
});

ipcMain.on('set-active-project', (_, id) => {
  store.set('activeProjectId', id);
});

ipcMain.on('save-chat-message', (_, msg) => {
  const h = store.get('chatHistory');
  h.push(msg);
  if (h.length > 500) h.splice(0, h.length - 500);
  store.set('chatHistory', h);
});

ipcMain.on('clear-chat-history', () => store.set('chatHistory', []));

// Open URL in default system browser (for API key pages)
ipcMain.on('open-external', (_, url) => shell.openExternal(url).catch(() => {}));

// ── AgenticBubble (eigenständige Desktop-App) starten/stoppen ─
let agenticBubbleProc = null;
ipcMain.handle('agenticbubble-toggle', () => {
  if (agenticBubbleProc && !agenticBubbleProc.killed) {
    try { agenticBubbleProc.kill(); } catch {}
    agenticBubbleProc = null;
    return { running: false };
  }
  const { spawn } = require('child_process');
  const fs = require('fs');
  const dir = path.join('C:', 'Users', 'ModBot', 'GitHub', 'AgenticBubble');
  const exe = path.join(dir, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!fs.existsSync(exe)) return { running: false, error: 'AgenticBubble nicht installiert (npm install im AgenticBubble-Ordner fehlt).' };
  try {
    agenticBubbleProc = spawn(exe, ['.', '--disable-gpu'], { cwd: dir, windowsHide: false, stdio: 'ignore' });
    agenticBubbleProc.on('exit', () => { agenticBubbleProc = null; });
    return { running: true };
  } catch (e) { return { running: false, error: e.message }; }
});
app.on('before-quit', () => { try { agenticBubbleProc?.kill(); } catch {} });

// ── Netzwerk-Freigabe (Netzgabe-Toggle) ──────────────────────
// false = alle Konnektor-BrowserViews werden vom Netz getrennt.
function applyNetworkAccessToPartition(partition) {
  const enabled = store.get('networkAccess', true);
  try {
    const ses = session.fromPartition(partition);
    ses.webRequest.onBeforeRequest((details, cb) => {
      cb({ cancel: !store.get('networkAccess', true) });
    });
    if (!enabled) console.log('[Netzgabe] Partition gesperrt:', partition);
  } catch (e) { console.log('[Netzgabe] Fehler:', e.message); }
}

function applyNetworkAccessAll() {
  const parts = new Set();
  store.get('connectors', []).forEach(c => c.partition && parts.add(c.partition));
  store.get('rightApps', []).forEach(a => a.partition && parts.add(a.partition));
  parts.forEach(p => applyNetworkAccessToPartition(p));
}

ipcMain.on('set-network-access', (_, enabled) => {
  store.set('networkAccess', !!enabled);
  applyNetworkAccessAll();
});

// ── Local desktop apps (e.g. Perfect Memory) ─────────────────
// Resolves a Start-menu app by name via Get-StartApps and launches it.
ipcMain.handle('launch-local-app', (_, appName) => new Promise(resolve => {
  if (!appName || typeof appName !== 'string') return resolve({ ok: false, error: 'invalid name' });
  const psScript =
    `$app = Get-StartApps | Where-Object { $_.Name -like '*${appName.replace(/'/g, "''")}*' } | Select-Object -First 1; ` +
    `if ($app) { Start-Process ('shell:AppsFolder\\' + $app.AppID); 'OK' } else { 'NOTFOUND' }`;
  const { execFile: ef } = require('child_process');
  ef('powershell', ['-NoProfile', '-Command', psScript], { encoding: 'utf8' }, (err, out) => {
    if (err)                          return resolve({ ok: false, error: err.message });
    if (out.trim() === 'NOTFOUND')    return resolve({ ok: false, error: `App "${appName}" nicht gefunden` });
    resolve({ ok: true });
  });
}));

// ── OAuth Login-Fenster (Identity-Provider, geteilte Partition) ──
// Öffnet ein echtes Login-Popup in der Partition des Accounts,
// damit nach dem Login die Session auch im Connector-BrowserView gilt (SSO).
ipcMain.handle('open-oauth-window', (_, { url, partition, title } = {}) => new Promise(resolve => {
  if (!url) return resolve({ ok: false, error: 'keine URL' });
  try {
    const authBounds = fitToWorkArea({}, 520, 680);
    const authWin = new BrowserWindow({
      width: authBounds.width, height: authBounds.height,
      parent: mainWindow, modal: false,
      title: title || 'Anmelden',
      autoHideMenuBar: true,
      backgroundColor: '#0d0d1a',
      webPreferences: {
        partition: partition || undefined,   // gleiche Session wie der Connector!
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    authWin.loadURL(url).catch(() => {});
    authWin.once('ready-to-show', () => authWin.show());
    authWin.on('closed', () => resolve({ ok: true }));
  } catch (e) { resolve({ ok: false, error: e.message }); }
}));

// ── MCP-Server starten (lokaler Node-Server unter /MCP/<name>) ──
const mcpProcs = new Map(); // id -> child process
ipcMain.handle('launch-mcp-server', (_, { id, name, port } = {}) => new Promise(resolve => {
  if (!id) return resolve({ ok: false, error: 'keine id' });
  if (mcpProcs.has(id)) return resolve({ ok: true, already: true });
  const { spawn } = require('child_process');
  const dir = path.join(__dirname, '..', 'MCP', name || id);
  if (!require('fs').existsSync(dir)) {
    return resolve({ ok: false, error: `MCP-Ordner fehlt: ${dir}` });
  }
  try {
    const proc = spawn('npm', ['start'], {
      cwd: dir, shell: true, env: { ...process.env, PORT: String(port || '') },
      windowsHide: true,
    });
    mcpProcs.set(id, proc);
    proc.on('exit', () => mcpProcs.delete(id));
    resolve({ ok: true });
  } catch (e) { resolve({ ok: false, error: e.message }); }
}));

ipcMain.handle('stop-mcp-server', (_, id) => {
  const p = mcpProcs.get(id);
  if (p) { try { p.kill(); } catch {} mcpProcs.delete(id); }
  return { ok: true };
});

// Beim App-Beenden alle MCP-Server stoppen
app.on('before-quit', () => { mcpProcs.forEach(p => { try { p.kill(); } catch {} }); });

// ── Local network / WiFi / Bluetooth ────────────────────────
const { execFile } = require('child_process');

ipcMain.handle('get-wifi-info', () => new Promise(resolve => {
  execFile('netsh', ['wlan', 'show', 'interfaces'], { encoding: 'utf8' }, (err, out) => {
    if (err) return resolve({ name: 'Nicht verbunden', strength: 0 });
    const nameMatch     = out.match(/\s+SSID\s+:\s(.+)/);
    const signalMatch   = out.match(/\s+Signal\s+:\s(\d+)%/);
    resolve({
      name:     nameMatch   ? nameMatch[1].trim()   : 'Nicht verbunden',
      strength: signalMatch ? parseInt(signalMatch[1]) : 0,
    });
  });
}));

ipcMain.handle('scan-network', () => new Promise(resolve => {
  // arp -a gibt alle bekannten Geräte im LAN zurück
  execFile('arp', ['-a'], { encoding: 'utf8' }, (err, out) => {
    if (err) return resolve([]);
    const devices = [];
    const lines = out.split('\n');
    for (const line of lines) {
      const m = line.match(/(\d+\.\d+\.\d+\.\d+)\s+([\w-]+)\s+(\w+)/);
      if (m && m[3] === 'dynamic') {
        devices.push({ ip: m[1], mac: m[2] });
      }
    }
    resolve(devices.slice(0, 12)); // max 12 Geräte
  });
}));

ipcMain.handle('get-bt-devices', () => new Promise(resolve => {
  // PowerShell: Bluetooth-Geräte auflesen
  const ps = 'Get-PnpDevice -Class Bluetooth | Where-Object {$_.Status -eq "OK"} | Select-Object -First 8 FriendlyName,Status | ConvertTo-Json';
  execFile('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }, (err, out) => {
    if (err || !out.trim()) return resolve([]);
    try {
      const raw = JSON.parse(out.trim());
      const arr = Array.isArray(raw) ? raw : [raw];
      resolve(arr.map(d => ({ name: d.FriendlyName, status: d.Status })));
    } catch { resolve([]); }
  });
}));

// ── Auto-Update: beim Start die neueste Version vom Repo holen ──
// Läuft nur, wenn die App aus einem Git-Klon gestartet wird.
// Änderungen wirken ab dem NÄCHSTEN Start (Code ist dann schon geladen).
function autoUpdateRepo() {
  const repoDir = path.join(__dirname, '..');
  const fs = require('fs');
  if (!fs.existsSync(path.join(repoDir, '.git'))) return; // kein Git-Klon → überspringen
  execFile('git', ['-C', repoDir, 'pull', '--ff-only'], { encoding: 'utf8', timeout: 20000 }, (err, out) => {
    if (err) { console.log('[AutoUpdate] übersprungen:', err.message); return; }
    if (out && !/Already up to date/i.test(out)) {
      console.log('[AutoUpdate] Neue Version geholt — wird beim nächsten Start aktiv.\n' + out);
      if (mainWindow) mainWindow.webContents.send('app-updated');
    }
  });
}

// ── App lifecycle ────────────────────────────────────────────

// Transiente Windows-Schreibfehler von electron-store (atomic rename) nicht crashen lassen
process.on('uncaughtException', (err) => {
  const m = String(err && err.message || err);
  if (/\b(EPERM|EBUSY|EEXIST)\b/.test(m) && /(rename|config\.json|\.tmp-)/.test(m)) {
    console.warn('[store] transienter Schreibfehler ignoriert:', m);
    return;
  }
  console.error('[main] Uncaught:', err);
});

// Single-Instance-Lock: nur EINE AgenticFlow-Instanz — sonst schreiben mehrere
// Prozesse gleichzeitig dieselbe config.json (atomic rename) → EPERM-Crash.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.on('ready', () => { createMainWindow(); applyNetworkAccessAll(); autoUpdateRepo(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (!mainWindow) createMainWindow(); });
}
