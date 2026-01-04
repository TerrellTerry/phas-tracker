const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { autoUpdater } = require('electron-updater');
const firebaseService = require('./firebase-service');

// Local auth server
let authServer = null;
let authServerPort = 8234;

// User config is stored in app data folder (survives updates)
// Default configs are shipped with the app (in resources for prod, local for dev)
const isProd = app.isPackaged;
const USER_CONFIG_DIR = path.join(app.getPath('userData'), 'Configuration');
const DEFAULT_CONFIG_DIR = isProd 
  ? path.join(process.resourcesPath, 'Configuration')
  : path.join(__dirname, 'Configuration');

function ensureConfigDir() {
  if (!fs.existsSync(USER_CONFIG_DIR)) {
    fs.mkdirSync(USER_CONFIG_DIR, { recursive: true });
  }
}

function copyDefaultIfMissing(filename) {
  const userPath = path.join(USER_CONFIG_DIR, filename);
  const defaultPath = path.join(DEFAULT_CONFIG_DIR, filename);
  
  if (!fs.existsSync(userPath) && fs.existsSync(defaultPath)) {
    try {
      fs.copyFileSync(defaultPath, userPath);
      console.log(`Copied default ${filename} to user config`);
    } catch (e) {
      console.error(`Error copying default ${filename}:`, e);
    }
  }
}

function loadJSON(filename) {
  const filepath = path.join(USER_CONFIG_DIR, filename);
  if (fs.existsSync(filepath)) {
    try {
      return JSON.parse(fs.readFileSync(filepath, 'utf8'));
    } catch (e) {
      console.error(`Error loading ${filename}:`, e);
      return null;
    }
  }
  return null;
}

function saveJSON(filename, data) {
  ensureConfigDir();
  const filepath = path.join(USER_CONFIG_DIR, filename);
  fs.writeFileSync(filepath, JSON.stringify(data, null, 2), 'utf8');
}

function getDefaultEvidence() {
  return [
    { id: 'emf5', name: 'EMF Level 5', color: '#e74c3c' },
    { id: 'spiritbox', name: 'Spirit Box', color: '#3498db' },
    { id: 'fingerprints', name: 'Fingerprints', color: '#9b59b6' },
    { id: 'ghostorb', name: 'Ghost Orb', color: '#2ecc71' },
    { id: 'ghostwriting', name: 'Ghost Writing', color: '#f39c12' },
    { id: 'freezing', name: 'Freezing Temperatures', color: '#1abc9c' },
    { id: 'dots', name: 'D.O.T.S Projector', color: '#e91e63' }
  ];
}

