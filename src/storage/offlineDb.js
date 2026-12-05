const DB_NAME = 'StateSyncDB';
const DB_VERSION = 1;
const WORKSPACE_STORE = 'workspaces';
const VERSIONS_STORE = 'versions';
const QUEUE_STORE = 'syncQueue';

let dbPromise = null;

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
          db.createObjectStore(WORKSPACE_STORE, { keyPath: 'userId' });
        }
        if (!db.objectStoreNames.contains(VERSIONS_STORE)) {
          db.createObjectStore(VERSIONS_STORE, { keyPath: 'userId' });
        }
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          db.createObjectStore(QUEUE_STORE, { keyPath: 'userId' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet(storeName, key) {
  const db = await openDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(storeName, value) {
  const db = await openDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(storeName, key) {
  const db = await openDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function lsKeys(userId) {
  return {
    note: `statesync-note-${userId}`,
    pending: `statesync-pending-${userId}`,
    meta: `statesync-meta-${userId}`,
    versions: `statesync-versions-${userId}`,
  };
}

export function saveWorkspaceSyncLocalStorage(userId, record) {
  if (!userId) return;
  const keys = lsKeys(userId);
  try {
    localStorage.setItem(keys.note, record.note ?? '');
    if (record.hasPendingChanges) {
      localStorage.setItem(keys.pending, 'true');
    } else {
      localStorage.removeItem(keys.pending);
    }
    localStorage.setItem(
      keys.meta,
      JSON.stringify({
        baseVersion: record.baseVersion ?? null,
        localUpdatedAt: record.localUpdatedAt ?? new Date().toISOString(),
        lastSyncedAt: record.lastSyncedAt ?? null,
        lastDevice: record.lastDevice ?? null,
        conflict: record.conflict ?? null,
        operationalState: record.operationalState ?? null,
      })
    );
  } catch {
    // Ignore storage quota errors gracefully; IndexedDB still persists larger notes
  }
}

export function readWorkspaceFromLocalStorage(userId) {
  if (!userId) return null;
  const keys = lsKeys(userId);
  const note = localStorage.getItem(keys.note);
  const pendingFlag = localStorage.getItem(keys.pending) === 'true';
  let meta;
  try {
    meta = JSON.parse(localStorage.getItem(keys.meta) || '{}') || {};
  } catch {
    meta = {};
  }

  if (note === null && !pendingFlag && !meta.lastSyncedAt) {
    return null;
  }

  return {
    userId,
    note: note ?? '',
    operationalState: meta.operationalState ?? null,
    hasPendingChanges: pendingFlag,
    baseVersion: meta.baseVersion ?? null,
    localUpdatedAt: meta.localUpdatedAt ?? null,
    lastSyncedAt: meta.lastSyncedAt ?? null,
    lastDevice: meta.lastDevice ?? null,
    conflict: meta.conflict ?? null,
  };
}

export async function saveWorkspaceOffline(userId, record) {
  if (!userId) return;
  const normalized = {
    userId,
    note: record.note ?? '',
    operationalState: record.operationalState ?? null,
    baseVersion: record.baseVersion ?? null,
    hasPendingChanges: Boolean(record.hasPendingChanges),
    localUpdatedAt: record.localUpdatedAt ?? new Date().toISOString(),
    lastSyncedAt: record.lastSyncedAt ?? null,
    lastDevice: record.lastDevice ?? null,
    conflict: record.conflict ?? null,
  };

  saveWorkspaceSyncLocalStorage(userId, normalized);
  await idbPut(WORKSPACE_STORE, normalized);

  if (normalized.hasPendingChanges) {
    await idbPut(QUEUE_STORE, {
      userId,
      note: normalized.note,
      operationalState: normalized.operationalState,
      baseVersion: normalized.baseVersion,
      queuedAt: normalized.localUpdatedAt,
      attempts: record.attempts ?? 0,
    });
  } else {
    await idbDelete(QUEUE_STORE, userId);
  }
}

export async function loadWorkspaceOffline(userId) {
  if (!userId) return null;

  const lsRecord = readWorkspaceFromLocalStorage(userId);
  const idbRecord = await idbGet(WORKSPACE_STORE, userId);

  if (!lsRecord && !idbRecord) return null;
  if (!idbRecord) return lsRecord;
  if (!lsRecord) return idbRecord;

  const lsTime = lsRecord.localUpdatedAt ? new Date(lsRecord.localUpdatedAt).getTime() : 0;
  const idbTime = idbRecord.localUpdatedAt ? new Date(idbRecord.localUpdatedAt).getTime() : 0;

  if (lsRecord.hasPendingChanges && !idbRecord.hasPendingChanges) {
    return lsRecord;
  }
  if (idbRecord.hasPendingChanges && !lsRecord.hasPendingChanges) {
    return idbRecord;
  }

  return lsTime >= idbTime ? lsRecord : idbRecord;
}

export async function saveVersionsOffline(userId, versions) {
  if (!userId) return;
  const payload = {
    userId,
    items: Array.isArray(versions) ? versions : [],
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(lsKeys(userId).versions, JSON.stringify(payload.items.slice(0, 20)));
  } catch {
    // Ignore quota errors
  }

  await idbPut(VERSIONS_STORE, payload);
}

export async function loadVersionsOffline(userId) {
  if (!userId) return [];
  const idbResult = await idbGet(VERSIONS_STORE, userId);
  if (idbResult?.items) {
    return idbResult.items;
  }

  try {
    const cached = JSON.parse(localStorage.getItem(lsKeys(userId).versions) || '[]');
    return Array.isArray(cached) ? cached : [];
  } catch {
    return [];
  }
}

export async function getPendingQueueItem(userId) {
  if (!userId) return null;
  return idbGet(QUEUE_STORE, userId);
}
