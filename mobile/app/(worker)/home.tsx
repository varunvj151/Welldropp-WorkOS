import { session } from '../../src/services/session';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AmbientBackdrop,
  GlassCard,
  GlassPillButton,
} from '../../src/components/glass/GlassComponents';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  OfflineBanner,
  ProgressBar,
  SectionHeader,
} from '../../src/components/ui/CoreUI';
import { apiRequest, peekCachedGet } from '../../src/services/api';
import { cacheData, getCachedData } from '../../src/services/offlineQueue';
import { useSocketEvents } from '../../src/services/socket';
import { useAuth } from '../../src/store/AuthContext';
import { useNetwork } from '../../src/store/NetworkContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { TaskItem } from '../../src/types/domain';
import { formatShortDate, humanize, isOverdue, priorityTone, statusTone } from '../../src/utils/format';

interface WorkerDashboardData {
  greetingName: string;
  currentPoints: number;
  monthlyPoints: number;
  currentRank: number | null;
  totalParticipants: number;
  counts: {
    pending: number;
    inProgress: number;
    awaitingReview: number;
    revisionRequired: number;
    blocked: number;
    completed: number;
    overdue: number;
  };
  todaysAssignments: TaskItem[];
  upcomingDeadlines: TaskItem[];
  overdueTasks: TaskItem[];
}

