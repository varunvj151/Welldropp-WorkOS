import { screenAccess } from '../src/services/session';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { resolveNotificationRoute } from '../src/services/notifications';
import { AuthProvider, useAuth } from '../src/store/AuthContext';
import { NetworkProvider } from '../src/store/NetworkContext';
import { ToastProvider } from '../src/store/ToastContext';
import { ThemeProvider, useTheme } from '../src/theme/ThemeContext';

/**
 * Handles Android notification tap routing for background & terminated (cold-start) launches.
 */
const NotificationNavigationBridge: React.FC = () => {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (Platform.OS === 'web' || loading || !user || user.mustChangePassword) return;
    let current = true;

    // Cold-start launch from terminated app notification tap
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!current) return;
        const data = response?.notification?.request?.content?.data as
          | Record<string, unknown>
          | undefined;
        if (data) {
          void Notifications.clearLastNotificationResponseAsync().catch(() => {});
          if (data.recipientId && data.recipientId !== user.id) return;
          const route = resolveNotificationRoute(data, user.role);
          if (route) router.push(route as never);
        }
      })
      .catch(() => {});

    // Background/foreground notification tap
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      if (data?.recipientId && data.recipientId !== user.id) return;
      const route = resolveNotificationRoute(data, user.role);
      if (route) router.push(route as never);
    });

    return () => { current = false; sub.remove(); };
  }, [loading, user]);

  return null;
};

const RootNavigator: React.FC = () => {
  const { isDark, palette } = useTheme();
  const { user, loading } = useAuth();
  const access = screenAccess(loading, user);
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <NotificationNavigationBridge />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background },
          animation: 'fade_from_bottom',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Protected guard={access.admin}>
          <Stack.Screen name="(admin)" />
        </Stack.Protected>
        <Stack.Protected guard={access.worker}>
          <Stack.Screen name="(worker)" />
        </Stack.Protected>
        <Stack.Protected guard={access.shared}>
          <Stack.Screen name="task/[id]" />
          <Stack.Screen name="project/[id]" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="leaderboard-view" />
        </Stack.Protected>
      </Stack>
    </>
  );
};

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <NetworkProvider>
                <RootNavigator />
              </NetworkProvider>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
