const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  authComplete: (idToken) => ipcRenderer.invoke('firebase-auth-complete', idToken)
});
