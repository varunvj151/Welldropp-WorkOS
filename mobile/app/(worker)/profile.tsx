import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassSurface } from '../../src/components/glass/GlassComponents';
import { Avatar, Badge, Button, Card, SectionHeader } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useAuth } from '../../src/store/AuthContext';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { NotificationPrefs } from '../../src/types/domain';

export default function WorkerProfileScreen() {
  const { palette, isDark, toggleTheme } = useTheme();
  const { user, unreadCount, logout, refreshUser } = useAuth();
  const { showSuccess, showError } = useToast();

  const [prefs, setPrefs] = useState<NotificationPrefs>(
    user?.notificationPrefs || {
      pushEnabled: true,
      tasks: true,
      deadlines: true,
      approvals: true,
      announcements: true,
      soundEnabled: true,
    }
  );

  useEffect(() => {
    if (user?.notificationPrefs) setPrefs(user.notificationPrefs);
  }, [user]);

  const updatePref = async (key: keyof NotificationPrefs, value: boolean) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    try {
      await apiRequest('/notifications/preferences', {
        method: 'PATCH',
        body: { [key]: value },
      });
      await refreshUser();
      showSuccess('Preference saved');
    } catch (err) {
      setPrefs(prefs);
      showError('Update failed', err instanceof Error ? err.message : 'Unable to save preference');
    }
  };

  const rows: { key: keyof NotificationPrefs; label: string; desc: string }[] = [
    { key: 'pushEnabled', label: 'Push Notifications', desc: 'Receive device alerts via FCM' },
    { key: 'tasks', label: 'Task Assignments', desc: 'New assignments & reassignments' },
    { key: 'deadlines', label: 'Deadline Reminders', desc: 'Due soon & overdue alerts' },
    { key: 'approvals', label: 'Approvals & Scores', desc: 'Reviews, revisions & points' },
    { key: 'announcements', label: 'Announcements', desc: 'Company broadcast messages' },
    { key: 'soundEnabled', label: 'Notification Sound', desc: 'Play alert tone when permitted' },
  ];

  return (
    <AmbientBackdrop>
      <GlassHeader title="Profile & Security" subtitle={user?.empId || ''} />
      <ScrollView contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 112 }}>
        <GlassSurface strong borderRadius={Radii.xl} style={{ marginBottom: Spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar name={user?.fullName || 'WD'} size={62} />
            <View style={{ flex: 1 }}>
              <Text style={[Typography.title, { color: palette.textPrimary }]}>{user?.fullName}</Text>
              <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                {user?.designation} • {user?.empId}
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                <Badge label={user?.role || 'WORKER'} tone="primary" />
                <Badge label={`${user?.totalPoints || 0} pts`} tone="success" />
              </View>
            </View>
          </View>
        </GlassSurface>

        <SectionHeader title="Quick Access" />
        <Card padding={0} style={{ marginBottom: Spacing.lg, overflow: 'hidden' }}>
          <Pressable style={styles.linkRow} onPress={() => router.push('/notifications')}>
            <Ionicons name="notifications-outline" size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>
              Notifications Inbox
            </Text>
            {unreadCount > 0 ? <Badge label={`${unreadCount} new`} tone="danger" /> : null}
            <Ionicons name="chevron-forward" size={18} color={palette.textTertiary} />
          </Pressable>
          <View style={[styles.divider, { backgroundColor: palette.borderSubtle }]} />
          <Pressable style={styles.linkRow} onPress={() => router.push('/(auth)/change-password')}>
            <Ionicons name="key-outline" size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>
              Change Password
            </Text>
            <Ionicons name="chevron-forward" size={18} color={palette.textTertiary} />
          </Pressable>
          <View style={[styles.divider, { backgroundColor: palette.borderSubtle }]} />
          <View style={styles.linkRow}>
            <Ionicons name={isDark ? 'moon-outline' : 'sunny-outline'} size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>
              Dark Mode
            </Text>
            <Switch value={isDark} onValueChange={() => void toggleTheme()} />
          </View>
        </Card>

        <SectionHeader title="Notification Settings" />
        <Card padding={Spacing.md} style={{ marginBottom: Spacing.lg }}>
          {rows.map((row, idx) => (
            <React.Fragment key={row.key}>
              <View style={styles.prefRow}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>{row.label}</Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>{row.desc}</Text>
                </View>
                <Switch
                  value={Boolean(prefs[row.key])}
                  onValueChange={(val) => void updatePref(row.key, val)}
                  trackColor={{ true: palette.primary, false: palette.surfaceMuted }}
                />
              </View>
              {idx < rows.length - 1 ? (
                <View style={[styles.divider, { backgroundColor: palette.borderSubtle, marginVertical: 6 }]} />
              ) : null}
            </React.Fragment>
          ))}
        </Card>

        <Button
          title="Sign Out"
          variant="danger"
          icon="log-out-outline"
          fullWidth
          onPress={() => void logout()}
        />
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
});