function getDefaultGhosts() {
  return [
    { id: 'spirit', name: 'Spirit', evidences: ['emf5', 'spiritbox', 'ghostwriting'], tips: ['Smudge sticks are very effective against Spirits, preventing them from hunting for 180 seconds instead of 90.', 'Spirits have no special abilities.'] },
    { id: 'wraith', name: 'Wraith', evidences: ['emf5', 'spiritbox', 'dots'], tips: ['Wraiths can teleport to players, generating an EMF reading at their location.', 'Wraiths will not step in salt.'] },
    { id: 'phantom', name: 'Phantom', evidences: ['spiritbox', 'fingerprints', 'dots'], tips: ['Taking a photo of a Phantom will cause it to disappear temporarily.', 'Phantoms are less visible during hunts.'] },
    { id: 'poltergeist', name: 'Poltergeist', evidences: ['spiritbox', 'fingerprints', 'ghostwriting'], tips: ['Poltergeists can throw multiple objects at once.', 'In empty rooms, Poltergeists are less powerful.'] },
    { id: 'banshee', name: 'Banshee', evidences: ['fingerprints', 'ghostorb', 'dots'], tips: ['Banshees target one player at a time.', 'Crucifix has an increased range against Banshees (5m vs 3m).'] },
    { id: 'jinn', name: 'Jinn', evidences: ['emf5', 'fingerprints', 'freezing'], tips: ['Jinns move faster when the breaker is on and they see their target.', 'Turning off the breaker prevents the Jinn from using its ability.'] },
    { id: 'mare', name: 'Mare', evidences: ['spiritbox', 'ghostorb', 'ghostwriting'], tips: ['Mares have a higher chance to hunt in the dark.', 'Mares cannot turn on lights.'] },
    { id: 'revenant', name: 'Revenant', evidences: ['ghostorb', 'ghostwriting', 'freezing'], tips: ['Revenants move very fast when they see a player during a hunt.', 'Revenants are very slow when not chasing a player.'] },
    { id: 'shade', name: 'Shade', evidences: ['emf5', 'ghostwriting', 'freezing'], tips: ['Shades are less likely to hunt when multiple players are nearby.', 'Shades are very shy and less active when players are grouped.'] },
    { id: 'demon', name: 'Demon', evidences: ['fingerprints', 'ghostwriting', 'freezing'], tips: ['Demons can hunt more often than other ghosts.', 'Smudge sticks are less effective against Demons (60 seconds vs 90).'] },
    { id: 'yurei', name: 'Yurei', evidences: ['ghostorb', 'freezing', 'dots'], tips: ['Smudging a Yurei will trap it in its room for a while.', 'Yureis can close doors rapidly, draining sanity.'] },
    { id: 'oni', name: 'Oni', evidences: ['emf5', 'freezing', 'dots'], tips: ['Onis are more active when players are nearby.', 'Onis cannot perform the "ghost mist" event.'] },
    { id: 'yokai', name: 'Yokai', evidences: ['spiritbox', 'ghostorb', 'dots'], tips: ['Yokais can hunt at higher sanity when players are talking nearby.', 'Yokais can only hear voices close to them during hunts.'] },
    { id: 'hantu', name: 'Hantu', evidences: ['fingerprints', 'ghostorb', 'freezing'], tips: ['Hantus move faster in cold rooms.', 'You can see freezing breath from a Hantu during hunts in cold rooms.'] },
    { id: 'goryo', name: 'Goryo', evidences: ['emf5', 'fingerprints', 'dots'], tips: ['Goryos can only be seen on D.O.T.S through a video camera.', 'Goryos rarely leave their ghost room.'] },
    { id: 'myling', name: 'Myling', evidences: ['emf5', 'fingerprints', 'ghostwriting'], tips: ['Mylings are quieter during hunts.', 'You can only hear a Myling\'s footsteps when very close.'] },
    { id: 'onryo', name: 'Onryo', evidences: ['spiritbox', 'ghostorb', 'freezing'], tips: ['Onryos can hunt when blowing out flames.', 'Flames act as a crucifix against Onryos.'] },
    { id: 'twins', name: 'The Twins', evidences: ['emf5', 'spiritbox', 'freezing'], tips: ['The Twins can interact with the environment simultaneously.', 'One twin is faster, one is slower during hunts.'] },
    { id: 'raiju', name: 'Raiju', evidences: ['emf5', 'ghostorb', 'dots'], tips: ['Raijus move faster near active electronics.', 'Raijus can disrupt electronics from further away.'] },
    { id: 'obake', name: 'Obake', evidences: ['emf5', 'fingerprints', 'ghostorb'], tips: ['Obakes can leave unique 6-fingered fingerprints.', 'Obakes have a chance to not leave fingerprints.'] },
    { id: 'mimic', name: 'The Mimic', evidences: ['spiritbox', 'fingerprints', 'freezing', 'ghostorb'], tips: ['The Mimic can copy other ghost behaviors.', 'The Mimic always shows Ghost Orbs as a fourth evidence.'] },
    { id: 'moroi', name: 'Moroi', evidences: ['spiritbox', 'ghostwriting', 'freezing'], tips: ['Morois curse players through Spirit Box or parabolic mic.', 'Morois move faster at lower average sanity.'] },
    { id: 'deogen', name: 'Deogen', evidences: ['spiritbox', 'ghostwriting', 'dots'], tips: ['Deogens always know where players are.', 'Deogens move very slowly when close to their target.'] },
    { id: 'thaye', name: 'Thaye', evidences: ['ghostorb', 'ghostwriting', 'dots'], tips: ['Thayes age over time, becoming less active.', 'Young Thayes are very active and can hunt at high sanity.'] }
  ];
}