export default function WorkerHomeScreen() {
  const { palette } = useTheme();
  const { user, unreadCount } = useAuth();
  const { isConnected, pendingSyncCount, triggerSync } = useNetwork();
  const insets = useSafeAreaInsets();

  const [data, setData] = useState<WorkerDashboardData | null>(() => peekCachedGet<WorkerDashboardData>('/reports/worker-dashboard'));
  const [loading, setLoading] = useState(() => !peekCachedGet<WorkerDashboardData>('/reports/worker-dashboard'));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async (isPull = false) => {
    const cachedMem = peekCachedGet<WorkerDashboardData>('/reports/worker-dashboard');
    if (isPull || cachedMem) setRefreshing(isPull);
    else setLoading(true);
    setError('');
    const owner = session();
    const generation = ++latest.current;
    const current = () => generation === latest.current && session() === owner;
    try {
      const res = await apiRequest<WorkerDashboardData>('/reports/worker-dashboard');
      if (!current()) return;
      setData(res);
      await cacheData('worker_dashboard', res, owner).catch(() => {});
    } catch (err) {
      if (!current()) return;
      const cached = !isConnected
        ? await getCachedData<WorkerDashboardData>('worker_dashboard', owner).catch(() => null) : null;
      if (!current()) return;
      setData(cached?.data ?? null);
      if (!cached) setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [isConnected]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => { latest.current++; };
    }, [load])
  );

  useSocketEvents(
    ['task:assigned', 'task:created', 'task:updated', 'task:deleted', 'task:reviewed', 'points:awarded', 'notification:new'],
    () => {
      void load(true);
    }
  );

  const greetingHour = new Date().getHours();
  const greetingPrefix =
    greetingHour < 12 ? 'Good morning' : greetingHour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <AmbientBackdrop>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + Spacing.md, paddingBottom: 112 },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.primary} />
        }
      >
        {!isConnected || pendingSyncCount > 0 ? (
          <OfflineBanner pendingCount={pendingSyncCount} onSync={() => void triggerSync()} />
        ) : null}

        {/* Top header */}
        <View style={styles.topBar}>
          <View style={styles.topUser}>
            <Avatar name={user?.fullName || 'WD'} size={44} />
            <View>
              <Text style={[Typography.micro, { color: palette.primary, letterSpacing: 1.2 }]}>
                WELLDROPP
              </Text>
              <Text style={[Typography.title, { color: palette.textPrimary }]}>
                {greetingPrefix}, {data?.greetingName || user?.fullName?.split(' ')[0] || 'Employee'}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <GlassPillButton
              icon="podium-outline"
              label="Leaderboard"
              onPress={() => router.push('/leaderboard-view')}
            />
            <GlassPillButton
              icon="notifications-outline"
              label="Notifications"
              badge={unreadCount}
              onPress={() => router.push('/notifications')}
            />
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
            {/* Liquid Glass Score Hero */}
            <LinearGradient
              colors={[palette.primary, palette.secondary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.heroCard}
            >
              <View style={styles.heroRow}>
                <View>
                  <Text style={[Typography.caption, { color: 'rgba(255,255,255,0.82)' }]}>
                    TOTAL EARNED POINTS
                  </Text>
                  <Text style={styles.heroPoints}>{data.currentPoints.toLocaleString()}</Text>
                  <Text style={[Typography.caption, { color: 'rgba(255,255,255,0.88)', marginTop: 4 }]}>
                    +{data.monthlyPoints} pts this month
                  </Text>
                </View>
                <View style={styles.rankPill}>
                  <Ionicons name="trophy" size={18} color="#FFE082" />
                  <Text style={styles.rankValue}>
                    {data.currentRank ? `#${data.currentRank}` : '—'}
                  </Text>
                  <Text style={styles.rankLabel}>
                    {data.totalParticipants ? `of ${data.totalParticipants}` : 'Unranked'}
                  </Text>
                </View>
              </View>
            </LinearGradient>

            {/* Metric Strip */}
            <View style={styles.kpiGrid}>
              {[
                [
                  { label: 'Pending', value: data.counts.pending, color: palette.primary, filter: 'TODO' },
                  { label: 'In Progress', value: data.counts.inProgress, color: palette.secondary, filter: 'IN_PROGRESS' },
                ],
                [
                  { label: 'In Review', value: data.counts.awaitingReview, color: palette.warning, filter: 'SUBMITTED' },
                  { label: 'Overdue', value: data.counts.overdue, color: palette.danger, filter: 'OVERDUE' },
                ],
              ].map((pair, rIdx) => (
                <View key={`wkpi-${rIdx}`} style={styles.kpiRow}>
                  {pair.map((k) => (
                    <GlassCard
                      key={k.label}
                      padding={Spacing.md}
                      borderRadius={Radii.md}
                      style={{ flex: 1 }}
                      onPress={() => router.push({ pathname: '/(worker)/tasks', params: { filter: k.filter } } as never)}
                    >
                      <Text style={[Typography.title, { color: k.color }]}>{k.value}</Text>
                      <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                        {k.label}
                      </Text>
                    </GlassCard>
                  ))}
                </View>
              ))}
            </View>

            {data.counts.revisionRequired > 0 ? (
              <Card
                padding={Spacing.md}
                style={{ marginBottom: Spacing.lg, borderColor: palette.warning, backgroundColor: palette.warningSoft }}
                onPress={() => router.push({ pathname: '/(worker)/tasks', params: { filter: 'REVISION_REQUIRED' } } as never)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="refresh-circle" size={24} color={palette.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>
                      {data.counts.revisionRequired} Task{data.counts.revisionRequired === 1 ? '' : 's'} Need Revision
                    </Text>
                    <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                      Tap to review feedback and resubmit
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={palette.textSecondary} />
                </View>
              </Card>
            ) : null}

            {/* Today's Assignments */}
            <SectionHeader
              title="Today's Assignments"
              actionLabel="See All"
              onAction={() => router.push('/(worker)/tasks')}
            />
            {data.todaysAssignments.length === 0 ? (
              <EmptyState
                icon="checkmark-done-circle-outline"
                title="All caught up"
                message="You have no active tasks scheduled right now."
              />
            ) : (
              data.todaysAssignments.map((task) => {
                const projName = typeof task.projectId === 'object' ? task.projectId?.name : '';
                const overdue = isOverdue(task.deadline, task.status);
                return (
                  <Card
                    key={task.id}
                    style={{ marginBottom: Spacing.sm }}
                    onPress={() => router.push(`/task/${task.id}` as never)}
                  >
                    <View style={styles.taskTop}>
                      <Badge label={humanize(task.priority)} tone={priorityTone(task.priority)} />
                      <Badge label={`${task.basePoints} pts`} tone="secondary" />
                    </View>
                    <Text style={[Typography.bodySemi, { color: palette.textPrimary, marginTop: 8 }]}>
                      {task.title}
                    </Text>
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
                      {projName} • {task.taskId}
                    </Text>
                    <View style={{ marginTop: 10 }}>
                      <ProgressBar value={task.progress} />
                    </View>
                    <View style={styles.taskMeta}>
                      <Badge label={humanize(task.status)} tone={statusTone(task.status)} />
                      <Text
                        style={[
                          Typography.caption,
                          { color: overdue ? palette.danger : palette.textTertiary },
                        ]}
                      >
                        {overdue ? 'Overdue • ' : ''}
                        {formatShortDate(task.deadline)}
                      </Text>
                    </View>
                  </Card>
                );
              })
            )}

            {/* Upcoming Deadlines */}
            {data.upcomingDeadlines.length > 0 ? (
              <>
                <View style={{ height: Spacing.md }} />
                <SectionHeader title="Upcoming Deadlines" />
                {data.upcomingDeadlines.map((t) => (
                  <Card
                    key={`dl-${t.id}`}
                    padding={Spacing.md}
                    style={{ marginBottom: Spacing.xs }}
                    onPress={() => router.push(`/task/${t.id}` as never)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]} numberOfLines={1}>
                          {t.title}
                        </Text>
                        <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 2 }]}>
                          {t.taskId} • {t.basePoints} pts
                        </Text>
                      </View>
                      <Badge label={formatShortDate(t.deadline)} tone="warning" />
                    </View>
                  </Card>
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.lg,
  },
  topUser: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  heroCard: {
    borderRadius: Radii.xl,
    padding: Spacing.xl,
    marginBottom: Spacing.lg,
    shadowColor: '#5678E8',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroPoints: {
    fontSize: 38,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -1,
    marginTop: 4,
  },
  rankPill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: Radii.lg,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  rankValue: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 2 },
  rankLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '600' },
  kpiGrid: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  kpiRow: { flexDirection: 'row', gap: Spacing.sm },
  taskTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  taskMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
});
