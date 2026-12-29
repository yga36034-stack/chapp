const { app, BrowserWindow, Menu, Tray, desktopCapturer, ipcMain, net, protocol, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', 'renderer');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const ORIGIN = 'app://chapp';
let win, tray, quitting = false, pendingLink = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();
if (process.defaultApp) app.setAsDefaultProtocolClient('chapp', process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient('chapp');

const findLink = (argv) => argv.find((a) => a.startsWith('chapp://auth/callback'));
function deliver(url) {
  if (!url) return;
  if (win && !win.webContents.isLoading()) win.webContents.send('deeplink', url);
  else pendingLink = url;
}
function show() { win.show(); if (win.isMinimized()) win.restore(); win.focus(); }

app.on('second-instance', (_e, argv) => { show(); deliver(findLink(argv)); });
app.on('open-url', (e, url) => { e.preventDefault(); deliver(url); });

const tokenFile = () => path.join(app.getPath('userData'), 'session.bin');
const trusted = (e) => e.senderFrame?.url.startsWith(ORIGIN);
ipcMain.handle('tokens:get', (e) => {
  if (!trusted(e)) return null;
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(tokenFile()))); } catch { return null; }
});
ipcMain.handle('tokens:set', (e, t) => {
  if (!trusted(e)) return;
  if (!t) return fs.rmSync(tokenFile(), { force: true });
  if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(tokenFile(), safeStorage.encryptString(JSON.stringify(t)));
});
ipcMain.handle('open-external', (e, url) => {
  if (trusted(e) && /^https?:\/\//.test(url)) return shell.openExternal(url);
});

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    let file = path.join(ROOT, decodeURIComponent(new URL(req.url).pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    return net.fetch(pathToFileURL(file).toString());
  });

  const allowed = ['media', 'notifications', 'display-capture', 'fullscreen'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(wc.getURL().startsWith(ORIGIN) && allowed.includes(permission)));
  // Windows 11 sistem seçicisi; desteklenmiyorsa birincil ekran paylaşılır.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb({ video: s[0] }));
  }, { useSystemPicker: true });

  win = new BrowserWindow({
    width: 1100, height: 750, minWidth: 420, minHeight: 500, icon: ICON, backgroundColor: '#0f1117', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) e.preventDefault(); });
  win.webContents.on('did-finish-load', () => { if (pendingLink) { deliver(pendingLink); pendingLink = null; } });
  // Kapatınca tepside kal: gelen aramalar duyulmaya devam etsin.
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  void win.loadURL(`${ORIGIN}/index.html`);
  pendingLink ??= findLink(process.argv) ?? null;

  tray = new Tray(ICON);
  tray.setToolTip('Chapp');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Aç', click: show }, { label: 'Çıkış', click: () => app.quit() }]));
  tray.on('click', show);

  // Güncelleme akışı yalnızca yayın adresiyle derlenen paketlerde çalışır (CI).
  if (app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.on('update-available', async (info) => {
      const { response } = await require('electron').dialog.showMessageBox(win, {
        message: `Chapp ${info.version} hazır.`, buttons: ['Güncelle', 'Sonra'], cancelId: 1,
      });
      if (response === 0) autoUpdater.downloadUpdate().catch(console.error);
    });
    // Sessiz kurar (sihirbaz yok) ve uygulamayı yeniden açar.
    autoUpdater.on('update-downloaded', () => { quitting = true; autoUpdater.quitAndInstall(true, true); });
    autoUpdater.autoDownload = false;
    autoUpdater.checkForUpdates().catch(console.error);
  }
});
app.on('before-quit', () => { quitting = true; });