function getDefaultSettings() {
  return {
    theme: 'dark',
    windowWidth: 1200,
    windowHeight: 800,
    sortGhostsAlphabetically: false,
    roomHistory: []
  };
}

function getDefaultColorTemplates() {
  return [
    { name: 'Red', color: '#e74c3c' },
    { name: 'Blue', color: '#3498db' },
    { name: 'Purple', color: '#9b59b6' },
    { name: 'Green', color: '#2ecc71' },
    { name: 'Orange', color: '#f39c12' },
    { name: 'Teal', color: '#1abc9c' },
    { name: 'Pink', color: '#e91e63' },
    { name: 'Yellow', color: '#f1c40f' },
    { name: 'Cyan', color: '#00bcd4' },
    { name: 'Indigo', color: '#3f51b5' },
    { name: 'Lime', color: '#8bc34a' },
    { name: 'Amber', color: '#ffc107' },
    { name: 'Deep Orange', color: '#ff5722' },
    { name: 'Light Blue', color: '#03a9f4' },
    { name: 'Deep Purple', color: '#673ab7' }
  ];
}

function initializeConfig() {
  ensureConfigDir();
  
  // Copy defaults from app resources to user data folder if they don't exist
  // This preserves user configs across app updates
  copyDefaultIfMissing('evidence.json');
  copyDefaultIfMissing('ghosts.json');
  copyDefaultIfMissing('settings.json');
  copyDefaultIfMissing('colorTemplates.json');
  
  // Fallback: if no default files exist (dev mode without config folder), create from code
  if (!loadJSON('evidence.json')) {
    saveJSON('evidence.json', getDefaultEvidence());
  }
  if (!loadJSON('ghosts.json')) {
    saveJSON('ghosts.json', getDefaultGhosts());
  }
  if (!loadJSON('settings.json')) {
    saveJSON('settings.json', getDefaultSettings());
  }
  if (!loadJSON('colorTemplates.json')) {
    saveJSON('colorTemplates.json', getDefaultColorTemplates());
  }
}

let mainWindow;

function createWindow() {
  const settings = loadJSON('settings.json') || getDefaultSettings();
  
  mainWindow = new BrowserWindow({
    width: settings.windowWidth,
    height: settings.windowHeight,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    backgroundColor: '#1a1a2e',
    show: false
  });

  mainWindow.loadFile('index.html');
  
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('resize', () => {
    const [width, height] = mainWindow.getSize();
    const settings = loadJSON('settings.json') || getDefaultSettings();
    settings.windowWidth = width;
    settings.windowHeight = height;
    saveJSON('settings.json', settings);
  });
}

