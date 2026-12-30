'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const ACH_MAP_DATA = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'steam-achievements-map.json'), 'utf8')
);
const ACH_API_BY_ID = new Map(
  (ACH_MAP_DATA.achievements || []).map(a => [a.id, a.steamApiName])
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function resolveWebRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'web');
  }
  return path.resolve(__dirname, '..');
}

function initSteamClient() {
  try {
    const steamworks = require('steamworks.js');
    const appId = Number(process.env.STEAM_APP_ID || ACH_MAP_DATA.appIdPlaceholder || 480);
    const client = steamworks.init(appId);
    return client;
  } catch {
    return null;
  }
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

let staticServer = null;
let steamClient = null;

function unlockSteamAchievement(localId) {
  if (!steamClient || !steamClient.achievement) return false;
  const apiName = ACH_API_BY_ID.get(localId);
  if (!apiName) return false;
  try {
    return !!steamClient.achievement.activate(apiName);
  } catch {
    return false;
  }
}

ipcMain.handle('steam:unlock', (_ev, localId) => unlockSteamAchievement(localId));
ipcMain.handle('steam:syncAll', (_ev, ids) => {
  if (!Array.isArray(ids)) return 0;
  let count = 0;
  for (const id of ids) {
    if (unlockSteamAchievement(id)) count++;
  }
  return count;
});

app.whenReady().then(async () => {
  steamClient = initSteamClient();
  const webRoot = resolveWebRoot();
  const started = await startStaticServer(webRoot);
  staticServer = started.server;

  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    backgroundColor: '#12161B',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  await win.loadURL(`http://127.0.0.1:${started.port}/index.html`);
});

app.on('window-all-closed', () => {
  if (staticServer) {
    try { staticServer.close(); } catch {}
    staticServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
