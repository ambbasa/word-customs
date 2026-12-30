'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wordCustomsSteam', {
  isSteam: true,
  unlock: (id) => ipcRenderer.invoke('steam:unlock', id),
  syncAll: (ids) => ipcRenderer.invoke('steam:syncAll', ids)
});