app.whenReady().then(() => {
  initializeConfig();
  createWindow();
  
  // Setup auto-updater (only in production)
  if (isProd) {
    setupAutoUpdater();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Auto-updater configuration
function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  
  autoUpdater.on('checking-for-update', () => {
    console.log('Checking for updates...');
  });
  
  autoUpdater.on('update-available', (info) => {
    console.log('Update available:', info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-available', info);
    }
  });
  
  autoUpdater.on('update-not-available', () => {
    console.log('App is up to date');
  });
  
  autoUpdater.on('download-progress', (progress) => {
    console.log('Download progress:', progress.percent.toFixed(1) + '%');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-progress', progress);
    }
  });
  
  autoUpdater.on('update-downloaded', (info) => {
    console.log('Update downloaded:', info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update-downloaded', info);
    }
  });
  
  autoUpdater.on('error', (err) => {
    console.error('Auto-updater error:', err);
  });
  
  // Check for updates
  autoUpdater.checkForUpdates().catch(err => {
    console.log('Update check failed:', err.message);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Update IPC Handlers
ipcMain.handle('check-for-updates', () => {
  if (isProd) {
    autoUpdater.checkForUpdates().catch(err => {
      console.log('Update check failed:', err.message);
    });
  }
  return { success: true };
});

ipcMain.handle('install-update', () => {
  autoUpdater.quitAndInstall(false, true);
});

ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

// IPC Handlers
ipcMain.handle('get-evidence', () => {
  return loadJSON('evidence.json') || getDefaultEvidence();
});

ipcMain.handle('save-evidence', (event, evidence) => {
  saveJSON('evidence.json', evidence);
  return true;
});

ipcMain.handle('get-ghosts', () => {
  return loadJSON('ghosts.json') || getDefaultGhosts();
});

ipcMain.handle('save-ghosts', (event, ghosts) => {
  saveJSON('ghosts.json', ghosts);
  return true;
});

ipcMain.handle('get-settings', () => {
  return loadJSON('settings.json') || getDefaultSettings();
});

ipcMain.handle('save-settings', (event, settings) => {
  saveJSON('settings.json', settings);
  return true;
});

ipcMain.handle('get-color-templates', () => {
  return loadJSON('colorTemplates.json') || getDefaultColorTemplates();
});

ipcMain.handle('open-config-folder', () => {
  ensureConfigDir();
  shell.openPath(USER_CONFIG_DIR);
  return true;
});

ipcMain.handle('reset-to-defaults', () => {
  // Force copy defaults from app resources, overwriting user configs
  const files = ['evidence.json', 'ghosts.json', 'settings.json', 'colorTemplates.json'];
  
  for (const filename of files) {
    const userPath = path.join(USER_CONFIG_DIR, filename);
    const defaultPath = path.join(DEFAULT_CONFIG_DIR, filename);
    
    if (fs.existsSync(defaultPath)) {
      try {
        fs.copyFileSync(defaultPath, userPath);
        console.log(`Reset ${filename} to default`);
      } catch (e) {
        console.error(`Error resetting ${filename}:`, e);
      }
    } else {
      // Fallback to code defaults if no file exists
      switch (filename) {
        case 'evidence.json':
          saveJSON(filename, getDefaultEvidence());
          break;
        case 'ghosts.json':
          saveJSON(filename, getDefaultGhosts());
          break;
        case 'settings.json':
          saveJSON(filename, getDefaultSettings());
          break;
        case 'colorTemplates.json':
          saveJSON(filename, getDefaultColorTemplates());
          break;
      }
    }
  }
  
  return true;
});

// Firebase IPC Handlers
ipcMain.handle('firebase-init', async () => {
  const configPath = path.join(USER_CONFIG_DIR, 'firebase-config.json');
  // Also check default config dir
  const defaultConfigPath = path.join(DEFAULT_CONFIG_DIR, 'firebase-config.json');
  
  if (fs.existsSync(configPath)) {
    return await firebaseService.initializeFirebase(configPath, USER_CONFIG_DIR);
  } else if (fs.existsSync(defaultConfigPath)) {
    return await firebaseService.initializeFirebase(defaultConfigPath, USER_CONFIG_DIR);
  }
  
  return { success: false, error: 'Firebase config not found. See FIREBASE_SETUP.md' };
});

ipcMain.handle('firebase-restore-session', async () => {
  return await firebaseService.restoreSession();
});

ipcMain.handle('firebase-start-sync', (event, roomCode) => {
  // Start real-time sync and send updates to renderer
  firebaseService.startRealTimeSync(roomCode, 
    (update) => {
      // Send evidence updates to renderer
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('firebase-data-update', update);
      }
    },
    (update) => {
      // Send ghosts updates to renderer
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('firebase-data-update', update);
      }
    },
    (update) => {
      // Send role updates to renderer
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('firebase-role-update', update);
      }
    }
  );
  
  // Subscribe to lock updates
  firebaseService.subscribeToLocks(roomCode, (locks) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('firebase-lock-update', locks);
    }
  });
  
  return { success: true };
});

