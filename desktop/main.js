// Recipix (formerly bitrecipe) for Windows: an Electron window around the same app/ folder the
// Android app uses. Same 128bit account, same sync, same recipes.
const { app, BrowserWindow, Menu, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_DIR = path.join(__dirname, 'app');
// Recipe sites, TikTok and Instagram answer phones best: match the Android app.
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

// The app is served from app://bitrecipe/ (a real origin, so its saved recipes,
// sign-in and ES modules all work like a website would).
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

// The app was called bitrecipe before it became Recipix. Keep its data folder
// (%APPDATA%\bitrecipe) so recipes and sign-in survive the rename.
app.setPath('userData', path.join(app.getPath('appData'), 'bitrecipe'));

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('com.bit128.bitrecipe.desktop'); // Windows notifications + taskbar grouping

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 560, height: 960, minWidth: 380, minHeight: 600,
    backgroundColor: '#0b0b16', title: 'Recipix', show: false,
    icon: path.join(APP_DIR, 'logo-512.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      // Importing reads recipe pages from other sites, like the Android app does
      // (there CapacitorHttp skips the browser's cross-site rules).
      webSecurity: false,
      spellcheck: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.loadURL('app://bitrecipe/index.html');
  // Links open in the normal browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  // Ctrl+R / F5 reload, Ctrl+Shift+I dev tools (handy for import reports)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) win.webContents.reload();
    if (input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['*://*.tiktok.com/*', '*://*.instagram.com/*'] }, (details, cb) => {
    details.requestHeaders['User-Agent'] = MOBILE_UA;
    cb({ requestHeaders: details.requestHeaders });
  });
  createWindow();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
