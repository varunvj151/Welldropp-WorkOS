import { setSessionOwner, session } from '../services/session';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { apiRequest, setSessionExpiredListener } from '../services/api';
import {
  clearTokens,
  getAccessToken,
  saveTokens,
} from '../services/authStorage';
import {
  registerForPushNotificationsAsync,
  resolveNotificationRoute,
} from '../services/notifications';
import { connectSocket, disconnectSocket } from '../services/socket';
import { NotificationItem, UserProfile } from '../types/domain';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  unreadCount: number;
  refreshUser: () => Promise<UserProfile | null>;
  refreshUnreadCount: () => Promise<void>;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  login: (identifier: string, password: string) => Promise<UserProfile>;
  completePasswordChange: (currentPassword: string, newPassword: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const { showToast, clearToasts } = useToast();

  const refreshUnreadCount = useCallback(async () => {
    try {
      const data = await apiRequest<{ unreadCount: number }>('/notifications?limit=1');
      setUnreadCount(data.unreadCount || 0);
      await Notifications.setBadgeCountAsync(data.unreadCount || 0).catch(() => {});
    } catch {
      // Ignore offline errors
    }
  }, []);

  const attachRealtime = useCallback(
    async (profile: UserProfile) => {
      const owner = session();
      if (profile.mustChangePassword || profile.id !== owner.userId) return;
      const sock = await connectSocket();
      if (sock && session() === owner) {
        sock.on(
          'notification:new',
          (payload: { notification: NotificationItem; unreadCount: number }) => {
            if (session() !== owner) return;
            if (typeof payload.unreadCount === 'number') {
              setUnreadCount(payload.unreadCount);
              Notifications.setBadgeCountAsync(payload.unreadCount).catch(() => {});
            }
            const n = payload.notification;
            if (n) {
              const target = resolveNotificationRoute(n.data, profile.role);
              const t = (n.type || '').toUpperCase();
              const tone =
                t === 'TASK_APPROVED' || t === 'POINTS_AWARDED'
                  ? 'success'
                  : t === 'TASK_BLOCKER' || t === 'TASK_OVERDUE' || t === 'TASK_REJECTED'
                    ? 'danger'
                    : t === 'TASK_REVISION_REQUIRED' || t === 'DEADLINE_APPROACHING'
                      ? 'warning'
                      : 'info';
              const urgent =
                t === 'TASK_BLOCKER' ||
                t === 'TASK_OVERDUE' ||
                t === 'TASK_REJECTED' ||
                t === 'TASK_REVISION_REQUIRED';
              showToast({
                title: n.title,
                body: n.body,
                tone,
                urgentPopup: urgent,
                onPress: target ? () => { if (owner === session()) router.push(target as never); } : undefined,
              });
            }
          }
        );
      }
    },
    [showToast]
  );

  const setupRealtimeAndPush = useCallback((profile: UserProfile) => {
    disconnectSocket();
    setSessionOwner(profile.mustChangePassword ? '' : profile.id);
    if (profile.mustChangePassword) return;
    // A permission prompt or an unavailable push provider must not block login.
    void attachRealtime(profile).catch(() => {});
    void refreshUnreadCount();
    void registerForPushNotificationsAsync().catch(() => {});
  }, [attachRealtime, refreshUnreadCount]);

  useEffect(() => {
    if (!user || user.mustChangePassword || !Notifications.addPushTokenListener) return;
    const sub = Notifications.addPushTokenListener(token => {
      if (typeof token.data === 'string') void registerForPushNotificationsAsync(token.data);
    });
    return () => sub.remove();
  }, [user]);

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const profile = await apiRequest<UserProfile>('/auth/me');
      setUser(profile);
      return profile;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (loading || !user || user.mustChangePassword) return;
    const owner = session();
    let previous = AppState.currentState;
    const listener = AppState.addEventListener('change', next => {
      const resumed = previous !== 'active' && next === 'active';
      previous = next;
      if (!resumed || owner !== session()) return;
      // A suspended Android socket can still appear open after the network changes.
      disconnectSocket();
      void attachRealtime(user).catch(() => {});
      void refreshUser();
      void refreshUnreadCount();
    });
    return () => listener.remove();
  }, [user, loading, attachRealtime, refreshUser, refreshUnreadCount]);

  useEffect(() => {
    setSessionExpiredListener(() => {
      setSessionOwner();
      clearToasts();
      disconnectSocket();
      setUser(null);
      setUnreadCount(0);
      router.replace('/(auth)/login');
    });

    (async () => {
      try {
        const token = await getAccessToken();
        if (token) {
          const profile = await apiRequest<UserProfile>('/auth/me');
          setUser(profile);
          await setupRealtimeAndPush(profile);
        }
      } catch {
        // The request layer clears credentials only after a definitive session denial.
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();

    return () => {
      disconnectSocket();
    };
  }, [setupRealtimeAndPush, clearToasts]);

  const login = useCallback(
    async (identifier: string, password: string): Promise<UserProfile> => {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
      }>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: { identifier: identifier.trim(), password, deviceLabel: 'Android WorkOS' },
      });
      setSessionOwner();
      await saveTokens(res.accessToken, res.refreshToken);
      setUser(res.user);
      if (!res.user.mustChangePassword) {
        await setupRealtimeAndPush(res.user);
      }
      return res.user;
    },
    [setupRealtimeAndPush]
  );

  const completePasswordChange = useCallback(
    async (currentPassword: string, newPassword: string): Promise<UserProfile> => {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
      }>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setSessionOwner();
      await saveTokens(res.accessToken, res.refreshToken);
      setUser(res.user);
      await setupRealtimeAndPush(res.user);
      return res.user;
    },
    [setupRealtimeAndPush]
  );

  const logout = useCallback(async () => {
    clearToasts();
    setSessionOwner();
    const departing = session();
    disconnectSocket();
    try {
      await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    } finally {
      if (departing === session()) {
        disconnectSocket();
        await clearTokens();
        setUser(null);
        setUnreadCount(0);
        await Notifications.setBadgeCountAsync(0).catch(() => {});
        if (departing === session()) router.replace('/(auth)/login');
      }
    }
  }, [clearToasts]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        unreadCount,
        refreshUser,
        refreshUnreadCount,
        setUnreadCount,
        login,
        completePasswordChange,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
