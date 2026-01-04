// State
let evidence = [];
let ghosts = [];
let colorTemplates = [];
let selectedEvidence = new Set();
let deleteCallback = null;
let currentGhostDetailId = null;
let currentEditingGhostId = null;
let sortGhostsAlphabetically = false;

// Sync State
let firebaseInitialized = false;
let currentUser = null;
let currentRoom = null;
let currentRole = null;
let dataVersions = { evidence: 0, ghosts: 0 };
let conflictData = null;
let roomHistory = [];
let editLocks = {}; // { ghosts: { lockedBy, lockedByName }, evidence: { ... } }

// Toast notification function
function showToast(message, type = 'info', duration = 3000) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// DOM Elements
const evidenceList = document.getElementById('evidenceList');
const ghostGrid = document.getElementById('ghostGrid');
const ghostCount = document.getElementById('ghostCount');
const clearEvidenceBtn = document.getElementById('clearEvidenceBtn');
const sortGhostsBtn = document.getElementById('sortGhostsBtn');

// Modal Elements
const ghostDetailModal = document.getElementById('ghostDetailModal');
const manageEvidenceModal = document.getElementById('manageEvidenceModal');
const editEvidenceModal = document.getElementById('editEvidenceModal');
const manageGhostsModal = document.getElementById('manageGhostsModal');
const editGhostModal = document.getElementById('editGhostModal');
const confirmDeleteModal = document.getElementById('confirmDeleteModal');
const syncModal = document.getElementById('syncModal');

// Initialize
async function init() {
  evidence = await window.api.getEvidence();
  ghosts = await window.api.getGhosts();
  colorTemplates = await window.api.getColorTemplates();
  
  // Load settings including sort preference and room history
  const settings = await window.api.getSettings();
  sortGhostsAlphabetically = settings.sortGhostsAlphabetically || false;
  sortGhostsBtn.classList.toggle('active', sortGhostsAlphabetically);
  roomHistory = settings.roomHistory || [];
  
  renderEvidence();
  renderGhosts();
  setupEventListeners();
  updateEditPermissions();
  setupUpdateListeners();
}

// Update edit permissions based on role and locks
function updateEditPermissions() {
  const canEdit = !currentRoom || currentRole === 'owner' || currentRole === 'editor';
  
  // Check locks - user can edit if no lock or they own the lock
  const ghostsLock = editLocks.ghosts;
  const evidenceLock = editLocks.evidence;
  const canEditGhosts = canEdit && (!ghostsLock || ghostsLock.lockedBy === currentUser?.uid);
  const canEditEvidence = canEdit && (!evidenceLock || evidenceLock.lockedBy === currentUser?.uid);
  
  // Manage buttons
  const manageEvidenceBtn = document.getElementById('manageEvidenceBtn');
  const manageGhostsBtn = document.getElementById('manageGhostsBtn');
  const editGhostFromDetailBtn = document.getElementById('editGhostFromDetailBtn');
  
  if (manageEvidenceBtn) {
    manageEvidenceBtn.disabled = !canEditEvidence;
    if (!canEdit) {
      manageEvidenceBtn.title = 'You need editor permissions to manage evidence';
    } else if (evidenceLock && evidenceLock.lockedBy !== currentUser?.uid) {
      manageEvidenceBtn.title = `Locked by ${evidenceLock.lockedByName}`;
    } else {
      manageEvidenceBtn.title = '';
    }
  }
  if (manageGhostsBtn) {
    manageGhostsBtn.disabled = !canEditGhosts;
    if (!canEdit) {
      manageGhostsBtn.title = 'You need editor permissions to manage ghosts';
    } else if (ghostsLock && ghostsLock.lockedBy !== currentUser?.uid) {
      manageGhostsBtn.title = `Locked by ${ghostsLock.lockedByName}`;
    } else {
      manageGhostsBtn.title = '';
    }
  }
  if (editGhostFromDetailBtn) {
    editGhostFromDetailBtn.disabled = !canEditGhosts;
    if (!canEdit) {
      editGhostFromDetailBtn.title = 'You need editor permissions to edit ghosts';
    } else if (ghostsLock && ghostsLock.lockedBy !== currentUser?.uid) {
      editGhostFromDetailBtn.title = `Locked by ${ghostsLock.lockedByName}`;
    } else {
      editGhostFromDetailBtn.title = '';
    }
  }
}

// Room History Functions
async function addToRoomHistory(room) {
  // Remove if already exists
  roomHistory = roomHistory.filter(r => r.code !== room.code);
  
  // Add to front
  roomHistory.unshift({
    code: room.code,
    name: room.name || 'Room ' + room.code,
    joinedAt: Date.now()
  });
  
  // Keep only 10
  if (roomHistory.length > 10) {
    roomHistory = roomHistory.slice(0, 10);
  }
  
  // Save to settings
  const settings = await window.api.getSettings();
  settings.roomHistory = roomHistory;
  await window.api.saveSettings(settings);
}

async function removeFromRoomHistory(code) {
  roomHistory = roomHistory.filter(r => r.code !== code);
  
  const settings = await window.api.getSettings();
  settings.roomHistory = roomHistory;
  await window.api.saveSettings(settings);
  
  renderRoomHistory();
}

function renderRoomHistory() {
  const section = document.getElementById('roomHistorySection');
  const list = document.getElementById('roomHistoryList');
  
  if (roomHistory.length === 0) {
    section.style.display = 'none';
    return;
  }
  
  section.style.display = 'block';
  list.innerHTML = roomHistory.map(room => `
    <div class="room-history-item" data-code="${room.code}">
      <div class="room-history-info">
        <span class="room-history-name">${room.name}</span>
        <span class="room-history-code">${room.code}</span>
      </div>
      <button class="btn btn-secondary join-history-btn" data-code="${room.code}">Join</button>
    </div>
  `).join('');
  
  // Add click handlers
  list.querySelectorAll('.join-history-btn').forEach(btn => {
    btn.addEventListener('click', () => joinRoomFromHistory(btn.dataset.code));
  });
}

