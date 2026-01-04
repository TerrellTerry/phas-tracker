const { initializeApp } = require('firebase/app');
const { 
  getAuth, 
  signInWithCredential, 
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged 
} = require('firebase/auth');
const { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc,
  deleteDoc,
  collection, 
  query, 
  where, 
  getDocs,
  onSnapshot,
  serverTimestamp,
  writeBatch
} = require('firebase/firestore');
const fs = require('fs');
const path = require('path');

let app = null;
let auth = null;
let db = null;
let currentUser = null;
let currentRoom = null;
let unsubscribeRoom = null;
let unsubscribeData = {};
let dataListeners = {};
let sessionPath = null;
let dataChangeCallbacks = {};
let savedCredentials = null;

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

async function initializeFirebase(configPath, userDataPath) {
  try {
    if (!fs.existsSync(configPath)) {
      return { success: false, error: 'Firebase config not found. Please create firebase-config.json' };
    }
    
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    app = initializeApp(config);
    auth = getAuth(app);
    db = getFirestore(app);
    
    // Set session path for persistence
    sessionPath = path.join(userDataPath, 'session.json');
    
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// Current user's role in the room
let currentRole = null;

// Save session to file
function saveSession(role = null) {
  if (!sessionPath) return;
  
  // Update role if provided
  if (role) {
    currentRole = role;
  }
  
  try {
    const session = {
      user: currentUser,
      room: currentRoom ? { code: currentRoom.code, name: currentRoom.name } : null,
      role: currentRole,
      credentials: savedCredentials
    };
    fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2), 'utf8');
    console.log('Session saved with credentials:', !!savedCredentials);
  } catch (e) {
    console.error('Error saving session:', e);
  }
}

// Get current role
function getCurrentRole() {
  return currentRole;
}

// Set current role and save session
function setCurrentRole(role) {
  currentRole = role;
  saveSession();
}

// Load session from file
function loadSession() {
  if (!sessionPath || !fs.existsSync(sessionPath)) {
    return null;
  }
  
  try {
    return JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  } catch (e) {
    console.error('Error loading session:', e);
    return null;
  }
}

// Clear session
function clearSession() {
  if (sessionPath && fs.existsSync(sessionPath)) {
    try {
      fs.unlinkSync(sessionPath);
    } catch (e) {
      console.error('Error clearing session:', e);
    }
  }
}

// Restore session (reconnect user and room)
async function restoreSession() {
  const session = loadSession();
  console.log('Restoring session:', session ? { user: !!session.user, room: !!session.room, credentials: !!session.credentials } : null);
  
  if (!session) return { success: false, error: 'No saved session' };
  
  if (session.user) {
    currentUser = session.user;
  }
  
  // Restore role from session
  if (session.role) {
    currentRole = session.role;
  }
  
  // Try to re-authenticate with saved credentials
  if (session.credentials && session.credentials.idToken && session.credentials.accessToken) {
    try {
      const credential = GoogleAuthProvider.credential(
        session.credentials.idToken, 
        session.credentials.accessToken
      );
      const result = await signInWithCredential(auth, credential);
      console.log('Re-authenticated with saved credentials');
      savedCredentials = session.credentials;
    } catch (e) {
      console.log('Could not re-authenticate with saved credentials:', e.message);
      // Credentials expired - user needs to sign in again
      savedCredentials = null;
    }
  }
  
  // Restore room data directly from session (don't require Firestore access)
  if (session.room && session.room.code) {
    currentRoom = session.room;
    console.log('Restored room from session:', currentRoom, 'role:', currentRole);
    return { success: true, user: currentUser, room: currentRoom, role: currentRole, needsReauth: !auth.currentUser };
  }
  
  return { success: !!currentUser, user: currentUser, room: null, role: null, needsReauth: !auth.currentUser };
}

function getFirebaseAuth() {
  return auth;
}

function getFirebaseDb() {
  return db;
}

async function signInWithGoogle(idToken, userData = null, accessToken = null) {
  try {
    // Try to sign in with Google credential if we have the tokens
    if (idToken && accessToken) {
      try {
        const credential = GoogleAuthProvider.credential(idToken, accessToken);
        const result = await signInWithCredential(auth, credential);
        currentUser = {
          uid: result.user.uid,
          email: result.user.email,
          displayName: result.user.displayName,
          photoURL: result.user.photoURL
        };
        // Save credentials for later re-authentication
        savedCredentials = { idToken, accessToken };
        console.log('Signed in with Google credential successfully');
        saveSession();
        return { success: true, user: currentUser };
      } catch (credError) {
        console.log('Credential sign-in failed, using user data:', credError.message);
      }
    }
    
    // Fall back to using user data directly (won't have Firestore access)
    if (userData) {
      currentUser = userData;
      saveSession();
      return { success: true, user: userData, needsReauth: true };
    }
    
    return { success: false, error: 'No valid authentication data' };
  } catch (e) {
    console.error('signInWithGoogle error:', e);
    return { success: false, error: e.message };
  }
}

