import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Auth from './Auth';
import ConflictModal from './components/ConflictModal';
import DashboardDesigner from './components/DashboardDesigner';
import Navbar from './components/Navbar';
import StateReconstructionBanner from './components/StateReconstructionBanner';
import VersionHistory from './components/VersionHistory';
import { apiRequest } from './config/api';
import {
  loadVersionsOffline,
  loadWorkspaceOffline,
  saveVersionsOffline,
  saveWorkspaceOffline,
  saveWorkspaceSyncLocalStorage,
} from './storage/offlineDb';
import { getDeviceLabel } from './utils/device';
import {
  createDefaultOperationalState,
  isOperationalStateEqual,
  mergeOperationalStates,
  normalizeOperationalState,
} from './utils/operationalState';
import { formatExactTime, formatRelativeTime } from './utils/time';
import './App.css';

const SYNC_DEBOUNCE_MS = 700;
const CROSS_DEVICE_POLL_MS = 25_000;

function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('statesync_user')) || null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('statesync_token') || '');
  const [expiredMessage, setExpiredMessage] = useState('');

  const [note, setNote] = useState('');
  const [operationalState, setOperationalState] = useState(() => createDefaultOperationalState());
  const [restoredFromDevice, setRestoredFromDevice] = useState('');
  const [showResumeBanner, setShowResumeBanner] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncState, setSyncState] = useState('local'); // saving | local | syncing | synced | conflict | error
  const [statusText, setStatusText] = useState('Loading workspace...');
  const [cloudVersion, setCloudVersion] = useState(null);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [hasPendingChanges, setHasPendingChanges] = useState(false);

  const [versions, setVersions] = useState([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [restoringId, setRestoringId] = useState(null);

  const [conflict, setConflict] = useState(null);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState(false);

  const [toast, setToast] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [, setTimeTick] = useState(0);

  // Refs to prevent stale closures across async network calls & debounced syncs
  const noteRef = useRef(note);
  const opStateRef = useRef(operationalState);
  const baseVersionRef = useRef(cloudVersion);
  const pendingRef = useRef(hasPendingChanges);
  const conflictRef = useRef(conflict);
  const lastSyncedAtRef = useRef(lastSyncedAt);
  const isSyncingRef = useRef(false);
  const queuedSyncRef = useRef(false);
  const debounceTimerRef = useRef(null);
  const uiPositionTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const retryAttemptRef = useRef(0);
  const toastTimerRef = useRef(null);
  const syncToCloudRef = useRef(null);
  const checkCloudForUpdatesRef = useRef(null);
  const loadVersionsFromServerRef = useRef(null);
  const editorRef = useRef(null);
  const dashboardScrollRef = useRef(null);
  const pendingPositionRestoreRef = useRef(false);

  const userId = user?.id || '';

  const showToast = useCallback((message) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 4000);
  }, []);

  const handleAuthExpired = useCallback(() => {
    localStorage.removeItem('statesync_token');
    localStorage.removeItem('statesync_user');
    setToken('');
    setUser(null);
    setLoaded(false);
    setExpiredMessage('Your session expired. Sign in again to resume syncing (local edits are preserved).');
  }, []);

  const handleLogout = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);

    localStorage.removeItem('statesync_token');
    localStorage.removeItem('statesync_user');

    const freshOp = createDefaultOperationalState();
    noteRef.current = '';
    opStateRef.current = freshOp;
    baseVersionRef.current = null;
    pendingRef.current = false;
    conflictRef.current = null;
    lastSyncedAtRef.current = null;

    setToken('');
    setUser(null);
    setNote('');
    setOperationalState(freshOp);
    setRestoredFromDevice('');
    setLoaded(false);
    setCloudVersion(null);
    setLastSyncedAt(null);
    setHasPendingChanges(false);
    setVersions([]);
    setConflict(null);
    setConflictModalOpen(false);
    setExpiredMessage('');
  }, []);

  const persistOfflineState = useCallback(
    async ({
      nextNote,
      nextOpState = opStateRef.current,
      nextBaseVersion,
      pending,
      syncedAt,
      nextConflict = null,
      attempts = 0,
    }) => {
      if (!userId) return;
      await saveWorkspaceOffline(userId, {
        note: nextNote,
        operationalState: nextOpState,
        baseVersion: nextBaseVersion,
        hasPendingChanges: pending,
        localUpdatedAt: new Date().toISOString(),
        lastSyncedAt: syncedAt,
        lastDevice: getDeviceLabel(),
        conflict: nextConflict,
        attempts,
      });
    },
    [userId]
  );

  const openConflictState = useCallback(
    async (cloudWorkspace, localText, localOpState = opStateRef.current) => {
      const nextConflict = {
        localNote: localText,
        localOperationalState: localOpState,
        localUpdatedAt: new Date().toISOString(),
        cloudNote: cloudWorkspace.note || '',
        cloudOperationalState: cloudWorkspace.operationalState || null,
        cloudVersion: cloudWorkspace.version,
        cloudUpdatedAt: cloudWorkspace.updatedAt || cloudWorkspace.lastSyncedAt,
        cloudDevice: cloudWorkspace.lastDevice || 'Another Device',
      };

      conflictRef.current = nextConflict;
      setConflict(nextConflict);
      setConflictModalOpen(true);
      setSyncState('conflict');
      setStatusText('Sync conflict');

      await persistOfflineState({
        nextNote: localText,
        nextOpState: localOpState,
        nextBaseVersion: baseVersionRef.current,
        pending: true,
        syncedAt: lastSyncedAtRef.current,
        nextConflict,
      });
    },
    [persistOfflineState]
  );

  const loadVersionsFromServer = useCallback(async () => {
    if (!userId || !token || !navigator.onLine) return;
    setVersionsLoading(true);
    try {
      const data = await apiRequest('/workspace/versions', { token });
      const items = data.versions || [];
      setVersions(items);
      await saveVersionsOffline(userId, items);
    } catch (error) {
      if (error.isAuthError) {
        handleAuthExpired();
      }
    } finally {
      setVersionsLoading(false);
    }
  }, [userId, token, handleAuthExpired]);

  const scheduleRetry = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    if (!navigator.onLine || !pendingRef.current || conflictRef.current) return;

    const attempt = retryAttemptRef.current;
    const delay = Math.min(4000 * 2 ** attempt, 30_000);
    retryAttemptRef.current = Math.min(attempt + 1, 4);

    retryTimerRef.current = setTimeout(() => {
      if (navigator.onLine && pendingRef.current && !conflictRef.current) {
        syncToCloudRef.current?.();
      }
    }, delay);
  }, []);

  const syncToCloud = useCallback(
    async ({
      forceOverwrite = false,
      saveSnapshot = false,
      noteOverride = null,
      opStateOverride = null,
    } = {}) => {
      if (!userId || !token) return false;
      if (conflictRef.current && !forceOverwrite) return false;

      if (!navigator.onLine) {
        setSyncState('local');
        setStatusText('Saved locally');
        return false;
      }

      if (isSyncingRef.current) {
        queuedSyncRef.current = true;
        return false;
      }

      const payloadNote = noteOverride !== null ? noteOverride : noteRef.current;
      const payloadOpState = opStateOverride !== null ? opStateOverride : opStateRef.current;

      isSyncingRef.current = true;
      setSyncState('syncing');
      setStatusText('Syncing with cloud');

      try {
        const data = await apiRequest('/workspace/sync', {
          method: 'PUT',
          token,
          body: {
            note: payloadNote,
            operationalState: payloadOpState,
            baseVersion: forceOverwrite ? undefined : baseVersionRef.current,
            forceOverwrite,
            saveSnapshot,
            device: getDeviceLabel(),
          },
        });

        retryAttemptRef.current = 0;
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);

        const nextVersion = data.version || 1;
        const nextSyncedAt = data.lastSyncedAt || new Date().toISOString();

        baseVersionRef.current = nextVersion;
        lastSyncedAtRef.current = nextSyncedAt;
        setCloudVersion(nextVersion);
        setLastSyncedAt(nextSyncedAt);

        if (forceOverwrite) {
          conflictRef.current = null;
          setConflict(null);
          setConflictModalOpen(false);
        }

        const stillMatchesCurrent =
          noteRef.current === payloadNote &&
          isOperationalStateEqual(opStateRef.current, payloadOpState);
        pendingRef.current = !stillMatchesCurrent;
        setHasPendingChanges(!stillMatchesCurrent);

        await persistOfflineState({
          nextNote: noteRef.current,
          nextOpState: opStateRef.current,
          nextBaseVersion: nextVersion,
          pending: !stillMatchesCurrent,
          syncedAt: nextSyncedAt,
          nextConflict: null,
        });

        if (stillMatchesCurrent) {
          setSyncState('synced');
          setStatusText('All changes synced');
        } else {
          queuedSyncRef.current = true;
        }

        if (data.snapshotCreated || saveSnapshot || forceOverwrite) {
          loadVersionsFromServer();
        }

        return true;
      } catch (error) {
        if (error.isAuthError) {
          handleAuthExpired();
          return false;
        }

        if (error.isConflict && error.data?.cloudWorkspace) {
          await openConflictState(error.data.cloudWorkspace, payloadNote, payloadOpState);
          return false;
        }

        pendingRef.current = true;
        setHasPendingChanges(true);
        setSyncState(error.isNetworkError ? 'local' : 'error');
        setStatusText('Saved locally');

        await persistOfflineState({
          nextNote: noteRef.current,
          nextOpState: opStateRef.current,
          nextBaseVersion: baseVersionRef.current,
          pending: true,
          syncedAt: lastSyncedAtRef.current,
          nextConflict: conflictRef.current,
          attempts: retryAttemptRef.current + 1,
        });

        scheduleRetry();
        return false;
      } finally {
        isSyncingRef.current = false;
        if (queuedSyncRef.current && navigator.onLine && !conflictRef.current) {
          queuedSyncRef.current = false;
          syncToCloudRef.current?.();
        }
      }
    },
    [
      userId,
      token,
      persistOfflineState,
      handleAuthExpired,
      openConflictState,
      loadVersionsFromServer,
      scheduleRetry,
    ]
  );

  useEffect(() => {
    syncToCloudRef.current = syncToCloud;
  }, [syncToCloud]);

  const checkCloudForUpdates = useCallback(
    async ({ silent = true } = {}) => {
      if (!userId || !token || !navigator.onLine || isSyncingRef.current) return;

      try {
        const cloud = await apiRequest('/workspace', { token });
        const remoteNote = cloud.note || '';
        const remoteOpState = cloud.operationalState
          ? normalizeOperationalState(cloud.operationalState)
          : opStateRef.current;
        const remoteVersion = cloud.version || 1;
        const remoteSyncedAt = cloud.lastSyncedAt || cloud.updatedAt || new Date().toISOString();
        const remoteDevice = cloud.lastDevice || '';

        if (!pendingRef.current) {
          const changed =
            remoteNote !== noteRef.current ||
            remoteVersion !== baseVersionRef.current ||
            !isOperationalStateEqual(remoteOpState, opStateRef.current);

          noteRef.current = remoteNote;
          opStateRef.current = remoteOpState;
          baseVersionRef.current = remoteVersion;
          conflictRef.current = null;
          lastSyncedAtRef.current = remoteSyncedAt;

          pendingPositionRestoreRef.current = true;
          setNote(remoteNote);
          setOperationalState(remoteOpState);
          setCloudVersion(remoteVersion);
          setLastSyncedAt(remoteSyncedAt);
          if (remoteDevice) {
            setRestoredFromDevice(remoteDevice);
          }
          setConflict(null);
          setSyncState('synced');
          setStatusText('All changes synced');

          await persistOfflineState({
            nextNote: remoteNote,
            nextOpState: remoteOpState,
            nextBaseVersion: remoteVersion,
            pending: false,
            syncedAt: remoteSyncedAt,
            nextConflict: null,
          });

          if (changed) {
            loadVersionsFromServer();
            if (!silent) {
              showToast(`Workspace reconstructed from ${remoteDevice || 'cloud'}.`);
            }
          }
          return;
        }

        // Local has pending unsynced edits: never overwrite them!
        const matchesRemote =
          remoteNote === noteRef.current &&
          (!cloud.operationalState || isOperationalStateEqual(cloud.operationalState, opStateRef.current));

        if (matchesRemote) {
          pendingRef.current = false;
          baseVersionRef.current = remoteVersion;
          lastSyncedAtRef.current = remoteSyncedAt;
          setHasPendingChanges(false);
          setCloudVersion(remoteVersion);
          setLastSyncedAt(remoteSyncedAt);
          setSyncState('synced');
          setStatusText('All changes synced');

          await persistOfflineState({
            nextNote: remoteNote,
            nextOpState: opStateRef.current,
            nextBaseVersion: remoteVersion,
            pending: false,
            syncedAt: remoteSyncedAt,
            nextConflict: null,
          });
          return;
        }

        if (baseVersionRef.current !== null && remoteVersion !== baseVersionRef.current) {
          await openConflictState(cloud, noteRef.current, opStateRef.current);
          return;
        }

        await syncToCloud();
      } catch (error) {
        if (error.isAuthError) {
          handleAuthExpired();
        }
      }
    },
    [
      userId,
      token,
      persistOfflineState,
      loadVersionsFromServer,
      showToast,
      openConflictState,
      syncToCloud,
      handleAuthExpired,
    ]
  );

  useEffect(() => {
    checkCloudForUpdatesRef.current = checkCloudForUpdates;
    loadVersionsFromServerRef.current = loadVersionsFromServer;
  }, [checkCloudForUpdates, loadVersionsFromServer]);

  // Initial load & restoration from LocalStorage / IndexedDB, then Cloud
  useEffect(() => {
    if (!userId || !token) return;

    let cancelled = false;

    async function hydrateWorkspace() {
      const [localRecord, cachedVersions] = await Promise.all([
        loadWorkspaceOffline(userId),
        loadVersionsOffline(userId),
      ]);

      if (cancelled) return;

      if (cachedVersions.length > 0) {
        setVersions(cachedVersions);
      }

      if (localRecord) {
        const hydratedOpState = normalizeOperationalState(localRecord.operationalState);
        noteRef.current = localRecord.note || '';
        opStateRef.current = hydratedOpState;
        baseVersionRef.current = localRecord.baseVersion ?? null;
        pendingRef.current = Boolean(localRecord.hasPendingChanges);
        conflictRef.current = localRecord.conflict || null;
        lastSyncedAtRef.current = localRecord.lastSyncedAt || null;

        pendingPositionRestoreRef.current = true;
        setNote(localRecord.note || '');
        setOperationalState(hydratedOpState);
        setRestoredFromDevice(localRecord.lastDevice || getDeviceLabel());
        setCloudVersion(localRecord.baseVersion ?? null);
        setLastSyncedAt(localRecord.lastSyncedAt || null);
        setHasPendingChanges(Boolean(localRecord.hasPendingChanges));

        if (localRecord.conflict) {
          setConflict(localRecord.conflict);
          setConflictModalOpen(true);
          setSyncState('conflict');
          setStatusText('Sync conflict');
        } else if (localRecord.hasPendingChanges) {
          setSyncState('local');
          setStatusText('Saved locally');
        } else {
          setSyncState('synced');
          setStatusText('All changes synced');
        }
      } else {
        const defaultOp = createDefaultOperationalState();
        noteRef.current = '';
        opStateRef.current = defaultOp;
        baseVersionRef.current = null;
        pendingRef.current = false;
        conflictRef.current = null;
        lastSyncedAtRef.current = null;
        setNote('');
        setOperationalState(defaultOp);
        setRestoredFromDevice(getDeviceLabel());
        setSyncState('local');
        setStatusText('Saved locally');
      }

      setLoaded(true);

      if (!navigator.onLine) {
        return;
      }

      await Promise.all([
        checkCloudForUpdatesRef.current?.({ silent: true }),
        loadVersionsFromServerRef.current?.(),
      ]);
    }

    hydrateWorkspace();

    return () => {
      cancelled = true;
    };
  }, [userId, token]);

  // Restore exact UI scroll & cursor position after hydration or cross-device sync
  useEffect(() => {
    if (!loaded || !pendingPositionRestoreRef.current) return;
    pendingPositionRestoreRef.current = false;

    const pos = operationalState.uiPosition || {};
    requestAnimationFrame(() => {
      if (dashboardScrollRef.current && pos.dashboardScrollTop > 0) {
        dashboardScrollRef.current.scrollTop = pos.dashboardScrollTop;
      }
      if (editorRef.current) {
        if (pos.editorScrollTop > 0) {
          editorRef.current.scrollTop = pos.editorScrollTop;
        }
        const len = editorRef.current.value.length;
        const start = Math.min(pos.editorSelectionStart || 0, len);
        const end = Math.min(pos.editorSelectionEnd || start, len);
        if (start > 0 || end > 0) {
          try {
            editorRef.current.setSelectionRange(start, end);
          } catch {
            // Ignore selection errors when textarea is hidden/unmounted
          }
        }
      }
    });
  }, [loaded, operationalState]);

  // Network connectivity & cross-device focus/poll listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!userId || !token) return;
      if (pendingRef.current && !conflictRef.current) {
        syncToCloudRef.current?.();
      } else {
        checkCloudForUpdatesRef.current?.({ silent: false });
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (pendingRef.current && !conflictRef.current) {
        setSyncState('local');
        setStatusText('Saved locally');
      }
    };

    const handleFocusOrVisibility = () => {
      if (document.visibilityState === 'hidden') return;
      if (!userId || !token || !navigator.onLine) return;
      if (pendingRef.current && !conflictRef.current) {
        syncToCloudRef.current?.();
      } else {
        checkCloudForUpdatesRef.current?.({ silent: true });
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocusOrVisibility);
    document.addEventListener('visibilitychange', handleFocusOrVisibility);

    const pollInterval = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        userId &&
        token &&
        !conflictRef.current
      ) {
        if (pendingRef.current) {
          syncToCloudRef.current?.();
        } else {
          checkCloudForUpdatesRef.current?.({ silent: true });
        }
      }
    }, CROSS_DEVICE_POLL_MS);

    const relativeTimeInterval = setInterval(() => {
      setTimeTick((tick) => tick + 1);
    }, 15_000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocusOrVisibility);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      clearInterval(pollInterval);
      clearInterval(relativeTimeInterval);
    };
  }, [userId, token]);

  // Capture PWA install prompt
  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      setInstallPrompt(null);
      showToast('StateSync Web installed on your device!');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [showToast]);

  // Flush exact UI state synchronously on tab close / pagehide / crash recovery
  useEffect(() => {
    if (!userId) return;

    const handleBeforeUnload = () => {
      const currentOp = opStateRef.current;
      const flushedOp = {
        ...currentOp,
        uiPosition: {
          ...currentOp.uiPosition,
          dashboardScrollTop: dashboardScrollRef.current?.scrollTop ?? currentOp.uiPosition?.dashboardScrollTop ?? 0,
          editorScrollTop: editorRef.current?.scrollTop ?? currentOp.uiPosition?.editorScrollTop ?? 0,
          editorSelectionStart:
            editorRef.current?.selectionStart ?? currentOp.uiPosition?.editorSelectionStart ?? 0,
          editorSelectionEnd:
            editorRef.current?.selectionEnd ?? currentOp.uiPosition?.editorSelectionEnd ?? 0,
        },
      };

      saveWorkspaceSyncLocalStorage(userId, {
        note: noteRef.current,
        operationalState: flushedOp,
        baseVersion: baseVersionRef.current,
        hasPendingChanges: pendingRef.current,
        localUpdatedAt: new Date().toISOString(),
        lastSyncedAt: lastSyncedAtRef.current,
        lastDevice: getDeviceLabel(),
        conflict: conflictRef.current,
      });
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [userId]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (uiPositionTimerRef.current) clearTimeout(uiPositionTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleFocusActiveContext = useCallback(() => {
    const mode = opStateRef.current.navigation?.activeMode;
    const pos = opStateRef.current.uiPosition || {};

    if (mode === 'notes' && editorRef.current) {
      editorRef.current.focus();
      editorRef.current.scrollTop = pos.editorScrollTop || 0;
      const len = editorRef.current.value.length;
      const start = Math.min(pos.editorSelectionStart || 0, len);
      const end = Math.min(pos.editorSelectionEnd || start, len);
      editorRef.current.setSelectionRange(start, end);
      editorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`Focused Notes editor at cursor ${start}:${end}.`);
      return;
    }

    if (dashboardScrollRef.current) {
      dashboardScrollRef.current.scrollTo({
        top: pos.dashboardScrollTop || 0,
        behavior: 'smooth',
      });
      const selectedEl = dashboardScrollRef.current.querySelector('.widget-card.is-selected');
      if (selectedEl) {
        selectedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      showToast(
        `Jumped to Stage ${opStateRef.current.workflow.stageIndex + 1} (${
          Math.round(pos.dashboardScrollTop || 0)
        }px scroll).`
      );
    }
  }, [showToast]);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const scheduleLocalAndCloudSave = useCallback(
    (nextNote, nextOpState) => {
      const now = new Date().toISOString();
      pendingRef.current = true;
      setHasPendingChanges(true);
      setSyncState('saving');
      setStatusText('Saving...');

      saveWorkspaceSyncLocalStorage(userId, {
        note: nextNote,
        operationalState: nextOpState,
        baseVersion: baseVersionRef.current,
        hasPendingChanges: true,
        localUpdatedAt: now,
        lastSyncedAt: lastSyncedAtRef.current,
        lastDevice: getDeviceLabel(),
        conflict: conflictRef.current,
      });

      persistOfflineState({
        nextNote,
        nextOpState,
        nextBaseVersion: baseVersionRef.current,
        pending: true,
        syncedAt: lastSyncedAtRef.current,
        nextConflict: conflictRef.current,
      }).then(() => {
        if (
          noteRef.current === nextNote &&
          isOperationalStateEqual(opStateRef.current, nextOpState) &&
          !isSyncingRef.current &&
          !conflictRef.current
        ) {
          setSyncState('local');
          setStatusText('Saved locally');
        }
      });

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        if (!conflictRef.current) {
          syncToCloud();
        }
      }, SYNC_DEBOUNCE_MS);
    },
    [userId, persistOfflineState, syncToCloud]
  );

  const handleUpdateOperationalState = useCallback(
    (updaterOrValue) => {
      const rawNext =
        typeof updaterOrValue === 'function'
          ? updaterOrValue(opStateRef.current)
          : updaterOrValue;
      const nextOpState = normalizeOperationalState(rawNext);
      opStateRef.current = nextOpState;
      setOperationalState(nextOpState);
      scheduleLocalAndCloudSave(noteRef.current, nextOpState);
    },
    [scheduleLocalAndCloudSave]
  );

  const handleUiPositionCapture = useCallback(
    (patch) => {
      const nextOpState = {
        ...opStateRef.current,
        uiPosition: {
          ...opStateRef.current.uiPosition,
          ...patch,
        },
      };
      opStateRef.current = nextOpState;
      setOperationalState(nextOpState);

      saveWorkspaceSyncLocalStorage(userId, {
        note: noteRef.current,
        operationalState: nextOpState,
        baseVersion: baseVersionRef.current,
        hasPendingChanges: pendingRef.current,
        localUpdatedAt: new Date().toISOString(),
        lastSyncedAt: lastSyncedAtRef.current,
        lastDevice: getDeviceLabel(),
        conflict: conflictRef.current,
      });

      if (uiPositionTimerRef.current) clearTimeout(uiPositionTimerRef.current);
      uiPositionTimerRef.current = setTimeout(() => {
        scheduleLocalAndCloudSave(noteRef.current, opStateRef.current);
      }, 450);
    },
    [userId, scheduleLocalAndCloudSave]
  );

  // Real-time local saving & debounced cloud synchronization
  const handleNoteChange = (e) => {
    const newNote = e.target.value;
    const nextOpState = {
      ...opStateRef.current,
      uiPosition: {
        ...opStateRef.current.uiPosition,
        editorSelectionStart: e.target.selectionStart ?? 0,
        editorSelectionEnd: e.target.selectionEnd ?? 0,
        editorScrollTop: e.target.scrollTop ?? 0,
      },
    };

    noteRef.current = newNote;
    opStateRef.current = nextOpState;

    setNote(newNote);
    setOperationalState(nextOpState);
    scheduleLocalAndCloudSave(newNote, nextOpState);
  };

  const handleResolveConflict = async (choice, mergedText = '', opMergeStrategy = 'smart') => {
    if (!conflict) return;
    setResolvingConflict(true);

    try {
      if (choice === 'cloud') {
        const chosenNote = conflict.cloudNote || '';
        const chosenOpState = normalizeOperationalState(
          conflict.cloudOperationalState || opStateRef.current
        );
        const chosenVersion = conflict.cloudVersion || 1;
        const now = new Date().toISOString();

        noteRef.current = chosenNote;
        opStateRef.current = chosenOpState;
        baseVersionRef.current = chosenVersion;
        pendingRef.current = false;
        conflictRef.current = null;
        lastSyncedAtRef.current = now;

        pendingPositionRestoreRef.current = true;
        setNote(chosenNote);
        setOperationalState(chosenOpState);
        setRestoredFromDevice(conflict.cloudDevice || 'Cloud');
        setCloudVersion(chosenVersion);
        setHasPendingChanges(false);
        setConflict(null);
        setConflictModalOpen(false);
        setLastSyncedAt(now);
        setSyncState('synced');
        setStatusText('All changes synced');

        await persistOfflineState({
          nextNote: chosenNote,
          nextOpState: chosenOpState,
          nextBaseVersion: chosenVersion,
          pending: false,
          syncedAt: now,
          nextConflict: null,
        });

        await loadVersionsFromServer();
        showToast('Cloud version applied.');
        return;
      }

      const nextContent = choice === 'merge' ? mergedText : conflict.localNote;
      let nextOpState;
      if (choice === 'merge') {
        if (opMergeStrategy === 'cloud') {
          nextOpState = normalizeOperationalState(
            conflict.cloudOperationalState || opStateRef.current
          );
        } else if (opMergeStrategy === 'local') {
          nextOpState = normalizeOperationalState(
            conflict.localOperationalState || opStateRef.current
          );
        } else {
          nextOpState = mergeOperationalStates(
            conflict.localOperationalState || opStateRef.current,
            conflict.cloudOperationalState || opStateRef.current
          );
        }
      } else {
        nextOpState = normalizeOperationalState(
          conflict.localOperationalState || opStateRef.current
        );
      }
      noteRef.current = nextContent;
      opStateRef.current = nextOpState;
      pendingPositionRestoreRef.current = true;
      setNote(nextContent);
      setOperationalState(nextOpState);

      const ok = await syncToCloud({
        forceOverwrite: true,
        saveSnapshot: true,
        noteOverride: nextContent,
        opStateOverride: nextOpState,
      });

      if (ok) {
        showToast(
          choice === 'merge'
            ? 'Merged version saved and synced to cloud.'
            : 'Local version kept and synced (previous cloud version backed up in history).'
        );
      }
    } finally {
      setResolvingConflict(false);
    }
  };

  const handleSaveSnapshot = async () => {
    if (!userId || !token) return;

    if (!navigator.onLine) {
      showToast('Offline — changes are saved locally and will sync when internet returns.');
      return;
    }

    if (conflictRef.current) {
      setConflictModalOpen(true);
      return;
    }

    setSavingSnapshot(true);
    try {
      const data = await apiRequest('/workspace/versions', {
        method: 'POST',
        token,
        body: {
          note: noteRef.current,
          operationalState: opStateRef.current,
          device: getDeviceLabel(),
        },
      });

      const updatedVersions = data.versions || [];
      setVersions(updatedVersions);
      await saveVersionsOffline(userId, updatedVersions);

      if (data.workspace) {
        baseVersionRef.current = data.workspace.version;
        pendingRef.current = false;
        lastSyncedAtRef.current = data.workspace.lastSyncedAt;
        setCloudVersion(data.workspace.version);
        setLastSyncedAt(data.workspace.lastSyncedAt);
        setHasPendingChanges(false);
        setSyncState('synced');
        setStatusText('All changes synced');

        await persistOfflineState({
          nextNote: noteRef.current,
          nextOpState: opStateRef.current,
          nextBaseVersion: data.workspace.version,
          pending: false,
          syncedAt: data.workspace.lastSyncedAt,
          nextConflict: null,
        });
      }

      showToast('Snapshot saved to Version History.');
    } catch (error) {
      if (error.isAuthError) {
        handleAuthExpired();
      } else {
        showToast(error.message || 'Could not save snapshot.');
      }
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleRestoreVersion = async (entry) => {
    if (!entry) return;
    setRestoringId(entry.id);

    try {
      if (!navigator.onLine) {
        const restoredText = entry.note || '';
        const restoredOpState = entry.operationalState
          ? normalizeOperationalState(entry.operationalState)
          : opStateRef.current;
        noteRef.current = restoredText;
        opStateRef.current = restoredOpState;
        pendingRef.current = true;
        pendingPositionRestoreRef.current = true;
        setNote(restoredText);
        setOperationalState(restoredOpState);
        setHasPendingChanges(true);
        setSyncState('local');
        setStatusText('Saved locally');

        await persistOfflineState({
          nextNote: restoredText,
          nextOpState: restoredOpState,
          nextBaseVersion: baseVersionRef.current,
          pending: true,
          syncedAt: lastSyncedAt,
          nextConflict: null,
        });

        showToast(`Restored v${entry.version} locally. Will sync to cloud when online.`);
        return;
      }

      const data = await apiRequest(`/workspace/versions/${entry.id}/restore`, {
        method: 'POST',
        token,
        body: { device: getDeviceLabel() },
      });

      const restoredNote = data.note || '';
      const restoredOpState = data.operationalState
        ? normalizeOperationalState(data.operationalState)
        : opStateRef.current;
      const nextVersion = data.version || 1;
      const syncedAt = data.lastSyncedAt || new Date().toISOString();

      noteRef.current = restoredNote;
      opStateRef.current = restoredOpState;
      baseVersionRef.current = nextVersion;
      pendingRef.current = false;
      conflictRef.current = null;
      lastSyncedAtRef.current = syncedAt;

      pendingPositionRestoreRef.current = true;
      setNote(restoredNote);
      setOperationalState(restoredOpState);
      setCloudVersion(nextVersion);
      setLastSyncedAt(syncedAt);
      setHasPendingChanges(false);
      setConflict(null);
      setConflictModalOpen(false);
      setSyncState('synced');
      setStatusText('All changes synced');

      if (data.versions) {
        setVersions(data.versions);
        await saveVersionsOffline(userId, data.versions);
      }

      await persistOfflineState({
        nextNote: restoredNote,
        nextOpState: restoredOpState,
        nextBaseVersion: nextVersion,
        pending: false,
        syncedAt,
        nextConflict: null,
      });

      showToast(`Restored version v${entry.version} (full working state reconstructed).`);
    } catch (error) {
      if (error.isAuthError) {
        handleAuthExpired();
      } else {
        showToast(error.message || 'Could not restore version.');
      }
    } finally {
      setRestoringId(null);
    }
  };

  const stats = useMemo(() => {
    const trimmed = note.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const lines = note ? note.split(/\r\n|\r|\n/).length : 0;
    return { chars: note.length, words, lines };
  }, [note]);

  if (!user || !token) {
    return (
      <Auth
        expiredMessage={expiredMessage}
        onLogin={(loggedUser, loggedToken) => {
          setExpiredMessage('');
          setUser(loggedUser);
          setToken(loggedToken);
        }}
      />
    );
  }

  return (
    <div className="app">
      <Navbar
        user={user}
        isOnline={isOnline}
        syncState={syncState}
        statusText={statusText}
        canInstall={Boolean(installPrompt)}
        onInstallApp={handleInstallApp}
        onLogout={handleLogout}
      />

      <main className="main">
        <section className="welcome-bar">
          <div>
            <p className="tagline">YOUR WORK, ALWAYS IN SYNC</p>
            <h1>Welcome back, {user.name}.</h1>
            <p className="welcome-subtitle">
              Your workspace resumes automatically across refreshes, offline edits, and devices.
            </p>
          </div>

          <div className="sync-summary-cards">
            <div className="summary-chip" title={formatExactTime(lastSyncedAt)}>
              <span className="summary-label">Last Synced</span>
              <span className="summary-value">
                {lastSyncedAt ? formatRelativeTime(lastSyncedAt) : 'Not synced yet'}
              </span>
            </div>

            <div className="summary-chip">
              <span className="summary-label">Cloud Revision</span>
              <span className="summary-value">
                {cloudVersion ? `v${cloudVersion}` : 'Local Draft'}
              </span>
            </div>

            <div className="summary-chip">
              <span className="summary-label">Pending Sync</span>
              <span className="summary-value">
                {hasPendingChanges ? 'Waiting to upload' : 'Up to date'}
              </span>
            </div>
          </div>
        </section>

        {showResumeBanner && loaded && (
          <StateReconstructionBanner
            operationalState={operationalState}
            note={note}
            lastDevice={restoredFromDevice}
            lastSyncedAt={lastSyncedAt}
            hasPendingChanges={hasPendingChanges}
            isOnline={isOnline}
            restoredFromDevice={restoredFromDevice}
            onToggleInspector={() =>
              handleUpdateOperationalState((prev) => ({
                ...prev,
                navigation: {
                  ...prev.navigation,
                  inspectorOpen: !prev.navigation?.inspectorOpen,
                },
              }))
            }
            onFocusActiveContext={handleFocusActiveContext}
            onDismissBanner={() => setShowResumeBanner(false)}
          />
        )}

        {conflict && (
          <div className="conflict-banner" role="alert">
            <div>
              <strong>Sync conflict requires your decision</strong>
              <span>
                Local unsynchronized edits differ from Cloud v{conflict.cloudVersion} ({conflict.cloudDevice}).
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setConflictModalOpen(true)}
            >
              Resolve Conflict
            </button>
          </div>
        )}

        {toast && (
          <div className="toast-banner" role="status">
            <span>{toast}</span>
            <button type="button" className="btn-link" onClick={() => setToast('')}>
              Dismiss
            </button>
          </div>
        )}

        <div className="dashboard-grid">
          <section className="workspace-card">
            <div className="workspace-header">
              <div className="workspace-title-group">
                <h2>Operational Workspace</h2>
                <span className="autosave-badge">Auto-save active</span>
              </div>

              <div className="workspace-toolbar">
                <div className="mode-tabs" role="tablist" aria-label="Workspace view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={operationalState.navigation?.activeMode !== 'notes'}
                    className={`mode-tab ${
                      operationalState.navigation?.activeMode !== 'notes' ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      handleUpdateOperationalState((prev) => ({
                        ...prev,
                        navigation: { ...prev.navigation, activeMode: 'dashboard' },
                      }))
                    }
                  >
                    Dashboard Designer
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={operationalState.navigation?.activeMode === 'notes'}
                    className={`mode-tab ${
                      operationalState.navigation?.activeMode === 'notes' ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      handleUpdateOperationalState((prev) => ({
                        ...prev,
                        navigation: { ...prev.navigation, activeMode: 'notes' },
                      }))
                    }
                  >
                    Notes & Specs
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-outline-blue btn-sm"
                  onClick={() =>
                    hasPendingChanges
                      ? syncToCloud()
                      : checkCloudForUpdates({ silent: false })
                  }
                  disabled={!isOnline || syncState === 'syncing'}
                >
                  {syncState === 'syncing' ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>
            </div>

            {operationalState.navigation?.activeMode !== 'notes' ? (
              <DashboardDesigner
                operationalState={operationalState}
                isOnline={isOnline}
                disabled={!loaded}
                scrollContainerRef={dashboardScrollRef}
                onDashboardScroll={(e) =>
                  handleUiPositionCapture({ dashboardScrollTop: e.currentTarget.scrollTop })
                }
                onUpdateState={handleUpdateOperationalState}
                onNotify={showToast}
              />
            ) : (
              <textarea
                ref={editorRef}
                className="workspace-editor"
                value={note}
                onChange={handleNoteChange}
                onSelect={(e) =>
                  handleUiPositionCapture({
                    editorSelectionStart: e.currentTarget.selectionStart ?? 0,
                    editorSelectionEnd: e.currentTarget.selectionEnd ?? 0,
                  })
                }
                onScroll={(e) =>
                  handleUiPositionCapture({ editorScrollTop: e.currentTarget.scrollTop })
                }
                placeholder="Write design specs, incident notes, or workflow documentation... Cursor, scroll position, and unsaved text are preserved across crashes and devices."
                disabled={!loaded}
                aria-label="Workspace editor"
              />
            )}

            <div className="workspace-footer">
              <div className="editor-stats">
                <span>
                  <strong>{operationalState.widgets.length}</strong> widgets
                </span>
                <span>
                  <strong>Stage {operationalState.workflow.stageIndex + 1}/4</strong>
                </span>
                <span>
                  <strong>{stats.words}</strong> note words
                </span>
                <span>
                  <strong>{stats.chars}</strong> chars
                </span>
              </div>

              <span className="storage-badge">
                {isOnline
                  ? 'IndexedDB + LocalStorage + MongoDB Full State Sync'
                  : 'Offline Mode · Full State Protected Locally'}
              </span>
            </div>
          </section>

          <VersionHistory
            versions={versions}
            currentNote={note}
            currentOperationalState={operationalState}
            isOnline={isOnline}
            loading={versionsLoading}
            restoringId={restoringId}
            savingSnapshot={savingSnapshot}
            onSaveSnapshot={handleSaveSnapshot}
            onRestoreVersion={handleRestoreVersion}
            onRefresh={loadVersionsFromServer}
          />
        </div>
      </main>

      <footer className="footer">
        StateSync Web — Pick up exactly where you left off, online or offline.
      </footer>

      {conflictModalOpen && conflict && (
        <ConflictModal
          conflict={conflict}
          resolving={resolvingConflict}
          onResolve={handleResolveConflict}
          onDismiss={() => setConflictModalOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
