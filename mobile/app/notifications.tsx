import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassPillButton } from '../src/components/glass/GlassComponents';
import { Badge, BadgeTone, Card, EmptyState } from '../src/components/ui/CoreUI';
import { apiRequest } from '../src/services/api';
import { resolveNotificationRoute } from '../src/services/notifications';
import { useSocketEvents } from '../src/services/socket';
import { useAuth } from '../src/store/AuthContext';
import { Spacing, Typography } from '../src/theme/tokens';
import { useTheme } from '../src/theme/ThemeContext';
import { NotificationItem } from '../src/types/domain';
import { formatRelativeTime } from '../src/utils/format';

interface NotifVisual {
  icon: keyof typeof Ionicons.glyphMap;
  tone: BadgeTone;
  badgeLabel?: string;
}

function getNotificationVisual(item: NotificationItem): NotifVisual {
  const type = (item.type || '').toUpperCase();
  switch (type) {
    case 'TASK_APPROVED':
      return { icon: 'checkmark-circle', tone: 'success', badgeLabel: 'Approved' };
    case 'POINTS_AWARDED':
      return { icon: 'trophy', tone: 'success', badgeLabel: 'Points' };
    case 'TASK_SUBMITTED':
      return { icon: 'cloud-done', tone: 'primary', badgeLabel: 'Review' };
    case 'TASK_ASSIGNED':
      return { icon: 'clipboard', tone: 'primary' };
    case 'TASK_REASSIGNED':
      return { icon: 'swap-horizontal', tone: 'primary' };
    case 'PROJECT_UPDATE':
      return { icon: 'briefcase', tone: 'primary' };
    case 'ANNOUNCEMENT':
      return { icon: 'megaphone', tone: 'secondary' };
    case 'MENTION':
      return { icon: 'chatbubble-ellipses', tone: 'secondary' };
    case 'EXTENSION_REQUESTED':
    case 'EXTENSION_DECISION':
      return { icon: 'calendar', tone: 'warning' };
    case 'DEADLINE_APPROACHING':
      return { icon: 'time', tone: 'warning', badgeLabel: 'Due Soon' };
    case 'TASK_REVISION_REQUIRED':
      return { icon: 'refresh-circle', tone: 'warning', badgeLabel: 'Revision' };
    case 'TASK_BLOCKER':
      return { icon: 'warning', tone: 'danger', badgeLabel: 'Blocker' };
    case 'TASK_OVERDUE':
      return { icon: 'alert-circle', tone: 'danger', badgeLabel: 'Overdue' };
    case 'TASK_REJECTED':
      return { icon: 'close-circle', tone: 'danger', badgeLabel: 'Rejected' };
    default:
      return {
        icon: item.priority === 'HIGH' ? 'sparkles' : 'notifications',
        tone: item.priority === 'HIGH' ? 'primary' : 'secondary',
      };
  }
}

export default function NotificationsScreen() {
  const { palette } = useTheme();
  const { user, setUnreadCount } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [fcmStatus, setFcmStatus] = useState<{ fcmConfigured: boolean; activeDevices: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      const [list, status] = await Promise.all([
        apiRequest<{ items: NotificationItem[]; unreadCount: number }>('/notifications?limit=60'),
        apiRequest<{ fcmConfigured: boolean; activeDevices: number }>('/notifications/status'),
      ]);
      setItems(list.items || []);
      setUnreadCount(list.unreadCount || 0);
      setFcmStatus(status);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [setUnreadCount]);

  useEffect(() => {
    void load();
  }, [load]);

  useSocketEvents(['notification:new'], () => {
    void load(true);
  });

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace((user?.role === 'ADMIN' ? '/(admin)/dashboard' : '/(worker)/home') as never);
  };

  const markAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const openNotification = async (item: NotificationItem) => {
    const nid = item._id || item.id;
    if (nid && !item.read) {
      await apiRequest(`/notifications/${nid}/read`, { method: 'PATCH' }).catch(() => {});
      setItems((prev) => prev.map((x) => ((x._id || x.id) === nid ? { ...x, read: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    const route = resolveNotificationRoute(item.data, user?.role || 'WORKER');
    if (route && route !== '/notifications') router.push(route as never);
  };

  const toneColors = (tone: BadgeTone) => {
    switch (tone) {
      case 'success':
        return { bg: palette.successSoft, fg: palette.success };
      case 'danger':
        return { bg: palette.dangerSoft, fg: palette.danger };
      case 'warning':
        return { bg: palette.warningSoft, fg: palette.warning };
      case 'primary':
        return { bg: palette.primarySoft, fg: palette.primary };
      default:
        return { bg: palette.secondarySoft, fg: palette.secondary };
    }
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Notifications"
        subtitle={
          fcmStatus
            ? fcmStatus.fcmConfigured
              ? `FCM Push Active • ${fcmStatus.activeDevices} device(s)`
              : 'In-app / Socket active (FCM credentials pending)'
            : 'Real-time updates'
        }
        showBack
        onBack={handleBack}
        rightAction={<GlassPillButton icon="checkmark-done-outline" label="Mark all read" onPress={() => void markAllRead()} />}
      />

      {loading && items.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item._id || item.id || String(item.createdAt)}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
          ListEmptyComponent={
            <EmptyState
              icon="notifications-off-outline"
              title="No notifications yet"
              message="Task updates, approvals, reminders, and announcements appear here."
            />
          }
          renderItem={({ item }) => {
            const vis = getNotificationVisual(item);
            const tc = toneColors(vis.tone);
            return (
              <Card
                padding={Spacing.md}
                style={{
                  marginBottom: Spacing.xs,
                  borderColor: item.read ? palette.border : tc.fg,
                  backgroundColor: item.read ? palette.surface : palette.primarySoft,
                }}
                onPress={() => void openNotification(item)}
              >
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                  <View style={[styles.iconWrap, { backgroundColor: tc.bg }]}>
                    <Ionicons name={vis.icon} size={20} color={tc.fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Text style={[Typography.bodySemi, { color: palette.textPrimary, flex: 1 }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                        {formatRelativeTime(item.createdAt)}
                      </Text>
                    </View>
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 3 }]}>
                      {item.body}
                    </Text>
                    {vis.badgeLabel ? (
                      <View style={{ marginTop: 6 }}>
                        <Badge label={vis.badgeLabel} tone={vis.tone} />
                      </View>
                    ) : null}
                  </View>
                </View>
              </Card>
            );
          }}
        />
      )}
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  iconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