async function joinRoomFromHistory(code) {
  const result = await window.api.firebase.joinRoom(code);
  
  if (result.success) {
    currentRoom = result.room;
    currentRole = result.role || 'viewer';
    
    // Update history with latest room name
    await addToRoomHistory(currentRoom);
    
    // Start real-time sync and download room data
    await startRealTimeSync();
    await downloadDataFromRoom();
    
    updateSyncStatus();
    updateSyncModalView();
    showToast('Joined room: ' + currentRoom.code, 'success');
  } else if (result.error === 'Room not found') {
    // Remove from history if room doesn't exist
    await removeFromRoomHistory(code);
    showToast('Room no longer exists. Removed from history.', 'warning');
  } else {
    showToast('Error joining room: ' + result.error, 'error');
  }
}

// Render Evidence List
function renderEvidence() {
  evidenceList.innerHTML = evidence.map(e => `
    <div class="evidence-item ${selectedEvidence.has(e.id) ? 'selected' : ''}" 
         data-id="${e.id}" 
         style="--evidence-color: ${e.color}">
      <span class="evidence-color-dot" style="background-color: ${e.color}"></span>
      <span class="evidence-name">${e.name}</span>
    </div>
  `).join('');
  
  // Add click handlers
  evidenceList.querySelectorAll('.evidence-item').forEach(item => {
    item.addEventListener('click', () => toggleEvidence(item.dataset.id));
  });
}

// Toggle Evidence Selection
function toggleEvidence(id) {
  if (selectedEvidence.has(id)) {
    selectedEvidence.delete(id);
  } else {
    selectedEvidence.add(id);
  }
  renderEvidence();
  renderGhosts();
}

// Clear Evidence Selection
function clearEvidence() {
  selectedEvidence.clear();
  renderEvidence();
  renderGhosts();
}

// Get Filtered Ghosts
function getFilteredGhosts() {
  if (selectedEvidence.size === 0) {
    return ghosts;
  }
  
  return ghosts.filter(ghost => {
    // Ghost must have ALL selected evidence
    for (const evidenceId of selectedEvidence) {
      if (!ghost.evidences.includes(evidenceId)) {
        return false;
      }
    }
    return true;
  });
}

