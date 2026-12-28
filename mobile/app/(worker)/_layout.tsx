import { Redirect, router, Tabs, usePathname } from 'expo-router';
import React, { useEffect } from 'react';
import { Alert, BackHandler, Platform } from 'react-native';
import { GlassTabBar, TabBarItem } from '../../src/components/glass/GlassComponents';
import { useAuth } from '../../src/store/AuthContext';

const WORKER_TABS: TabBarItem[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'tasks', label: 'Tasks', icon: 'checkbox-outline', activeIcon: 'checkbox' },
  { key: 'projects', label: 'Projects', icon: 'folder-outline', activeIcon: 'folder' },
  { key: 'performance', label: 'Pulse', icon: 'trophy-outline', activeIcon: 'trophy' },
  { key: 'profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
];

export default function WorkerLayout() {
  const pathname = usePathname();
  const { user, loading, unreadCount } = useAuth();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) return false;
      const isHome = pathname.includes('/home') || pathname === '/';
      if (!isHome) {
        router.replace('/(worker)/home' as never);
        return true;
      }
      Alert.alert('Exit WellDropp WorkOS', 'Are you sure you want to close the app?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Exit', style: 'destructive', onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    });
    return () => sub.remove();
  }, [pathname]);

  if (!loading && !user) return <Redirect href="/(auth)/login" />;

  const activeKey =
    WORKER_TABS.find((t) => pathname.includes(`/worker)/${t.key}`) || pathname.endsWith(`/${t.key}`))?.key ||
    'home';

  const tabsWithBadge = WORKER_TABS.map((t) =>
    t.key === 'profile' ? { ...t, badge: unreadCount } : t
  );

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={() => (
        <GlassTabBar
          items={tabsWithBadge}
          activeKey={activeKey}
          onSelect={(key) => router.replace(`/(worker)/${key}` as never)}
        />
      )}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="projects" />
      <Tabs.Screen name="performance" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
