import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarChart } from '../../src/components/charts/Charts';
import { AmbientBackdrop, GlassCard, GlassPillButton } from '../../src/components/glass/GlassComponents';
import { Badge, Card, ErrorState, SectionHeader } from '../../src/components/ui/CoreUI';
import { apiRequest, peekCachedGet } from '../../src/services/api';
import { useSocketEvents } from '../../src/services/socket';
import { useAuth } from '../../src/store/AuthContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { formatRelativeTime } from '../../src/utils/format';

interface AdminDashboard {
  kpis: {
    totalEmployees: number;
    activeEmployees: number;
    totalDepartments: number;
    totalTeams: number;
    activeProjects: number;
    tasksAssigned: number;
    tasksCompleted: number;
    tasksAwaitingApproval: number;
    overdueTasks: number;
  };
  teamPerformance: { teamId: string; teamName: string; teamCode: string; points: number }[];
  taskStatusBreakdown: Record<string, number>;
  recentActivity: { id: string; action: string; summary: string; createdAt: string }[];
}

export default function AdminDashboardScreen() {
  const { palette } = useTheme();
  const { user, unreadCount } = useAuth();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<AdminDashboard | null>(() => peekCachedGet<AdminDashboard>('/reports/admin-dashboard'));
  const [loading, setLoading] = useState(() => !peekCachedGet<AdminDashboard>('/reports/admin-dashboard'));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (isPull = false) => {
    const cached = peekCachedGet<AdminDashboard>('/reports/admin-dashboard');
    if (isPull || cached) setRefreshing(isPull);
    else setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AdminDashboard>('/reports/admin-dashboard');
      setData(res);
    } catch (err) {
      if (!cached) setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load])
  );

  useSocketEvents(
    ['task:created', 'task:updated', 'task:deleted', 'task:submitted', 'task:blocker', 'task:reviewed', 'notification:new'],
    () => {
      void load(true);
    }
  );

  return (
    <AmbientBackdrop>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + Spacing.md, paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      >
        <View style={styles.topRow}>
          <View>
            <Text style={[Typography.micro, { color: palette.primary, letterSpacing: 1.2 }]}>
              WELLDROPP
            </Text>
            <Text style={[Typography.hero, { color: palette.textPrimary }]}>
              {user?.fullName?.split(' ')[0] || 'Admin'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <GlassPillButton icon="analytics-outline" label="Analytics" onPress={() => router.push('/(admin)/analytics' as never)} />
            <GlassPillButton icon="notifications-outline" label="Notifications" badge={unreadCount} onPress={() => router.push('/notifications')} />
          </View>
        </View>

        {loading && !data ? (
          <View style={{ paddingVertical: 60, alignItems: 'center' }}>
            <ActivityIndicator size="large" color={palette.primary} />
          </View>
        ) : error && !data ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : data ? (
          <>
            <View style={styles.kpiGrid}>
              {[
                [
                  { label: 'Active Staff', value: `${data.kpis.activeEmployees}/${data.kpis.totalEmployees}`, color: palette.primary, route: '/(admin)/workforce' },
                  { label: 'Active Projects', value: data.kpis.activeProjects, color: palette.secondary, route: '/(admin)/projects' },
                ],
                [
                  { label: 'Awaiting Review', value: data.kpis.tasksAwaitingApproval, color: palette.warning, route: '/(admin)/tasks' },
                  { label: 'Overdue Tasks', value: data.kpis.overdueTasks, color: palette.danger, route: '/(admin)/tasks' },
                ],
                [
                  { label: 'Completed Tasks', value: data.kpis.tasksCompleted, color: palette.success, route: '/(admin)/tasks' },
                  { label: 'Total Assigned', value: data.kpis.tasksAssigned, color: palette.primary, route: '/(admin)/tasks' },
                ],
                [
                  { label: 'Departments', value: data.kpis.totalDepartments, color: palette.secondary, route: '/(admin)/workforce' },
                  { label: 'Teams', value: data.kpis.totalTeams, color: palette.success, route: '/(admin)/workforce' },
                ],
              ].map((pair, rIdx) => (
                <View key={`row-${rIdx}`} style={styles.kpiRow}>
                  {pair.map((k) => (
                    <GlassCard
                      key={k.label}
                      padding={Spacing.md}
                      borderRadius={Radii.md}
                      style={{ flex: 1 }}
                      onPress={() => router.push(k.route as never)}
                    >
                      <Text style={[Typography.title, { color: k.color }]} numberOfLines={1}>
                        {k.value}
                      </Text>
                      <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                        {k.label}
                      </Text>
                    </GlassCard>
                  ))}
                </View>
              ))}
            </View>

            <Card style={{ marginBottom: Spacing.lg }}>
            <SectionHeader title="Team Performance (This Month)" actionLabel="Leaderboards →" onAction={() => router.push('/leaderboard-view')} />
              <BarChart
                data={data.teamPerformance.map((t) => ({
                  label: t.teamCode || t.teamName,
                  value: t.points,
                }))}
              />
            </Card>

            <SectionHeader title="Quick Ops" />
            <View style={styles.kpiGrid}>
              {[
                [
                  { label: 'Research Lab', route: '/(admin)/research', tone: 'secondary' as const },
                  { label: 'VisionLab', route: '/(admin)/visionlab', tone: 'primary' as const },
                ],
                [
                  { label: 'Performance Pulse', route: '/(admin)/performance', tone: 'success' as const },
                  { label: 'Announcements', route: '/(admin)/announcements', tone: 'warning' as const },
                ],
              ].map((pair, rIdx) => (
                <View key={`qrow-${rIdx}`} style={styles.kpiRow}>
                  {pair.map((q) => (
                    <Card
                      key={q.label}
                      padding={Spacing.md}
                      style={{ flex: 1, justifyContent: 'center' }}
                      onPress={() => router.push(q.route as never)}
                    >
                      <Badge label={q.label} tone={q.tone} />
                    </Card>
                  ))}
                </View>
              ))}
            </View>

            <SectionHeader title="Recent Workforce Activity" actionLabel="Audit →" onAction={() => router.push('/(admin)/audit' as never)} />
            {data.recentActivity.length === 0 ? (
              <Card><Text style={[Typography.caption, { color: palette.textTertiary }]}>No recent activity.</Text></Card>
            ) : (
              data.recentActivity.slice(0, 8).map((a) => (
                <Card key={a.id} padding={Spacing.md} style={{ marginBottom: Spacing.xs }}>
                  <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>{a.summary}</Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 2 }]}>
                    {a.action} • {formatRelativeTime(a.createdAt)}
                  </Text>
                </Card>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.lg },
  kpiGrid: { gap: Spacing.sm, marginBottom: Spacing.lg },
  kpiRow: { flexDirection: 'row', gap: Spacing.sm },
});
