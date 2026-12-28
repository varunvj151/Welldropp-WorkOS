import { Redirect, router, Tabs, usePathname } from 'expo-router';
import React, { useEffect } from 'react';
import { Alert, BackHandler, Platform } from 'react-native';
import { GlassTabBar, TabBarItem } from '../../src/components/glass/GlassComponents';
import { useAuth } from '../../src/store/AuthContext';

const ADMIN_TABS: TabBarItem[] = [
  { key: 'dashboard', label: 'Overview', icon: 'grid-outline', activeIcon: 'grid' },
  { key: 'workforce', label: 'People', icon: 'people-outline', activeIcon: 'people' },
  { key: 'tasks', label: 'TaskFlow', icon: 'layers-outline', activeIcon: 'layers' },
  { key: 'projects', label: 'Projects', icon: 'briefcase-outline', activeIcon: 'briefcase' },
  { key: 'more', label: 'More', icon: 'apps-outline', activeIcon: 'apps' },
];

export default function AdminLayout() {
  const pathname = usePathname();
  const { user, loading, unreadCount } = useAuth();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) return false;
      const isRoot = pathname.includes('/dashboard');
      if (!isRoot) {
        router.replace('/(admin)/dashboard' as never);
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
  if (!loading && user && user.role !== 'ADMIN') return <Redirect href="/(worker)/home" />;

  const activeKey =
    ADMIN_TABS.find((t) => pathname.includes(`/${t.key}`))?.key ||
    (pathname.includes('/dashboard') ? 'dashboard' : 'more');

  const tabs = ADMIN_TABS.map((t) => (t.key === 'more' ? { ...t, badge: unreadCount } : t));

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={() => (
        <GlassTabBar
          items={tabs}
          activeKey={activeKey}
          onSelect={(key) => router.replace(`/(admin)/${key}` as never)}
        />
      )}
    >
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="workforce" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="projects" />
      <Tabs.Screen name="more" />
      <Tabs.Screen name="performance" options={{ href: null }} />
      <Tabs.Screen name="analytics" options={{ href: null }} />
      <Tabs.Screen name="research" options={{ href: null }} />
      <Tabs.Screen name="visionlab" options={{ href: null }} />
      <Tabs.Screen name="announcements" options={{ href: null }} />
      <Tabs.Screen name="audit" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
