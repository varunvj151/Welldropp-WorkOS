import { session } from '../../src/services/session';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import {
  Badge,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Input,
  OfflineBanner,
  ProgressBar,
} from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { cacheData, getCachedData } from '../../src/services/offlineQueue';
import { useSocketEvents } from '../../src/services/socket';
import { useNetwork } from '../../src/store/NetworkContext';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { TaskItem } from '../../src/types/domain';
import { formatShortDate, humanize, isOverdue, priorityTone, statusTone } from '../../src/utils/format';

const FILTERS = [
  { key: 'ALL', label: 'All', status: '' },
  { key: 'TODO', label: 'To Do', status: 'ASSIGNED,ACCEPTED,BACKLOG' },
  { key: 'OVERDUE', label: 'Overdue', status: '' },
  { key: 'IN_PROGRESS', label: 'In Progress', status: 'IN_PROGRESS' },
  { key: 'BLOCKED', label: 'Blocked', status: 'BLOCKED' },
  { key: 'SUBMITTED', label: 'Submitted', status: 'SUBMITTED_FOR_REVIEW' },
  { key: 'REVISION_REQUIRED', label: 'Revision', status: 'REVISION_REQUIRED' },
  { key: 'COMPLETED', label: 'Completed', status: 'COMPLETED' },
];

export default function WorkerTasksScreen() {
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ filter?: string }>();
  const { isConnected, pendingSyncCount, triggerSync } = useNetwork();

  const [activeFilter, setActiveFilter] = useState(params.filter || 'ALL');
  const [search, setSearch] = useState('');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    setActiveFilter(FILTERS.find(f => f.key === params.filter)?.key ?? 'ALL');
  }, [params.filter]);

  const load = useCallback(
    async (isPull = false) => {
      if (isPull) setRefreshing(true);
      else setLoading(true);
      setError('');
      const owner = session();
      const generation = ++latest.current;
      const current = () => generation === latest.current && owner === session();
      const unfiltered = activeFilter === 'ALL' && !search.trim();
      try {
        const f = FILTERS.find((x) => x.key === activeFilter);
        const query = new URLSearchParams({ limit: '100' });
        if (f?.status) query.set('status', f.status);
        if (activeFilter === 'OVERDUE') {
          query.set('overdue', 'true');
          query.set('assignedOnly', 'true');
        }
        if (search.trim()) query.set('search', search.trim());
        const res = await apiRequest<{ items: TaskItem[] }>(`/tasks?${query.toString()}`);
        if (!current()) return;
        setTasks(res.items || []);
        if (unfiltered) {
          await cacheData('worker_tasks', res.items || [], owner).catch(() => {});
        }
      } catch (err) {
        if (!current()) return;
        const cached = unfiltered && !isConnected
          ? await getCachedData<TaskItem[]>('worker_tasks', owner).catch(() => null) : null;
        if (!current()) return;
        setTasks(cached?.data ?? []);
        if (!cached) setError(err instanceof Error ? err.message : 'Unable to load tasks');
      } finally {
        if (current()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [activeFilter, search, isConnected]
  );

  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => void load(), search.trim() ? 250 : 0);
      return () => { clearTimeout(timer); latest.current++; };
    }, [load, search])
  );

  useSocketEvents(
    ['task:assigned', 'task:created', 'task:updated', 'task:deleted', 'task:reviewed', 'points:awarded'],
    () => {
      void load(true);
    }
  );

  return (
    <AmbientBackdrop>
      <GlassHeader title="My Tasks" subtitle={`${tasks.length} assigned`} />

      <View style={styles.controls}>
        <Input
          placeholder="Search tasks by title or ID..."
          icon="search-outline"
          value={search}
          onChangeText={setSearch}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => (
            <Chip
              key={f.key}
              label={f.label}
              active={activeFilter === f.key}
              onPress={() => setActiveFilter(f.key)}
            />
          ))}
        </ScrollView>
      </View>

      {!isConnected || pendingSyncCount > 0 ? (
        <View style={{ paddingHorizontal: Spacing.lg }}>
          <OfflineBanner pendingCount={pendingSyncCount} onSync={() => void triggerSync()} />
        </View>
      ) : null}

      {loading && tasks.length === 0 ? (
        <View style={{ paddingVertical: 60, alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : error && tasks.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <FlatList
          data={tasks}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.primary} />
          }
          ListEmptyComponent={
            <EmptyState
              icon="checkbox-outline"
              title="No matching tasks"
              message="Try switching filters or clearing your search query."
            />
          }
          renderItem={({ item }) => {
            const projName = typeof item.projectId === 'object' ? item.projectId?.name : '';
            const overdue = isOverdue(item.deadline, item.status);
            return (
              <Card
                style={{ marginBottom: Spacing.sm }}
                onPress={() => router.push(`/task/${item.id}` as never)}
              >
                <View style={styles.rowBetween}>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                    {item.taskId} • {projName}
                  </Text>
                  <Badge label={`${item.basePoints} pts`} tone="secondary" />
                </View>
                <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 6 }]}>
                  {item.title}
                </Text>
                <View style={{ marginTop: 10 }}>
                  <ProgressBar value={item.progress} />
                </View>
                <View style={[styles.rowBetween, { marginTop: 10 }]}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
                    <Badge label={humanize(item.priority)} tone={priorityTone(item.priority)} />
                  </View>
                  <Text
                    style={[
                      Typography.caption,
                      { color: overdue ? palette.danger : palette.textTertiary, fontWeight: overdue ? '600' : '400' },
                    ]}
                  >
                    {formatShortDate(item.deadline)}
                  </Text>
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
  controls: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, paddingBottom: Spacing.sm },
  chips: { gap: 8, paddingBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