ipcMain.handle('firebase-stop-sync', () => {
  firebaseService.stopDataListeners();
  return { success: true };
});

ipcMain.handle('firebase-set-lock', async (event, roomCode, configType, lock) => {
  return await firebaseService.setEditLock(roomCode, configType, lock);
});

ipcMain.handle('firebase-get-lock', async (event, roomCode, configType) => {
  return await firebaseService.getEditLock(roomCode, configType);
});

ipcMain.handle('firebase-sign-in', async (event, idToken) => {
  return await firebaseService.signInWithGoogle(idToken);
});

ipcMain.handle('firebase-sign-out', async () => {
  return await firebaseService.signOutUser();
});

ipcMain.handle('firebase-get-user', () => {
  return firebaseService.getCurrentUser();
});

ipcMain.handle('firebase-create-room', async (event, name) => {
  return await firebaseService.createRoom(name);
});

ipcMain.handle('firebase-join-room', async (event, roomCode) => {
  return await firebaseService.joinRoom(roomCode);
});

ipcMain.handle('firebase-leave-room', async () => {
  return await firebaseService.leaveRoom();
});

ipcMain.handle('firebase-delete-room', async (event, roomCode) => {
  return await firebaseService.deleteRoom(roomCode);
});

ipcMain.handle('firebase-get-room', () => {
  return firebaseService.getCurrentRoom();
});

ipcMain.handle('firebase-get-members', async (event, roomCode) => {
  return await firebaseService.getRoomMembers(roomCode);
});

ipcMain.handle('firebase-update-role', async (event, roomCode, memberId, role) => {
  return await firebaseService.updateMemberRole(roomCode, memberId, role);
});

ipcMain.handle('firebase-remove-member', async (event, roomCode, memberId) => {
  return await firebaseService.removeMember(roomCode, memberId);
});

ipcMain.handle('firebase-get-role', async (event, roomCode) => {
  return await firebaseService.getCurrentUserRole(roomCode);
});

ipcMain.handle('firebase-sync-data', async (event, roomCode, dataType, data, version) => {
  return await firebaseService.syncData(roomCode, dataType, data, version);
});

ipcMain.handle('firebase-get-data', async (event, roomCode, dataType) => {
  return await firebaseService.getData(roomCode, dataType);
});

// For Google Sign-In, we open a window to Google's OAuth page
let authWindow = null;