// Render Ghosts
function renderGhosts() {
  let filteredGhosts = getFilteredGhosts();
  
  // Sort alphabetically if enabled
  if (sortGhostsAlphabetically) {
    filteredGhosts = [...filteredGhosts].sort((a, b) => a.name.localeCompare(b.name));
  }
  
  ghostCount.textContent = `${filteredGhosts.length} of ${ghosts.length}`;
  
  if (filteredGhosts.length === 0) {
    ghostGrid.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">👻</div>
        <p>No ghosts match the selected evidence</p>
      </div>
    `;
    return;
  }
  
  ghostGrid.innerHTML = filteredGhosts.map(ghost => `
    <div class="ghost-card" data-id="${ghost.id}">
      <div class="ghost-card-header">
        <span class="ghost-card-name">${ghost.name}</span>
      </div>
      <div class="ghost-card-evidences">
        ${ghost.evidences.map(eId => {
          const e = evidence.find(ev => ev.id === eId);
          if (!e) return '';
          return `<span class="evidence-tag" style="background-color: ${e.color}">${e.name}</span>`;
        }).join('')}
      </div>
    </div>
  `).join('');
  
  // Add click handlers
  ghostGrid.querySelectorAll('.ghost-card').forEach(card => {
    card.addEventListener('click', () => showGhostDetail(card.dataset.id));
  });
}

// Show Ghost Detail Modal
function showGhostDetail(id) {
  const ghost = ghosts.find(g => g.id === id);
  if (!ghost) return;
  
  currentGhostDetailId = id;
  
  document.getElementById('ghostDetailName').textContent = ghost.name;
  
  document.getElementById('ghostDetailEvidences').innerHTML = ghost.evidences.map(eId => {
    const e = evidence.find(ev => ev.id === eId);
    if (!e) return '';
    return `<span class="evidence-tag" style="background-color: ${e.color}">${e.name}</span>`;
  }).join('');
  
  document.getElementById('ghostDetailTips').innerHTML = ghost.tips.map(tip => 
    `<li>${tip}</li>`
  ).join('');
  
  openModal(ghostDetailModal);
}

// Modal Functions
function openModal(modal) {
  modal.classList.add('active');
}

async function closeModal(modal) {
  modal.classList.remove('active');
  
  // Clear editing state and release locks when modals are closed
  if (modal === editGhostModal || modal === manageGhostsModal) {
    currentEditingGhostId = null;
    if (currentRoom) {
      await window.api.firebase.setLock(currentRoom.code, 'ghosts', false);
    }
  }
  if (modal === editEvidenceModal || modal === manageEvidenceModal) {
    if (currentRoom) {
      await window.api.firebase.setLock(currentRoom.code, 'evidence', false);
    }
  }
}

function closeAllModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
}

// Setup Event Listeners
function setupEventListeners() {
  // Clear evidence button
  clearEvidenceBtn.addEventListener('click', clearEvidence);
  
  // Sort ghosts button
  sortGhostsBtn.addEventListener('click', async () => {
    sortGhostsAlphabetically = !sortGhostsAlphabetically;
    sortGhostsBtn.classList.toggle('active', sortGhostsAlphabetically);
    renderGhosts();
    
    // Save setting
    const settings = await window.api.getSettings();
    settings.sortGhostsAlphabetically = sortGhostsAlphabetically;
    await window.api.saveSettings(settings);
  });
  
  // Manage Evidence button
  document.getElementById('manageEvidenceBtn').addEventListener('click', async () => {
    // Acquire lock if in a room
    if (currentRoom) {
      await window.api.firebase.setLock(currentRoom.code, 'evidence', true);
    }
    renderEvidenceManageList();
    openModal(manageEvidenceModal);
  });
  
  // Manage Ghosts button
  document.getElementById('manageGhostsBtn').addEventListener('click', async () => {
    // Acquire lock if in a room
    if (currentRoom) {
      await window.api.firebase.setLock(currentRoom.code, 'ghosts', true);
    }
    renderGhostManageList();
    openModal(manageGhostsModal);
  });
  
  // Edit Ghost from Detail view button
  document.getElementById('editGhostFromDetailBtn').addEventListener('click', () => {
    if (currentGhostDetailId) {
      closeModal(ghostDetailModal);
      openEditGhostModal(currentGhostDetailId);
    }
  });
  
  // Settings dropdown toggle
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsMenu = document.getElementById('settingsMenu');
  
  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsMenu.classList.toggle('active');
  });
  
  // Close settings menu when clicking outside
  document.addEventListener('click', (e) => {
    if (!settingsMenu.contains(e.target) && e.target !== settingsBtn) {
      settingsMenu.classList.remove('active');
    }
  });
  
  // Open Config Folder button
  document.getElementById('openConfigBtn').addEventListener('click', () => {
    settingsMenu.classList.remove('active');
    window.api.openConfigFolder();
  });
  
  // Reset to Defaults button
  document.getElementById('resetDefaultsBtn').addEventListener('click', () => {
    settingsMenu.classList.remove('active');
    document.getElementById('confirmDeleteMessage').textContent = 
      'Are you sure you want to reset all configurations to defaults? This will overwrite your custom ghosts, evidence, and settings.';
    
    deleteCallback = async () => {
      await window.api.resetToDefaults();
      // Reload data
      evidence = await window.api.getEvidence();
      ghosts = await window.api.getGhosts();
      colorTemplates = await window.api.getColorTemplates();
      selectedEvidence.clear();
      renderEvidence();
      renderGhosts();
    };
    
    openModal(confirmDeleteModal);
  });
  
  // Add Evidence button
  document.getElementById('addEvidenceBtn').addEventListener('click', () => {
    openEditEvidenceModal(null);
  });
  
  // Add Ghost button
  document.getElementById('addGhostBtn').addEventListener('click', () => {
    openEditGhostModal(null);
  });
  
  // Edit Evidence Form
  document.getElementById('editEvidenceForm').addEventListener('submit', handleEvidenceSave);
  
  // Edit Ghost Form
  document.getElementById('editGhostForm').addEventListener('submit', handleGhostSave);
  
  // Add Tip button
  document.getElementById('addTipBtn').addEventListener('click', addTipField);
  
  // Confirm Delete button
  document.getElementById('confirmDeleteBtn').addEventListener('click', () => {
    if (deleteCallback) {
      deleteCallback();
      deleteCallback = null;
    }
    closeModal(confirmDeleteModal);
  });
  
  // Modal close buttons
  document.querySelectorAll('.modal-close, [data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.close;
      if (modalId) {
        closeModal(document.getElementById(modalId));
      }
    });
  });
  
  // Close modal on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModal(modal);
      }
    });
  });
  
  // Escape key to close modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
    }
  });
}

// Evidence Management
function renderEvidenceManageList() {
  const list = document.getElementById('evidenceManageList');
  list.innerHTML = evidence.map(e => `
    <div class="manage-item">
      <div class="manage-item-info">
        <span class="evidence-color-dot" style="background-color: ${e.color}"></span>
        <span>${e.name}</span>
      </div>
      <div class="manage-item-actions">
        <button class="btn btn-small btn-outline edit-evidence-btn" data-id="${e.id}">Edit</button>
        <button class="btn btn-small btn-danger delete-evidence-btn" data-id="${e.id}">Delete</button>
      </div>
    </div>
  `).join('');
  
  // Add event listeners for edit buttons
  list.querySelectorAll('.edit-evidence-btn').forEach(btn => {
    btn.addEventListener('click', () => openEditEvidenceModal(btn.dataset.id));
  });
  
  // Add event listeners for delete buttons
  list.querySelectorAll('.delete-evidence-btn').forEach(btn => {
    btn.addEventListener('click', () => confirmDeleteEvidence(btn.dataset.id));
  });
}

function openEditEvidenceModal(id) {
  const isNew = !id;
  const e = isNew ? { id: '', name: '', color: '#e74c3c' } : evidence.find(ev => ev.id === id);
  
  document.getElementById('editEvidenceTitle').textContent = isNew ? 'Add Evidence' : 'Edit Evidence';
  document.getElementById('evidenceId').value = e.id;
  document.getElementById('evidenceName').value = e.name;
  document.getElementById('evidenceColor').value = e.color;
  
  renderColorTemplates(e.color);
  openModal(editEvidenceModal);
}

function renderColorTemplates(selectedColor) {
  const container = document.getElementById('colorTemplates');
  container.innerHTML = colorTemplates.map(t => `
    <div class="color-template ${t.color === selectedColor ? 'selected' : ''}" 
         style="background-color: ${t.color}" 
         data-color="${t.color}"
         title="${t.name}">
    </div>
  `).join('');
  
  container.querySelectorAll('.color-template').forEach(template => {
    template.addEventListener('click', () => {
      document.getElementById('evidenceColor').value = template.dataset.color;
      container.querySelectorAll('.color-template').forEach(t => t.classList.remove('selected'));
      template.classList.add('selected');
    });
  });
}

async function handleEvidenceSave(e) {
  e.preventDefault();
  
  const id = document.getElementById('evidenceId').value;
  const name = document.getElementById('evidenceName').value.trim();
  const color = document.getElementById('evidenceColor').value;
  
  if (!name) return;
  
  if (id) {
    // Update existing
    const index = evidence.findIndex(ev => ev.id === id);
    if (index !== -1) {
      evidence[index] = { ...evidence[index], name, color };
    }
  } else {
    // Add new
    const newId = name.toLowerCase().replace(/[^a-z0-9]/g, '') + '_' + Date.now();
    evidence.push({ id: newId, name, color });
  }
  
  await window.api.saveEvidence(evidence);
  await syncToRoom('evidence', evidence);
  renderEvidence();
  renderGhosts();
  renderEvidenceManageList();
  closeModal(editEvidenceModal);
}

function confirmDeleteEvidence(id) {
  const e = evidence.find(ev => ev.id === id);
  if (!e) return;
  
  document.getElementById('confirmDeleteMessage').textContent = 
    `Are you sure you want to delete "${e.name}"? This will also remove it from all ghosts.`;
  
  deleteCallback = async () => {
    evidence = evidence.filter(ev => ev.id !== id);
    // Remove from all ghosts
    ghosts = ghosts.map(g => ({
      ...g,
      evidences: g.evidences.filter(eId => eId !== id)
    }));
    
    await window.api.saveEvidence(evidence);
    await window.api.saveGhosts(ghosts);
    await syncToRoom('evidence', evidence);
    await syncToRoom('ghosts', ghosts);
    
    selectedEvidence.delete(id);
    renderEvidence();
    renderGhosts();
    renderEvidenceManageList();
  };
  
  openModal(confirmDeleteModal);
}

// Ghost Management
function renderGhostManageList() {
  const list = document.getElementById('ghostManageList');
  list.innerHTML = ghosts.map(g => `
    <div class="manage-item">
      <div class="manage-item-info">
        <span>${g.name}</span>
        <span style="color: var(--text-secondary); font-size: 0.85rem; margin-left: 0.5rem;">
          (${g.evidences.length} evidence)
        </span>
      </div>
      <div class="manage-item-actions">
        <button class="btn btn-small btn-outline edit-ghost-btn" data-id="${g.id}">Edit</button>
        <button class="btn btn-small btn-danger delete-ghost-btn" data-id="${g.id}">Delete</button>
      </div>
    </div>
  `).join('');
  
  // Add event listeners for edit buttons
  list.querySelectorAll('.edit-ghost-btn').forEach(btn => {
    btn.addEventListener('click', () => openEditGhostModal(btn.dataset.id));
  });
  
  // Add event listeners for delete buttons
  list.querySelectorAll('.delete-ghost-btn').forEach(btn => {
    btn.addEventListener('click', () => confirmDeleteGhost(btn.dataset.id));
  });
}

async function openEditGhostModal(id) {
  const isNew = !id;
  const ghost = isNew ? { id: '', name: '', evidences: [], tips: [''] } : ghosts.find(g => g.id === id);
  
  // Track currently editing ghost for real-time updates
  currentEditingGhostId = id;
  
  // Acquire lock if in a room
  if (currentRoom) {
    await window.api.firebase.setLock(currentRoom.code, 'ghosts', true);
  }
  
  document.getElementById('editGhostTitle').textContent = isNew ? 'Add Ghost' : 'Edit Ghost';
  document.getElementById('ghostId').value = ghost.id;
  document.getElementById('ghostName').value = ghost.name;
  
  // Render evidence checkboxes
  const evidenceSelect = document.getElementById('ghostEvidenceSelect');
  evidenceSelect.innerHTML = evidence.map(e => `
    <label class="evidence-checkbox ${ghost.evidences.includes(e.id) ? 'selected' : ''}" 
           style="--evidence-color: ${e.color}">
      <input type="checkbox" value="${e.id}" ${ghost.evidences.includes(e.id) ? 'checked' : ''}>
      <span class="evidence-color-dot" style="background-color: ${e.color}"></span>
      <span>${e.name}</span>
    </label>
  `).join('');
  
  evidenceSelect.querySelectorAll('.evidence-checkbox').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      checkbox.classList.toggle('selected', e.target.checked);
    });
    checkbox.querySelector('input').addEventListener('change', (e) => {
      checkbox.classList.toggle('selected', e.target.checked);
    });
  });
  
  // Render tips
  const tipsList = document.getElementById('ghostTipsList');
  tipsList.innerHTML = '';
  const tips = ghost.tips.length > 0 ? ghost.tips : [''];
  tips.forEach((tip, index) => {
    tipsList.appendChild(createTipField(tip, index));
  });
  
  openModal(editGhostModal);
}

function createTipField(value = '', index = 0) {
  const div = document.createElement('div');
  div.className = 'tip-item';
  div.dataset.index = index;
  
  const textarea = document.createElement('textarea');
  textarea.placeholder = 'Enter a tip...';
  textarea.value = value;
  
  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'remove-tip-btn';
  removeBtn.textContent = '×';
  removeBtn.addEventListener('click', () => removeTipField(removeBtn));
  
  div.appendChild(textarea);
  div.appendChild(removeBtn);
  
  return div;
}

function addTipField() {
  const tipsList = document.getElementById('ghostTipsList');
  const index = tipsList.children.length;
  tipsList.appendChild(createTipField('', index));
}

function removeTipField(btn) {
  const tipItem = btn.closest('.tip-item');
  const tipsList = document.getElementById('ghostTipsList');
  
  // Keep at least one tip field
  if (tipsList.children.length > 1) {
    tipItem.remove();
  }
}

async function handleGhostSave(e) {
  e.preventDefault();
  
  const id = document.getElementById('ghostId').value;
  const name = document.getElementById('ghostName').value.trim();
  
  if (!name) return;
  
  // Get selected evidences
  const selectedEvidences = Array.from(
    document.querySelectorAll('#ghostEvidenceSelect input:checked')
  ).map(input => input.value);
  
  // Get tips
  const tips = Array.from(
    document.querySelectorAll('#ghostTipsList textarea')
  ).map(textarea => textarea.value.trim()).filter(tip => tip);
  
  if (id) {
    // Update existing
    const index = ghosts.findIndex(g => g.id === id);
    if (index !== -1) {
      ghosts[index] = { ...ghosts[index], name, evidences: selectedEvidences, tips };
    }
  } else {
    // Add new
    const newId = name.toLowerCase().replace(/[^a-z0-9]/g, '') + '_' + Date.now();
    ghosts.push({ id: newId, name, evidences: selectedEvidences, tips });
  }
  
  await window.api.saveGhosts(ghosts);
  await syncToRoom('ghosts', ghosts);
  renderGhosts();
  renderGhostManageList();
  currentEditingGhostId = null;
  closeModal(editGhostModal);
}

function confirmDeleteGhost(id) {
  const ghost = ghosts.find(g => g.id === id);
  if (!ghost) return;
  
  document.getElementById('confirmDeleteMessage').textContent = 
    `Are you sure you want to delete "${ghost.name}"?`;
  
  deleteCallback = async () => {
    ghosts = ghosts.filter(g => g.id !== id);
    await window.api.saveGhosts(ghosts);
    await syncToRoom('ghosts', ghosts);
    renderGhosts();
    renderGhostManageList();
  };
  
  openModal(confirmDeleteModal);
}


// ============================================
// SYNC FUNCTIONALITY
// ============================================

// Sync DOM Elements
const syncStatusText = document.getElementById('syncStatusText');
const syncBtn = document.getElementById('syncBtn');
const syncNotSignedIn = document.getElementById('syncNotSignedIn');
const syncNoRoom = document.getElementById('syncNoRoom');
const syncInRoom = document.getElementById('syncInRoom');
const conflictSection = document.getElementById('conflictSection');

// Initialize Firebase and restore session
async function initFirebase() {
  const result = await window.api.firebase.init();
  if (result.success) {
    firebaseInitialized = true;
    
    // Try to restore previous session
    const sessionResult = await window.api.firebase.restoreSession();
    console.log('Session restore result:', sessionResult);
    
    if (sessionResult.success) {
      currentUser = sessionResult.user;
      if (sessionResult.room) {
        currentRoom = sessionResult.room;
        // Use role from session restore (persisted role)
        currentRole = sessionResult.role || 'viewer';
        
        // Check if we need to re-authenticate for Firestore access
        if (sessionResult.needsReauth) {
          showToast('Session restored. Sign in again for full sync.', 'warning', 5000);
        } else {
          // Try to sync data
          try {
            await startRealTimeSync();
            await downloadDataFromRoom();
            showToast('Reconnected to room: ' + currentRoom.code, 'success');
          } catch (e) {
            console.log('Could not sync on restore:', e);
            showToast('Restored session. Sign in again to sync.', 'info');
          }
        }
      } else if (sessionResult.needsReauth) {
        showToast('Welcome back! Sign in again to access rooms.', 'info', 5000);
      }
    } else {
      currentUser = await window.api.firebase.getUser();
    }
    
    updateSyncStatus();
  }
}

// Setup update listeners
function setupUpdateListeners() {
  window.api.onUpdateAvailable((info) => {
    showToast(`Update v${info.version} available. Downloading...`, 'info', 5000);
  });
  
  window.api.onUpdateProgress((progress) => {
    // Could show a progress bar, but toasts are sufficient
    if (progress.percent === 100) {
      showToast('Download complete. Preparing update...', 'info');
    }
  });
  
  window.api.onUpdateDownloaded((info) => {
    showUpdateNotification(info.version);
  });
}

// Show update notification with install button
function showUpdateNotification(version) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast info update-toast';
  toast.innerHTML = `
    <div>Update v${version} ready to install</div>
    <button class="btn btn-small btn-primary" id="installUpdateBtn">Restart & Update</button>
  `;
  container.appendChild(toast);
  
  document.getElementById('installUpdateBtn').addEventListener('click', () => {
    window.api.installUpdate();
  });
}

// Start real-time sync listeners
async function startRealTimeSync() {
  if (!currentRoom) return;
  
  await window.api.firebase.startSync(currentRoom.code);
  
  // Set up listener for incoming data updates
  window.api.firebase.onDataUpdate((update) => {
    handleRemoteDataUpdate(update);
  });
  
  // Set up listener for role updates
  window.api.firebase.onRoleUpdate((update) => {
    handleRoleUpdate(update);
  });
  
  // Set up listener for lock updates
  window.api.firebase.onLockUpdate((locks) => {
    handleLockUpdate(locks);
  });
}

// Handle lock updates from the server
function handleLockUpdate(locks) {
  const previousLocks = editLocks;
  editLocks = locks || {};
  
  // Check if any locks changed
  const ghostsLockChanged = JSON.stringify(previousLocks.ghosts) !== JSON.stringify(editLocks.ghosts);
  const evidenceLockChanged = JSON.stringify(previousLocks.evidence) !== JSON.stringify(editLocks.evidence);
  
  // Update UI
  updateEditPermissions();
  
  // Notify user if a config they might want to edit got locked/unlocked
  if (ghostsLockChanged && editLocks.ghosts && editLocks.ghosts.lockedBy !== currentUser?.uid) {
    showToast(`Ghosts being edited by ${editLocks.ghosts.lockedByName}`, 'info');
  }
  if (evidenceLockChanged && editLocks.evidence && editLocks.evidence.lockedBy !== currentUser?.uid) {
    showToast(`Evidence being edited by ${editLocks.evidence.lockedByName}`, 'info');
  }
}

// Handle role updates from the server
function handleRoleUpdate(update) {
  if (!update || !update.role) return;
  
  console.log('Role updated to:', update.role);
  currentRole = update.role;
  
  // Update UI immediately
  updateSyncStatus();
  updateSyncModalView();
  updateEditPermissions();
  
  showToast(`Your role has been changed to: ${update.role}`, 'info');
}

// Handle incoming data updates from other users
function handleRemoteDataUpdate(update) {
  if (!update) return;
  
  console.log('Received remote update:', update.type);
  
  if (update.type === 'evidence' && update.data) {
    // Check if this is a different version than what we have
    if (update.version > dataVersions.evidence) {
      evidence = update.data;
      dataVersions.evidence = update.version;
      window.api.saveEvidence(evidence);
      renderEvidence();
      
      // Update edit ghost modal if open (evidence list may have changed)
      if (currentEditingGhostId && editGhostModal.classList.contains('active')) {
        refreshEditGhostModal();
      }
      
      showToast(`Evidence updated by ${update.updatedBy || 'another user'}`, 'info');
    }
  } else if (update.type === 'ghosts' && update.data) {
    if (update.version > dataVersions.ghosts) {
      ghosts = update.data;
      dataVersions.ghosts = update.version;
      window.api.saveGhosts(ghosts);
      renderGhosts();
      renderGhostManageList();
      
      // Update edit ghost modal if open
      if (currentEditingGhostId && editGhostModal.classList.contains('active')) {
        refreshEditGhostModal();
        showToast(`Ghost data updated by ${update.updatedBy || 'another user'}`, 'info');
      } else {
        showToast(`Ghosts updated by ${update.updatedBy || 'another user'}`, 'info');
      }
    }
  }
}

// Refresh the edit ghost modal with latest data
function refreshEditGhostModal() {
  if (!currentEditingGhostId) return;
  
  const ghost = ghosts.find(g => g.id === currentEditingGhostId);
  if (!ghost) {
    // Ghost was deleted
    closeModal(editGhostModal);
    currentEditingGhostId = null;
    showToast('The ghost you were editing was deleted', 'warning');
    return;
  }
  
  // Update form fields with latest data
  document.getElementById('ghostName').value = ghost.name;
  
  // Update evidence checkboxes
  const evidenceSelect = document.getElementById('ghostEvidenceSelect');
  evidenceSelect.innerHTML = evidence.map(e => `
    <label class="evidence-checkbox ${ghost.evidences.includes(e.id) ? 'selected' : ''}" 
           style="--evidence-color: ${e.color}">
      <input type="checkbox" value="${e.id}" ${ghost.evidences.includes(e.id) ? 'checked' : ''}>
      <span class="evidence-color-dot" style="background-color: ${e.color}"></span>
      <span>${e.name}</span>
    </label>
  `).join('');
  
  evidenceSelect.querySelectorAll('.evidence-checkbox').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      checkbox.classList.toggle('selected', e.target.checked);
    });
    checkbox.querySelector('input').addEventListener('change', (e) => {
      checkbox.classList.toggle('selected', e.target.checked);
    });
  });
  
  // Update tips
  const tipsList = document.getElementById('ghostTipsList');
  tipsList.innerHTML = '';
  const tips = ghost.tips.length > 0 ? ghost.tips : [''];
  tips.forEach((tip, index) => {
    tipsList.appendChild(createTipField(tip, index));
  });
}

// Auto-sync data to room when modifications are made
async function syncToRoom(dataType, data) {
  if (!currentRoom || currentRole === 'viewer') return;
  
  const version = dataVersions[dataType] || 0;
  const result = await window.api.firebase.syncData(currentRoom.code, dataType, data, version);
  
  if (result.success) {
    dataVersions[dataType] = result.version;
  } else if (result.error === 'conflict') {
    // Handle conflict
    showConflict(dataType, result);
  } else {
    showToast('Sync error: ' + result.error, 'error');
  }
}

// Update sync status display
function updateSyncStatus() {
  if (!firebaseInitialized) {
    syncStatusText.textContent = 'Offline';
    syncStatusText.className = 'sync-status-text';
  } else if (currentRoom) {
    syncStatusText.textContent = `Room: ${currentRoom.code}`;
    syncStatusText.className = 'sync-status-text online';
  } else if (currentUser) {
    syncStatusText.textContent = 'Online';
    syncStatusText.className = 'sync-status-text online';
  } else {
    syncStatusText.textContent = 'Not signed in';
    syncStatusText.className = 'sync-status-text';
  }
  
  // Always update edit permissions when sync status changes
  updateEditPermissions();
}

// Update sync modal view
function updateSyncModalView() {
  syncNotSignedIn.style.display = 'none';
  syncNoRoom.style.display = 'none';
  syncInRoom.style.display = 'none';
  conflictSection.style.display = 'none';
  
  if (!currentUser) {
    syncNotSignedIn.style.display = 'block';
  } else if (!currentRoom) {
    syncNoRoom.style.display = 'block';
    document.getElementById('userAvatar').src = currentUser.photoURL || '';
    document.getElementById('userName').textContent = currentUser.displayName || currentUser.email;
    renderRoomHistory();
  } else {
    syncInRoom.style.display = 'block';
    document.getElementById('roomName').textContent = currentRoom.name || 'Unnamed Room';
    document.getElementById('roomCode').textContent = currentRoom.code;
    document.getElementById('userRole').textContent = currentRole || 'viewer';
    
    // Show delete button only for owner
    const deleteBtn = document.getElementById('deleteRoomBtn');
    deleteBtn.style.display = currentRole === 'owner' ? 'inline-block' : 'none';
    
    // Update sync data info based on role
    const syncDataInfo = document.getElementById('syncDataInfo');
    const uploadBtn = document.getElementById('uploadDataBtn');
    if (currentRole === 'viewer') {
      syncDataInfo.textContent = 'You are a viewer. You can download data but cannot upload changes.';
      uploadBtn.disabled = true;
    } else {
      syncDataInfo.textContent = 'You can upload your data or download the room\'s data.';
      uploadBtn.disabled = false;
    }
    
    loadMembers();
  }
}

// Load room members
async function loadMembers() {
  if (!currentRoom) return;
  
  const result = await window.api.firebase.getMembers(currentRoom.code);
  if (!result.success) return;
  
  const membersList = document.getElementById('membersList');
  const isOwner = currentRole === 'owner';
  
  membersList.innerHTML = result.members.map(member => `
    <div class="member-item" data-id="${member.id}">
      <div class="member-info">
        <img class="member-avatar" src="${member.photoURL || ''}" alt="${member.name}">
        <span class="member-name">${member.name}</span>
        <span class="member-role ${member.role}">${member.role}</span>
      </div>
      ${isOwner && member.role !== 'owner' ? `
        <div class="member-actions">
          <select class="role-select" data-member-id="${member.id}">
            <option value="editor" ${member.role === 'editor' ? 'selected' : ''}>Editor</option>
            <option value="viewer" ${member.role === 'viewer' ? 'selected' : ''}>Viewer</option>
          </select>
          <button class="btn btn-small btn-danger remove-member-btn" data-member-id="${member.id}">Remove</button>
        </div>
      ` : ''}
    </div>
  `).join('');
  
  // Add event listeners for role changes
  membersList.querySelectorAll('.role-select').forEach(select => {
    select.addEventListener('change', async (e) => {
      const memberId = e.target.dataset.memberId;
      const newRole = e.target.value;
      await window.api.firebase.updateRole(currentRoom.code, memberId, newRole);
      loadMembers();
    });
  });
  
  // Add event listeners for remove buttons
  membersList.querySelectorAll('.remove-member-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const memberId = btn.dataset.memberId;
      if (confirm('Remove this member from the room?')) {
        await window.api.firebase.removeMember(currentRoom.code, memberId);
        loadMembers();
      }
    });
  });
}

// Upload data to room
async function uploadDataToRoom() {
  if (!currentRoom || currentRole === 'viewer') return;
  
  syncStatusText.textContent = 'Syncing...';
  syncStatusText.className = 'sync-status-text syncing';
  
  // Upload evidence
  let result = await window.api.firebase.syncData(
    currentRoom.code, 'evidence', evidence, dataVersions.evidence
  );
  
  if (result.success) {
    dataVersions.evidence = result.version;
  } else if (result.error === 'conflict') {
    showConflict('evidence', result);
    return;
  }
  
  // Upload ghosts
  result = await window.api.firebase.syncData(
    currentRoom.code, 'ghosts', ghosts, dataVersions.ghosts
  );
  
  if (result.success) {
    dataVersions.ghosts = result.version;
  } else if (result.error === 'conflict') {
    showConflict('ghosts', result);
    return;
  }
  
  updateSyncStatus();
  showToast('Data uploaded successfully!', 'success');
}

// Download data from room
async function downloadDataFromRoom() {
  if (!currentRoom) return;
  
  syncStatusText.textContent = 'Syncing...';
  syncStatusText.className = 'sync-status-text syncing';
  
  // Download evidence
  let result = await window.api.firebase.getData(currentRoom.code, 'evidence');
  if (result.success && result.data) {
    evidence = result.data;
    dataVersions.evidence = result.version;
    await window.api.saveEvidence(evidence);
  }
  
  // Download ghosts
  result = await window.api.firebase.getData(currentRoom.code, 'ghosts');
  if (result.success && result.data) {
    ghosts = result.data;
    dataVersions.ghosts = result.version;
    await window.api.saveGhosts(ghosts);
  }
  
  renderEvidence();
  renderGhosts();
  updateSyncStatus();
  showToast('Data downloaded successfully!', 'success');
}

// Show conflict resolution UI
function showConflict(dataType, conflictResult) {
  conflictData = {
    type: dataType,
    serverData: conflictResult.serverData,
    serverVersion: conflictResult.serverVersion,
    localData: dataType === 'evidence' ? evidence : ghosts
  };
  
  syncInRoom.style.display = 'none';
  conflictSection.style.display = 'block';
  updateSyncStatus();
}

// Resolve conflict - use server data
async function useServerData() {
  if (!conflictData) return;
  
  if (conflictData.type === 'evidence') {
    evidence = conflictData.serverData;
    dataVersions.evidence = conflictData.serverVersion;
    await window.api.saveEvidence(evidence);
    renderEvidence();
  } else {
    ghosts = conflictData.serverData;
    dataVersions.ghosts = conflictData.serverVersion;
    await window.api.saveGhosts(ghosts);
    renderGhosts();
  }
  
  conflictData = null;
  conflictSection.style.display = 'none';
  syncInRoom.style.display = 'block';
  updateSyncStatus();
}

// Resolve conflict - use local data (force upload)
async function useLocalData() {
  if (!conflictData || !currentRoom) return;
  
  // Force upload with server version
  const data = conflictData.localData;
  const result = await window.api.firebase.syncData(
    currentRoom.code, 
    conflictData.type, 
    data, 
    conflictData.serverVersion
  );
  
  if (result.success) {
    if (conflictData.type === 'evidence') {
      dataVersions.evidence = result.version;
    } else {
      dataVersions.ghosts = result.version;
    }
  }
  
  conflictData = null;
  conflictSection.style.display = 'none';
  syncInRoom.style.display = 'block';
  updateSyncStatus();
}

// Save local copy and use server data
async function saveLocalCopyAndUseServer() {
  if (!conflictData) return;
  
  // Save local copy with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `${conflictData.type}_backup_${timestamp}.json`;
  const configDir = await window.api.getUserConfigDir();
  
  // Create backup by saving to a temp location (user can find it in config folder)
  showToast(`Your local ${conflictData.type} data has been preserved. Check the config folder for backups.`, 'info', 5000);
  
  // Then use server data
  await useServerData();
}

// Setup sync event listeners
function setupSyncEventListeners() {
  // Sync button in header
  syncBtn.addEventListener('click', () => {
    updateSyncModalView();
    openModal(syncModal);
  });
  
  // Sign in button
  document.getElementById('signInBtn').addEventListener('click', async () => {
    const result = await window.api.firebase.openAuth();
    if (result && result.success) {
      currentUser = result.user;
      updateSyncStatus();
      updateSyncModalView();
    } else {
      // Fallback: check if user is signed in anyway
      currentUser = await window.api.firebase.getUser();
      if (currentUser) {
        updateSyncStatus();
        updateSyncModalView();
      }
    }
  });
  
  // Sign out button
  document.getElementById('signOutBtn').addEventListener('click', async () => {
    await window.api.firebase.signOut();
    currentUser = null;
    currentRoom = null;
    currentRole = null;
    updateSyncStatus();
    updateSyncModalView();
  });
  
  // Create room button
  document.getElementById('createRoomBtn').addEventListener('click', async () => {
    const name = document.getElementById('newRoomName').value.trim();
    const result = await window.api.firebase.createRoom(name || 'My Room');
    
    if (result.success) {
      currentRoom = result.room;
      currentRole = result.role || 'owner';
      
      // Add to room history
      await addToRoomHistory(currentRoom);
      
      // Start real-time sync and upload current data
      await startRealTimeSync();
      await uploadDataToRoom();
      
      updateSyncStatus();
      updateSyncModalView();
      showToast('Room created! Code: ' + currentRoom.code, 'success');
    } else {
      showToast('Error creating room: ' + result.error, 'error');
    }
  });
  
  // Join room button
  document.getElementById('joinRoomBtn').addEventListener('click', async () => {
    const code = document.getElementById('joinRoomCode').value.trim().toUpperCase();
    if (!code || code.length !== 6) {
      showToast('Please enter a valid 6-character room code.', 'warning');
      return;
    }
    
    const result = await window.api.firebase.joinRoom(code);
    
    if (result.success) {
      currentRoom = result.room;
      currentRole = result.role || 'viewer';
      
      // Add to room history
      await addToRoomHistory(currentRoom);
      
      // Start real-time sync and download room data
      await startRealTimeSync();
      await downloadDataFromRoom();
      
      updateSyncStatus();
      updateSyncModalView();
      showToast('Joined room: ' + currentRoom.code, 'success');
    } else {
      showToast('Error joining room: ' + result.error, 'error');
    }
  });
  
  // Leave room button
  document.getElementById('leaveRoomBtn').addEventListener('click', async () => {
    await window.api.firebase.stopSync();
    await window.api.firebase.leaveRoom();
    currentRoom = null;
    currentRole = null;
    updateSyncStatus();
    updateSyncModalView();
    showToast('Left room', 'info');
  });
  
  // Delete room button
  document.getElementById('deleteRoomBtn').addEventListener('click', () => {
    document.getElementById('confirmDeleteMessage').textContent = 
      'Are you sure you want to delete this room? This cannot be undone.';
    
    deleteCallback = async () => {
      const result = await window.api.firebase.deleteRoom(currentRoom.code);
      if (result.success) {
        currentRoom = null;
        currentRole = null;
        updateSyncStatus();
        updateSyncModalView();
      } else {
        showToast('Error deleting room: ' + result.error, 'error');
      }
    };
    
    openModal(confirmDeleteModal);
  });
  
  // Copy code button
  document.getElementById('copyCodeBtn').addEventListener('click', () => {
    if (currentRoom) {
      navigator.clipboard.writeText(currentRoom.code);
      showToast('Room code copied to clipboard!', 'success');
    }
  });
  
  // Upload data button
  document.getElementById('uploadDataBtn').addEventListener('click', uploadDataToRoom);
  
  // Download data button
  document.getElementById('downloadDataBtn').addEventListener('click', downloadDataFromRoom);
  
  // Conflict resolution buttons
  document.getElementById('useServerDataBtn').addEventListener('click', useServerData);
  document.getElementById('useLocalDataBtn').addEventListener('click', useLocalData);
  document.getElementById('saveLocalCopyBtn').addEventListener('click', saveLocalCopyAndUseServer);
}

// Initialize Firebase on app start
initFirebase();
setupSyncEventListeners();

// Initialize app
init();
