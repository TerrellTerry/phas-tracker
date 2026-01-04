const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getEvidence: () => ipcRenderer.invoke('get-evidence'),
  saveEvidence: (evidence) => ipcRenderer.invoke('save-evidence', evidence),
  getGhosts: () => ipcRenderer.invoke('get-ghosts'),
  saveGhosts: (ghosts) => ipcRenderer.invoke('save-ghosts', ghosts),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  getColorTemplates: () => ipcRenderer.invoke('get-color-templates'),
  openConfigFolder: () => ipcRenderer.invoke('open-config-folder'),
  resetToDefaults: () => ipcRenderer.invoke('reset-to-defaults'),
  getUserConfigDir: () => ipcRenderer.invoke('get-user-config-dir'),
  
  // Update APIs
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (event, info) => callback(info)),
  onUpdateProgress: (callback) => ipcRenderer.on('update-progress', (event, progress) => callback(progress)),
  onUpdateDownloaded: (callback) => ipcRenderer.on('update-downloaded', (event, info) => callback(info)),
  
  // Firebase APIs
  firebase: {
    init: () => ipcRenderer.invoke('firebase-init'),
    openAuth: () => ipcRenderer.invoke('firebase-open-auth'),
    signIn: (idToken) => ipcRenderer.invoke('firebase-sign-in', idToken),
    signOut: () => ipcRenderer.invoke('firebase-sign-out'),
    getUser: () => ipcRenderer.invoke('firebase-get-user'),
    authComplete: (idToken) => ipcRenderer.invoke('firebase-auth-complete', idToken),
    restoreSession: () => ipcRenderer.invoke('firebase-restore-session'),
    
    createRoom: (name) => ipcRenderer.invoke('firebase-create-room', name),
    joinRoom: (code) => ipcRenderer.invoke('firebase-join-room', code),
    leaveRoom: () => ipcRenderer.invoke('firebase-leave-room'),
    deleteRoom: (code) => ipcRenderer.invoke('firebase-delete-room', code),
    getRoom: () => ipcRenderer.invoke('firebase-get-room'),
    
    getMembers: (code) => ipcRenderer.invoke('firebase-get-members', code),
    updateRole: (code, memberId, role) => ipcRenderer.invoke('firebase-update-role', code, memberId, role),
    removeMember: (code, memberId) => ipcRenderer.invoke('firebase-remove-member', code, memberId),
    getRole: (code) => ipcRenderer.invoke('firebase-get-role', code),
    
    syncData: (code, type, data, version) => ipcRenderer.invoke('firebase-sync-data', code, type, data, version),
    getData: (code, type) => ipcRenderer.invoke('firebase-get-data', code, type),
    startSync: (code) => ipcRenderer.invoke('firebase-start-sync', code),
    stopSync: () => ipcRenderer.invoke('firebase-stop-sync'),
    
    // Edit locks
    setLock: (code, configType, lock) => ipcRenderer.invoke('firebase-set-lock', code, configType, lock),
    getLock: (code, configType) => ipcRenderer.invoke('firebase-get-lock', code, configType),
    
    // For receiving real-time updates from main process
    onDataUpdate: (callback) => ipcRenderer.on('firebase-data-update', (event, data) => callback(data)),
    onRoleUpdate: (callback) => ipcRenderer.on('firebase-role-update', (event, data) => callback(data)),
    onLockUpdate: (callback) => ipcRenderer.on('firebase-lock-update', (event, data) => callback(data))
  }
});