ipcMain.handle('firebase-open-auth', async () => {
  return new Promise((resolve) => {
    const auth = firebaseService.getFirebaseAuth();
    if (!auth) {
      resolve({ success: false, error: 'Firebase not initialized' });
      return;
    }
    
    // Get the Firebase config
    const configPath = path.join(USER_CONFIG_DIR, 'firebase-config.json');
    const defaultConfigPath = path.join(DEFAULT_CONFIG_DIR, 'firebase-config.json');
    let config;
    
    if (fs.existsSync(configPath)) {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } else if (fs.existsSync(defaultConfigPath)) {
      config = JSON.parse(fs.readFileSync(defaultConfigPath, 'utf8'));
    } else {
      resolve({ success: false, error: 'Firebase config not found' });
      return;
    }
    
    // Start local auth server
    const signInHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Sign In</title>
  <style>
    body { font-family: -apple-system, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #1a1a2e; color: #fff; }
    .container { text-align: center; padding: 2rem; }
    button { padding: 12px 24px; font-size: 16px; cursor: pointer; background: #4285f4; color: white; border: none; border-radius: 4px; display: flex; align-items: center; gap: 10px; margin: 0 auto; }
    button:hover { background: #357abd; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .status { margin-top: 20px; color: #888; }
    .error { color: #e74c3c; }
    .success { color: #2ecc71; }
  </style>
</head>
<body>
  <div class="container">
    <h2>Sign in to Phasmophobia Tracker</h2>
    <p style="color: #888; margin-bottom: 20px;">Click below to sign in with Google</p>
    <button id="signIn">
      <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#fff" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#fff" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#fff" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#fff" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
      Sign in with Google
    </button>
    <div id="status" class="status"></div>
  </div>
  <script type="module">
    import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js';
    import { getAuth, signInWithPopup, GoogleAuthProvider } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js';
    
    const config = FIREBASE_CONFIG_PLACEHOLDER;
    const app = initializeApp(config);
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.addScope('email');
    provider.addScope('profile');
    
    const btn = document.getElementById('signIn');
    const status = document.getElementById('status');
    
    btn.onclick = async () => {
      btn.disabled = true;
      status.textContent = 'Opening Google Sign-In...';
      status.className = 'status';
      
      try {
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const idToken = await result.user.getIdToken();
        
        status.textContent = 'Success! You can close this window.';
        status.className = 'status success';
        
        // Send token back to server - include Google OAuth tokens
        await fetch('/auth-callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: idToken,
            googleIdToken: credential?.idToken,
            googleAccessToken: credential?.accessToken,
            user: {
              uid: result.user.uid,
              email: result.user.email,
              displayName: result.user.displayName,
              photoURL: result.user.photoURL
            }
          })
        });
      } catch (e) {
        console.error('Sign in error:', e);
        status.textContent = 'Error: ' + e.message;
        status.className = 'status error';
        btn.disabled = false;
      }
    };
  </script>
</body>
</html>`;
    
    const htmlWithConfig = signInHtml.replace(
      'FIREBASE_CONFIG_PLACEHOLDER',
      JSON.stringify(config)
    );
    
    let authResolved = false;
    
    // Create HTTP server to serve auth page
    if (authServer) {
      authServer.close();
    }
    
    authServer = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(htmlWithConfig);
      } else if (req.method === 'POST' && req.url === '/auth-callback') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
          try {
            const data = JSON.parse(body);
            console.log('Auth callback received, token length:', data.token?.length);
            
            if (data.token && !authResolved) {
              authResolved = true;
              
              // Use Google OAuth tokens if available, otherwise fall back to user data
              const signInResult = await firebaseService.signInWithGoogle(
                data.googleIdToken || data.token, 
                data.user,
                data.googleAccessToken
              );
              console.log('Firebase sign in result:', signInResult);
              
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true }));
              
              // Close auth window after a small delay
              setTimeout(() => {
                if (authWindow && !authWindow.isDestroyed()) {
                  authWindow.close();
                }
                if (authServer) {
                  authServer.close();
                  authServer = null;
                }
              }, 500);
              
              resolve(signInResult);
            } else {
              res.writeHead(400);
              res.end('No token');
            }
          } catch (e) {
            console.error('Auth callback error:', e);
            res.writeHead(500);
            res.end('Error: ' + e.message);
          }
        });
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    
    authServer.listen(authServerPort, 'localhost', () => {
      console.log(`Auth server running on http://localhost:${authServerPort}`);
    });
    
    authWindow = new BrowserWindow({
      width: 500,
      height: 600,
      parent: mainWindow,
      modal: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });
    
    authWindow.loadURL(`http://localhost:${authServerPort}/`);
    
    authWindow.on('closed', () => {
      authWindow = null;
      if (authServer) {
        authServer.close();
        authServer = null;
      }
      if (!authResolved) {
        resolve({ success: false, error: 'Auth window closed' });
      }
    });
  });
});

ipcMain.handle('get-user-config-dir', () => {
  return USER_CONFIG_DIR;
});
