import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, GlassSurface } from '../../src/components/glass/GlassComponents';
import { Avatar, Badge } from '../../src/components/ui/CoreUI';
import { useAuth } from '../../src/store/AuthContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';

interface MenuItem {
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  route: string;
  color: string;
  badge?: number;
}

export default function AdminMoreScreen() {
  const { palette, isDark } = useTheme();
  const { user, unreadCount } = useAuth();
  const insets = useSafeAreaInsets();

  const sections: { title: string; items: MenuItem[] }[] = [
    {
      title: 'PERFORMANCE & INSIGHTS',
      items: [
        { label: 'Performance Pulse', desc: 'Score ledger, rules & manual adjustments', icon: 'pulse-outline', route: '/(admin)/performance', color: '#26A269' },
        { label: 'Leaderboards', desc: 'Daily to all-time rankings by category', icon: 'trophy-outline', route: '/leaderboard-view', color: '#E5A33C' },
        { label: 'Analytics & CSV Export', desc: 'Team reports, overdue alerts & exports', icon: 'bar-chart-outline', route: '/(admin)/analytics', color: '#5678E8' },
      ],
    },
    {
      title: 'R&D & VISION LABS',
      items: [
        { label: 'Research Lab', desc: 'Hypotheses, experiments & findings', icon: 'flask-outline', route: '/(admin)/research', color: '#8A75E8' },
        { label: 'VisionLab', desc: 'Datasets, models, training runs & compare', icon: 'eye-outline', route: '/(admin)/visionlab', color: '#5678E8' },
      ],
    },
    {
      title: 'ORGANIZATION',
      items: [
        { label: 'Announcements', desc: 'Broadcast push alerts to employees', icon: 'megaphone-outline', route: '/(admin)/announcements', color: '#E5A33C' },
        { label: 'Audit Logs', desc: 'Immutable security & operational trail', icon: 'shield-outline', route: '/(admin)/audit', color: '#DF5A61' },
        { label: 'Notifications', desc: 'Inbox & FCM push delivery status', icon: 'notifications-outline', route: '/notifications', color: '#5678E8', badge: unreadCount },
      ],
    },
    {
      title: 'ACCOUNT',
      items: [
        { label: 'Settings & Security', desc: 'Theme, password & sign out', icon: 'settings-outline', route: '/(admin)/settings', color: '#64748B' },
      ],
    },
  ];

  const groupBg = isDark ? 'rgba(255,255,255,0.05)' : '#FFFFFF';
  const rowBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';

  return (
    <AmbientBackdrop>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <Text style={[Typography.hero, { color: palette.textPrimary }]}>More</Text>
        <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
          Operations, labs & admin tools
        </Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}>
        {/* Admin Profile Card */}
        <Pressable onPress={() => router.push('/(admin)/settings' as never)} style={{ marginBottom: Spacing.lg }}>
          <GlassSurface borderRadius={Radii.xl} padding={Spacing.md}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar name={user?.fullName || 'Admin'} size={46} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[Typography.heading, { color: palette.textPrimary }]} numberOfLines={1}>
                    {user?.fullName || 'Administrator'}
                  </Text>
                  <Badge label="Admin" tone="primary" />
                </View>
                <Text style={[Typography.micro, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                  {user?.empId || ''} {user?.email ? `• ${user.email}` : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={palette.textTertiary} />
            </View>
          </GlassSurface>
        </Pressable>

        {/* Inset-Grouped Sections */}
        {sections.map((section) => (
          <View key={section.title} style={{ marginBottom: Spacing.lg }}>
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>{section.title}</Text>
            <View style={[styles.group, { backgroundColor: groupBg, borderColor: rowBorder }]}>
              {section.items.map((item, idx) => (
                <React.Fragment key={item.route}>
                  <Pressable style={styles.row} onPress={() => router.push(item.route as never)}>
                    <View style={[styles.iconBox, { backgroundColor: `${item.color}1E` }]}>
                      <Ionicons name={item.icon} size={20} color={item.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>{item.label}</Text>
                      <Text style={[Typography.micro, { color: palette.textSecondary }]} numberOfLines={1}>
                        {item.desc}
                      </Text>
                    </View>
                    {item.badge && item.badge > 0 ? (
                      <View style={[styles.countBadge, { backgroundColor: palette.danger }]}>
                        <Text style={styles.countBadgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                      </View>
                    ) : null}
                    <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                  </Pressable>
                  {idx < section.items.length - 1 ? (
                    <View style={[styles.divider, { backgroundColor: rowBorder }]} />
                  ) : null}
                </React.Fragment>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 8,
    marginLeft: 4,
  },
  group: {
    borderRadius: Radii.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  iconBox: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 62 },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
});