async function signOutUser() {
  try {
    await leaveRoom();
    await signOut(auth);
    currentUser = null;
    clearSession();
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function getCurrentUser() {
  if (!auth) return null;
  const user = auth.currentUser;
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL
  };
}

async function createRoom(name) {
  try {
    const user = auth.currentUser || currentUser;
    if (!user) throw new Error('Not authenticated');
    
    let roomCode = generateRoomCode();
    let attempts = 0;
    
    // Ensure unique room code
    while (attempts < 10) {
      const existingRoom = await getDoc(doc(db, 'rooms', roomCode));
      if (!existingRoom.exists()) break;
      roomCode = generateRoomCode();
      attempts++;
    }
    
    const roomData = {
      name: name || 'My Room',
      code: roomCode,
      ownerId: user.uid,
      ownerName: user.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    
    await setDoc(doc(db, 'rooms', roomCode), roomData);
    
    // Add owner as member
    await setDoc(doc(db, 'rooms', roomCode, 'members', user.uid), {
      name: user.displayName,
      email: user.email,
      photoURL: user.photoURL,
      role: 'owner',
      joinedAt: serverTimestamp()
    });
    
    currentRoom = { ...roomData, code: roomCode };
    currentRole = 'owner';
    saveSession();
    
    return { success: true, room: currentRoom, role: 'owner' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function joinRoom(roomCode) {
  try {
    const user = auth.currentUser || currentUser;
    if (!user) throw new Error('Not authenticated');
    
    const roomRef = doc(db, 'rooms', roomCode.toUpperCase());
    const roomSnap = await getDoc(roomRef);
    
    if (!roomSnap.exists()) {
      return { success: false, error: 'Room not found' };
    }
    
    const roomData = roomSnap.data();
    
    // Check if already a member and get role
    let userRole = 'viewer';
    const memberRef = doc(db, 'rooms', roomCode.toUpperCase(), 'members', user.uid);
    const memberSnap = await getDoc(memberRef);
    
    if (memberSnap.exists()) {
      userRole = memberSnap.data().role || 'viewer';
    } else if (auth.currentUser) {
      // Add as viewer by default (only if we have a real auth user)
      await setDoc(memberRef, {
        name: user.displayName,
        email: user.email,
        photoURL: user.photoURL,
        role: 'viewer',
        joinedAt: serverTimestamp()
      });
    }
    
    currentRoom = { ...roomData, code: roomCode.toUpperCase() };
    currentRole = userRole;
    saveSession();
    
    return { success: true, room: currentRoom, role: userRole };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function leaveRoom() {
  try {
    // Unsubscribe from all listeners
    stopDataListeners();
    
    currentRoom = null;
    saveSession();
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// Stop all real-time data listeners
function stopDataListeners() {
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }
  
  for (const key in unsubscribeData) {
    if (unsubscribeData[key]) {
      unsubscribeData[key]();
    }
  }
  unsubscribeData = {};
  dataListeners = {};
}

async function deleteRoom(roomCode) {
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    
    const roomRef = doc(db, 'rooms', roomCode);
    const roomSnap = await getDoc(roomRef);
    
    if (!roomSnap.exists()) {
      return { success: false, error: 'Room not found' };
    }
    
    if (roomSnap.data().ownerId !== user.uid) {
      return { success: false, error: 'Only the owner can delete the room' };
    }
    
    // Delete all subcollections first
    const membersSnap = await getDocs(collection(db, 'rooms', roomCode, 'members'));
    const dataSnap = await getDocs(collection(db, 'rooms', roomCode, 'data'));
    
    const batch = writeBatch(db);
    membersSnap.forEach(doc => batch.delete(doc.ref));
    dataSnap.forEach(doc => batch.delete(doc.ref));
    batch.delete(roomRef);
    
    await batch.commit();
    await leaveRoom();
    
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function getRoomMembers(roomCode) {
  try {
    const membersSnap = await getDocs(collection(db, 'rooms', roomCode, 'members'));
    const members = [];
    membersSnap.forEach(doc => {
      members.push({ id: doc.id, ...doc.data() });
    });
    return { success: true, members };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function updateMemberRole(roomCode, memberId, newRole) {
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    
    const roomSnap = await getDoc(doc(db, 'rooms', roomCode));
    if (!roomSnap.exists()) throw new Error('Room not found');
    if (roomSnap.data().ownerId !== user.uid) throw new Error('Only owner can change roles');
    if (memberId === user.uid) throw new Error('Cannot change your own role');
    
    await updateDoc(doc(db, 'rooms', roomCode, 'members', memberId), {
      role: newRole
    });
    
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function removeMember(roomCode, memberId) {
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    
    const roomSnap = await getDoc(doc(db, 'rooms', roomCode));
    if (!roomSnap.exists()) throw new Error('Room not found');
    if (roomSnap.data().ownerId !== user.uid) throw new Error('Only owner can remove members');
    if (memberId === user.uid) throw new Error('Cannot remove yourself');
    
    await deleteDoc(doc(db, 'rooms', roomCode, 'members', memberId));
    
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function getCurrentUserRole(roomCode) {
  try {
    const user = auth.currentUser;
    if (!user) return { success: false, error: 'Not authenticated' };
    
    const memberSnap = await getDoc(doc(db, 'rooms', roomCode, 'members', user.uid));
    if (!memberSnap.exists()) return { success: false, error: 'Not a member' };
    
    return { success: true, role: memberSnap.data().role };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function syncData(roomCode, dataType, data, version) {
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    
    // Check role
    const roleResult = await getCurrentUserRole(roomCode);
    if (!roleResult.success) throw new Error(roleResult.error);
    if (roleResult.role === 'viewer') throw new Error('Viewers cannot edit');
    
    const dataRef = doc(db, 'rooms', roomCode, 'data', dataType);
    const dataSnap = await getDoc(dataRef);
    
    // Conflict detection
    if (dataSnap.exists()) {
      const serverData = dataSnap.data();
      if (serverData.version && version && serverData.version > version) {
        // Conflict detected - try to merge
        const mergeResult = attemptMerge(serverData.content, data, dataType);
        if (mergeResult.success) {
          data = mergeResult.merged;
        } else {
          return { 
            success: false, 
            error: 'conflict', 
            serverData: serverData.content,
            serverVersion: serverData.version,
            message: 'Conflict detected. Your changes could not be automatically merged.'
          };
        }
      }
    }
    
    const newVersion = Date.now();
    await setDoc(dataRef, {
      content: data,
      version: newVersion,
      updatedBy: user.uid,
      updatedByName: user.displayName,
      updatedAt: serverTimestamp()
    });
    
    return { success: true, version: newVersion };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function attemptMerge(serverData, localData, dataType) {
  try {
    if (dataType === 'ghosts' || dataType === 'evidence') {
      // For arrays of objects with IDs, merge by ID
      const serverMap = new Map(serverData.map(item => [item.id, item]));
      const localMap = new Map(localData.map(item => [item.id, item]));
      
      const merged = [];
      const allIds = new Set([...serverMap.keys(), ...localMap.keys()]);
      
      for (const id of allIds) {
        const serverItem = serverMap.get(id);
        const localItem = localMap.get(id);
        
        if (serverItem && localItem) {
          // Both have the item - use the one with more recent changes
          // For simplicity, prefer local changes
          merged.push(localItem);
        } else if (localItem) {
          merged.push(localItem);
        } else if (serverItem) {
          merged.push(serverItem);
        }
      }
      
      return { success: true, merged };
    }
    
    // For other data types, cannot auto-merge
    return { success: false };
  } catch (e) {
    return { success: false };
  }
}

async function getData(roomCode, dataType) {
  try {
    const dataRef = doc(db, 'rooms', roomCode, 'data', dataType);
    const dataSnap = await getDoc(dataRef);
    
    if (!dataSnap.exists()) {
      return { success: true, data: null, version: 0 };
    }
    
    const data = dataSnap.data();
    return { success: true, data: data.content, version: data.version };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function subscribeToData(roomCode, dataType, callback) {
  const dataRef = doc(db, 'rooms', roomCode, 'data', dataType);
  
  const unsubscribe = onSnapshot(dataRef, (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data();
      callback({
        type: dataType,
        data: data.content,
        version: data.version,
        updatedBy: data.updatedByName,
        updatedAt: data.updatedAt
      });
    }
  }, (error) => {
    console.error(`Error listening to ${dataType}:`, error);
  });
  
  unsubscribeData[dataType] = unsubscribe;
  return unsubscribe;
}

function subscribeToMembers(roomCode, callback) {
  const membersRef = collection(db, 'rooms', roomCode, 'members');
  
  const unsubscribe = onSnapshot(membersRef, (snapshot) => {
    const members = [];
    snapshot.forEach(doc => {
      members.push({ id: doc.id, ...doc.data() });
    });
    callback(members);
  });
  
  unsubscribeRoom = unsubscribe;
  return unsubscribe;
}

function getCurrentRoom() {
  return currentRoom;
}

// Register callback for data changes (for IPC communication)
function onDataChange(dataType, callback) {
  dataChangeCallbacks[dataType] = callback;
}

// Start real-time listeners for a room
function startRealTimeSync(roomCode, onEvidenceChange, onGhostsChange, onRoleChange) {
  if (!roomCode) return;
  
  const user = auth.currentUser || currentUser;
  if (!user) return;
  
  // Subscribe to evidence changes
  subscribeToData(roomCode, 'evidence', (update) => {
    if (onEvidenceChange) {
      onEvidenceChange(update);
    }
    if (dataChangeCallbacks['evidence']) {
      dataChangeCallbacks['evidence'](update);
    }
  });
  
  // Subscribe to ghosts changes
  subscribeToData(roomCode, 'ghosts', (update) => {
    if (onGhostsChange) {
      onGhostsChange(update);
    }
    if (dataChangeCallbacks['ghosts']) {
      dataChangeCallbacks['ghosts'](update);
    }
  });
  
  // Subscribe to current user's role changes
  const memberRef = doc(db, 'rooms', roomCode, 'members', user.uid);
  const unsubscribeRole = onSnapshot(memberRef, (snapshot) => {
    if (snapshot.exists()) {
      const newRole = snapshot.data().role || 'viewer';
      if (newRole !== currentRole) {
        currentRole = newRole;
        saveSession();
        console.log('Role changed to:', newRole);
        if (onRoleChange) {
          onRoleChange({ role: newRole });
        }
        if (dataChangeCallbacks['role']) {
          dataChangeCallbacks['role']({ role: newRole });
        }
      }
    }
  });
  
  unsubscribeData['role'] = unsubscribeRole;
}

// Edit lock functions - per config type (ghosts, evidence)
async function setEditLock(roomCode, configType, lockedBy) {
  if (!db || !roomCode) return { success: false, error: 'Not connected' };
  
  const user = auth.currentUser || currentUser;
  if (!user) return { success: false, error: 'Not authenticated' };
  
  try {
    const lockRef = doc(db, 'rooms', roomCode, 'locks', configType);
    
    if (lockedBy) {
      // Set lock
      await setDoc(lockRef, {
        lockedBy: user.uid,
        lockedByName: user.displayName || user.email,
        lockedAt: serverTimestamp()
      });
    } else {
      // Release lock
      await deleteDoc(lockRef);
    }
    
    return { success: true };
  } catch (e) {
    console.error('Error setting edit lock:', e);
    return { success: false, error: e.message };
  }
}

async function getEditLock(roomCode, configType) {
  if (!db || !roomCode) return null;
  
  try {
    const lockRef = doc(db, 'rooms', roomCode, 'locks', configType);
    const lockDoc = await getDoc(lockRef);
    
    if (lockDoc.exists()) {
      return lockDoc.data();
    }
    return null;
  } catch (e) {
    console.error('Error getting edit lock:', e);
    return null;
  }
}

function subscribeToLocks(roomCode, onLockChange) {
  if (!db || !roomCode) return null;
  
  const locksRef = collection(db, 'rooms', roomCode, 'locks');
  
  const unsubscribe = onSnapshot(locksRef, (snapshot) => {
    const locks = {};
    snapshot.forEach(doc => {
      locks[doc.id] = doc.data();
    });
    if (onLockChange) {
      onLockChange(locks);
    }
    if (dataChangeCallbacks['locks']) {
      dataChangeCallbacks['locks'](locks);
    }
  });
  
  unsubscribeData['locks'] = unsubscribe;
  return unsubscribe;
}

module.exports = {
  initializeFirebase,
  getFirebaseAuth,
  getFirebaseDb,
  signInWithGoogle,
  signOutUser,
  getCurrentUser,
  createRoom,
  joinRoom,
  leaveRoom,
  setEditLock,
  getEditLock,
  subscribeToLocks,
  deleteRoom,
  getRoomMembers,
  updateMemberRole,
  removeMember,
  getCurrentUserRole,
  getCurrentRole,
  setCurrentRole,
  syncData,
  getData,
  subscribeToData,
  subscribeToMembers,
  getCurrentRoom,
  restoreSession,
  saveSession,
  loadSession,
  clearSession,
  onDataChange,
  startRealTimeSync,
  stopDataListeners
};
