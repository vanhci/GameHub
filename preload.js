const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gamehub', {
  scan: () => ipcRenderer.invoke('gamehub:scan'),
  launch: uri => ipcRenderer.invoke('gamehub:launch', uri),
  openPath: target => ipcRenderer.invoke('gamehub:openPath', target),
  version: process.env.npm_package_version || '1.0.0'
});
