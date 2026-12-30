import { useAuth } from './AuthContext';
import NetInfo from '@react-native-community/netinfo';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { flushOfflineQueue, getOfflineQueue } from '../services/offlineQueue';

interface NetworkContextValue {
  isConnected: boolean;
  pendingSyncCount: number;
  isSyncing: boolean;
  refreshQueueCount: () => Promise<void>;
  triggerSync: () => Promise<{ synced: number; failed: number }>;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

export const NetworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const owner = !loading && !user?.mustChangePassword ? user?.id : undefined;
  const [isConnected, setIsConnected] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshQueueCount = useCallback(async () => {
    const q = await getOfflineQueue();
    setPendingSyncCount(q.length);
  }, []);

  const triggerSync = useCallback(async () => {
    setIsSyncing(true);
    try {
      const result = await flushOfflineQueue();
      setPendingSyncCount(result.remaining.length);
      return { synced: result.synced, failed: result.failed };
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    setPendingSyncCount(0);
    refreshQueueCount().catch(() => {});
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsConnected(online);
      if (online && owner) {
        flushOfflineQueue()
          .then((res) => { if (live) setPendingSyncCount(res.remaining.length); })
          .catch(() => {});
      }
    });
    return () => { live = false; unsub(); };
  }, [refreshQueueCount, owner]);

  return (
    <NetworkContext.Provider key={owner || user?.id || "anonymous"}
      value={{ isConnected, pendingSyncCount, isSyncing, refreshQueueCount, triggerSync }}
    >
      {children}
    </NetworkContext.Provider>
  );
};

export function useNetwork(): NetworkContextValue {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error('useNetwork must be used inside NetworkProvider');
  return ctx;
}
