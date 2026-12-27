const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chappDesktop', {
  getTokens: () => ipcRenderer.invoke('tokens:get'),
  setTokens: (t) => ipcRenderer.invoke('tokens:set', t),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onDeepLink: (cb) => {
    const handler = (_e, url) => cb(url);
    ipcRenderer.on('deeplink', handler);
    return () => ipcRenderer.removeListener('deeplink', handler);
  },
});
