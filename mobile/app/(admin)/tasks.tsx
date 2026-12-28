import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, GlassPillButton, GlassSurface } from '../../src/components/glass/GlassComponents';
import { SprintLite, TaskFormModal } from '../../src/components/tasks/TaskFormModal';
import { Badge, Button, Card, Chip, EmptyState, Input, ProgressBar } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useSocketEvents } from '../../src/services/socket';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ProjectItem, TaskItem, TaskPriority, TaskStatus, UserProfile } from '../../src/types/domain';
import { formatShortDate, humanize, priorityTone, statusTone } from '../../src/utils/format';

type ViewKey = 'BOARD' | 'LIST' | 'SPRINT' | 'DUE';

const CORE_COLS: TaskStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'SUBMITTED_FOR_REVIEW', 'BACKLOG', 'COMPLETED'];
const EXTRA_COLS: TaskStatus[] = ['ACCEPTED', 'BLOCKED', 'REVISION_REQUIRED', 'ON_HOLD', 'CANCELLED'];
const ALL_STATUSES: TaskStatus[] = [...CORE_COLS, ...EXTRA_COLS];

interface SprintRow extends SprintLite {
  totalTasks: number;
  completedTasks: number;
  startDate?: string;
  endDate?: string;
  goal?: string;
}

function confirmAction(title: string, message: string, onConfirm: () => void, confirmLabel = 'Delete') {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

function getDueBucket(task: TaskItem): 'OVERDUE' | 'TODAY' | 'WEEK' | 'UPCOMING' | 'NONE' {
  if (!task.deadline) return 'NONE';
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED') return 'UPCOMING';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endToday = startToday + 86400000;
  const endWeek = startToday + 7 * 86400000;
  const ts = new Date(task.deadline).getTime();
  if (ts < startToday) return 'OVERDUE';
  if (ts < endToday) return 'TODAY';
  if (ts < endWeek) return 'WEEK';
  return 'UPCOMING';
}

export default function AdminTasksScreen() {
  const { palette, isDark } = useTheme();
  const { showSuccess, showError } = useToast();
  const insets = useSafeAreaInsets();

  const [view, setView] = useState<ViewKey>('BOARD');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [sprints, setSprints] = useState<SprintRow[]>([]);
  const [workers, setWorkers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Search & filters
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterProjectId, setFilterProjectId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterAssigneeId, setFilterAssigneeId] = useState('');
  const [filterOverdue, setFilterOverdue] = useState(false);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [sprintOpen, setSprintOpen] = useState(false);
  const [sprintName, setSprintName] = useState('');
  const [sprintGoal, setSprintGoal] = useState('');
  const [sprintProjectId, setSprintProjectId] = useState('');
  const [sprintStart, setSprintStart] = useState(new Date().toISOString().slice(0, 10));
  const [sprintEnd, setSprintEnd] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const [savingSprint, setSavingSprint] = useState(false);

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      const [tRes, pRes, wRes, sRes] = await Promise.all([
        apiRequest<{ items: TaskItem[] }>('/tasks?limit=200'),
        apiRequest<{ items: ProjectItem[] }>('/projects?limit=100'),
        apiRequest<{ items: UserProfile[] }>('/workforce?status=ACTIVE&limit=100'),
        apiRequest<SprintRow[]>('/sprints'),
      ]);
      setTasks(tRes.items || []);
      setProjects(pRes.items || []);
      setWorkers(wRes.items || []);
      setSprints(sRes || []);
    } catch (err) {
      showError('Load failed', err instanceof Error ? err.message : 'Unable to fetch tasks');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showError]);

  useEffect(() => {
    void load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load])
  );

  useSocketEvents(
    ['task:created', 'task:updated', 'task:deleted', 'task:submitted', 'task:reviewed', 'task:blocker'],
    () => {
      void load(true);
    }
  );

  const existingCategories = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.category).filter(Boolean))),
    [tasks]
  );

  const activeFilterCount =
    (filterProjectId ? 1 : 0) +
    (filterStatus ? 1 : 0) +
    (filterPriority ? 1 : 0) +
    (filterAssigneeId ? 1 : 0) +
    (filterOverdue ? 1 : 0);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);

    return tasks.filter((t) => {
      if (q) {
        const projName = typeof t.projectId === 'object' ? t.projectId?.name || '' : '';
        const assigneeName = t.primaryAssigneeId?.fullName || '';
        const hay = `${t.taskId} ${t.title} ${t.category} ${projName} ${assigneeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterProjectId) {
        const pid = typeof t.projectId === 'object' ? t.projectId?.id || t.projectId?._id : t.projectId;
        if (pid !== filterProjectId) return false;
      }
      if (filterStatus && t.status !== filterStatus) return false;
      if (filterPriority && t.priority !== filterPriority) return false;
      if (filterAssigneeId) {
        const ids = (t.assigneeIds || []).map((a) => (typeof a === 'object' ? a.id || a._id : a));
        const prim = t.primaryAssigneeId?.id || t.primaryAssigneeId?._id;
        if (!ids.includes(filterAssigneeId) && prim !== filterAssigneeId) return false;
      }
      if (filterOverdue) {
        if (!t.deadline || t.status === 'COMPLETED' || t.status === 'CANCELLED') return false;
        if (new Date(t.deadline).getTime() >= startToday.getTime()) return false;
      }
      return true;
    });
  }, [tasks, search, filterProjectId, filterStatus, filterPriority, filterAssigneeId, filterOverdue]);

  const boardColumns = useMemo(() => {
    const activeExtras = EXTRA_COLS.filter((col) => filteredTasks.some((t) => t.status === col));
    return [...activeExtras, ...CORE_COLS];
  }, [filteredTasks]);

  const clearFilters = () => {
    setFilterProjectId('');
    setFilterStatus('');
    setFilterPriority('');
    setFilterAssigneeId('');
    setFilterOverdue(false);
  };

  const createSprint = async () => {
    if (savingSprint) return;
    if (!sprintName.trim() || !sprintProjectId) {
      showError('Missing fields', 'Enter a sprint name and select a project.');
      return;
    }
    setSavingSprint(true);
    try {
      await apiRequest('/sprints', {
        method: 'POST',
        body: {
          name: sprintName.trim(),
          goal: sprintGoal.trim(),
          projectId: sprintProjectId,
          startDate: new Date(`${sprintStart}T00:00:00.000Z`).toISOString(),
          endDate: new Date(`${sprintEnd}T23:59:59.000Z`).toISOString(),
          status: 'ACTIVE',
        },
      });
      setSprintOpen(false);
      setSprintName('');
      setSprintGoal('');
      showSuccess('Sprint created');
      await load(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to create sprint');
    } finally {
      setSavingSprint(false);
    }
  };

  const deleteSprint = (sprint: SprintRow) => {
    confirmAction(
      'Delete Sprint',
      `Delete "${sprint.name}"? Tasks inside will be detached (not deleted).`,
      async () => {
        try {
          await apiRequest(`/sprints/${sprint.id}`, { method: 'DELETE' });
          showSuccess('Sprint deleted');
          await load(true);
        } catch (err) {
          showError('Failed', err instanceof Error ? err.message : 'Unable to delete sprint');
        }
      }
    );
  };

  const segBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';
  const activeSegBg = isDark ? 'rgba(255,255,255,0.16)' : '#FFFFFF';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF';
  const borderCol = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';

  const renderTaskCard = (item: TaskItem, showStatus = false) => {
    const projName = typeof item.projectId === 'object' ? item.projectId?.name : '';
    const isOverdue =
      item.deadline &&
      item.status !== 'COMPLETED' &&
      item.status !== 'CANCELLED' &&
      new Date(item.deadline).getTime() < new Date().setHours(0, 0, 0, 0);

    return (
      <Card
        key={item.id}
        padding={Spacing.md}
        style={{ marginBottom: Spacing.sm }}
        onPress={() => router.push(`/task/${item.id}` as never)}
      >
        <View style={styles.rowBetween}>
          <Text style={[Typography.micro, { color: palette.textTertiary }]}>
            {item.taskId} • {humanize(item.category)}
          </Text>
          <Badge label={`${item.basePoints} pts`} tone="secondary" />
        </View>
        <Text style={[Typography.bodySemi, { color: palette.textPrimary, marginTop: 4 }]} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={[Typography.micro, { color: palette.textSecondary, marginTop: 3 }]} numberOfLines={1}>
          {projName || 'No project'} • {item.primaryAssigneeId?.fullName || 'Unassigned'}
        </Text>
        {item.progress > 0 && item.status !== 'COMPLETED' ? (
          <View style={{ marginTop: 8 }}>
            <ProgressBar value={item.progress} height={4} />
          </View>
        ) : null}
        <View style={[styles.rowBetween, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Badge label={humanize(item.priority)} tone={priorityTone(item.priority)} />
            {showStatus ? <Badge label={humanize(item.status)} tone={statusTone(item.status)} /> : null}
          </View>
          <Text
            style={[
              Typography.micro,
              { color: isOverdue ? palette.danger : palette.textTertiary, fontWeight: isOverdue ? '700' : '500' },
            ]}
          >
            {item.deadline ? formatShortDate(item.deadline) : 'No due'}
          </Text>
        </View>
      </Card>
    );
  };

  const dueGroups = useMemo(() => {
    const order: { key: 'OVERDUE' | 'TODAY' | 'WEEK' | 'UPCOMING' | 'NONE'; label: string; color: string }[] = [
      { key: 'OVERDUE', label: 'Overdue', color: palette.danger },
      { key: 'TODAY', label: 'Due Today', color: palette.warning },
      { key: 'WEEK', label: 'Next 7 Days', color: palette.primary },
      { key: 'UPCOMING', label: 'Later / Completed', color: palette.textSecondary },
      { key: 'NONE', label: 'No Deadline', color: palette.textTertiary },
    ];
    return order
      .map((g) => ({
        ...g,
        items: filteredTasks
          .filter((t) => getDueBucket(t) === g.key)
          .sort((a, b) => new Date(a.deadline || 8640000000000).getTime() - new Date(b.deadline || 8640000000000).getTime()),
      }))
      .filter((g) => g.items.length > 0);
  }, [filteredTasks, palette]);

  return (
    <AmbientBackdrop>
      {/* Header matching People tab */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[Typography.hero, { color: palette.textPrimary }]}>TaskFlow</Text>
          <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
            {filteredTasks.length} of {tasks.length} tasks
            {activeFilterCount > 0 ? ` • ${activeFilterCount} filter${activeFilterCount > 1 ? 's' : ''}` : ''}
          </Text>
        </View>
        <GlassPillButton
          icon="add"
          label={view === 'SPRINT' ? 'New Sprint' : 'New Task'}
          onPress={() => {
            if (view === 'SPRINT') {
              if (!sprintProjectId && projects[0]) setSprintProjectId(projects[0].id || projects[0]._id || '');
              setSprintOpen(true);
            } else {
              setCreateOpen(true);
            }
          }}
        />
      </View>

      {/* Segmented Control */}
      <View style={styles.controlsWrap}>
        <View style={[styles.segmented, { backgroundColor: segBg, borderColor: borderCol }]}>
          {(
            [
              { k: 'BOARD', label: 'Board' },
              { k: 'LIST', label: 'List' },
              { k: 'SPRINT', label: 'Sprints' },
              { k: 'DUE', label: 'Due' },
            ] as const
          ).map((item) => {
            const active = view === item.k;
            return (
              <Pressable
                key={item.k}
                onPress={() => setView(item.k)}
                style={[styles.segBtn, active ? { backgroundColor: activeSegBg } : null]}
              >
                <Text
                  style={[
                    Typography.caption,
                    { color: active ? palette.textPrimary : palette.textSecondary, fontWeight: active ? '700' : '500' },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Pill Search + Filter Button */}
        <View style={styles.searchRow}>
          <View style={[styles.searchBar, { backgroundColor: fieldBg, borderColor: borderCol }]}>
            <Ionicons name="search" size={16} color={palette.textTertiary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search task ID, title, project..."
              placeholderTextColor={palette.textTertiary}
              style={[Typography.body, { color: palette.textPrimary, flex: 1, paddingVertical: 8 }]}
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={palette.textTertiary} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setFilterOpen(true)}
            style={[
              styles.filterBtn,
              {
                backgroundColor: activeFilterCount > 0 ? palette.primarySoft : fieldBg,
                borderColor: activeFilterCount > 0 ? palette.primary : borderCol,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={activeFilterCount > 0 ? palette.primary : palette.textSecondary}
            />
            {activeFilterCount > 0 ? (
              <View style={[styles.filterBadge, { backgroundColor: palette.primary }]}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Main Content */}
      {loading && tasks.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : view === 'BOARD' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112, gap: Spacing.md }}
        >
          {boardColumns.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col);
            return (
              <View
                key={col}
                style={[styles.kanbanCol, { backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)', borderColor: borderCol }]}
              >
                <View style={styles.colHeader}>
                  <Badge label={humanize(col)} tone={statusTone(col)} />
                  <Text style={[Typography.caption, { color: palette.textSecondary, fontWeight: '700' }]}>
                    {colTasks.length}
                  </Text>
                </View>
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
                >
                  {colTasks.length === 0 ? (
                    <Text style={[Typography.micro, { color: palette.textTertiary, textAlign: 'center', marginTop: 24 }]}>
                      No tasks
                    </Text>
                  ) : (
                    colTasks.map((t) => renderTaskCard(t, false))
                  )}
                </ScrollView>
              </View>
            );
          })}
        </ScrollView>
      ) : view === 'LIST' ? (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {filteredTasks.length === 0 ? (
            <EmptyState
              icon="layers-outline"
              title="No matching tasks"
              message={activeFilterCount > 0 || search ? 'Try clearing your search or filters.' : 'Tap New Task to create and assign work.'}
            />
          ) : (
            filteredTasks.map((t) => renderTaskCard(t, true))
          )}
        </ScrollView>
      ) : view === 'SPRINT' ? (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {sprints.length === 0 ? (
            <EmptyState
              icon="rocket-outline"
              title="No sprints yet"
              message="Tap New Sprint above to organize tasks into focused iterations."
            />
          ) : (
            sprints.map((item) => {
              const sprintTasks = filteredTasks.filter((t) => {
                if (!t.sprintId) return false;
                if (typeof t.sprintId === 'string') return t.sprintId === item.id;
                return (t.sprintId as { _id?: string; id?: string })._id === item.id || (t.sprintId as { id?: string }).id === item.id;
              });
              const pct = item.totalTasks > 0 ? Math.round((item.completedTasks / item.totalTasks) * 100) : 0;
              return (
                <GlassSurface key={item.id} borderRadius={Radii.xl} style={{ marginBottom: Spacing.md }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={[Typography.heading, { color: palette.textPrimary }]}>{item.name}</Text>
                      {item.goal ? (
                        <Text style={[Typography.micro, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={2}>
                          {item.goal}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
                      <Pressable onPress={() => deleteSprint(item)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={16} color={palette.danger} />
                      </Pressable>
                    </View>
                  </View>
                  <View style={{ marginTop: 10 }}>
                    <ProgressBar value={pct} />
                  </View>
                  <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 6, marginBottom: 10 }]}>
                    {item.completedTasks}/{item.totalTasks} completed ({pct}%)
                  </Text>
                  {sprintTasks.length === 0 ? (
                    <Text style={[Typography.micro, { color: palette.textTertiary }]}>No tasks assigned to this sprint.</Text>
                  ) : (
                    sprintTasks.map((t) => renderTaskCard(t, true))
                  )}
                </GlassSurface>
              );
            })
          )}
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {dueGroups.length === 0 ? (
            <EmptyState icon="calendar-outline" title="No matching tasks" message="Adjust your filters or create a new task." />
          ) : (
            dueGroups.map((group) => (
              <View key={group.key} style={{ marginBottom: Spacing.lg }}>
                <View style={styles.groupHeader}>
                  <Text style={[Typography.caption, { color: group.color, fontWeight: '700', letterSpacing: 0.4 }]}>
                    {group.label.toUpperCase()}
                  </Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>{group.items.length}</Text>
                </View>
                {group.items.map((t) => renderTaskCard(t, true))}
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Create Task Modal */}
      <TaskFormModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={() => load(true)}
        projects={projects}
        workers={workers}
        sprints={sprints}
        existingCategories={existingCategories}
      />

      {/* Filter Sheet */}
      <Modal transparent visible={filterOpen} animationType="slide" onRequestClose={() => setFilterOpen(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated, borderColor: borderCol }]}>
            <View style={[styles.sheetHeader, { borderBottomColor: borderCol }]}>
              <Text style={[Typography.title, { color: palette.textPrimary, flex: 1 }]}>Filters</Text>
              {activeFilterCount > 0 ? (
                <Pressable onPress={clearFilters} style={{ marginRight: 12 }}>
                  <Text style={[Typography.caption, { color: palette.danger, fontWeight: '700' }]}>Clear All</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setFilterOpen(false)} style={[styles.closeBtn, { backgroundColor: segBg }]}>
                <Ionicons name="close" size={18} color={palette.textSecondary} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ padding: Spacing.lg }}>
              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>QUICK</Text>
              <View style={styles.wrapRow}>
                <Chip label="Overdue Only" active={filterOverdue} onPress={() => setFilterOverdue((v) => !v)} />
                <Chip
                  label="Awaiting Review"
                  active={filterStatus === 'SUBMITTED_FOR_REVIEW'}
                  onPress={() => setFilterStatus((s) => (s === 'SUBMITTED_FOR_REVIEW' ? '' : 'SUBMITTED_FOR_REVIEW'))}
                />
                <Chip
                  label="Blocked"
                  active={filterStatus === 'BLOCKED'}
                  onPress={() => setFilterStatus((s) => (s === 'BLOCKED' ? '' : 'BLOCKED'))}
                />
              </View>

              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>PRIORITY</Text>
              <View style={styles.wrapRow}>
                {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as TaskPriority[]).map((p) => (
                  <Chip
                    key={p}
                    label={humanize(p)}
                    active={filterPriority === p}
                    onPress={() => setFilterPriority((v) => (v === p ? '' : p))}
                  />
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>STATUS</Text>
              <View style={styles.wrapRow}>
                {ALL_STATUSES.map((st) => (
                  <Chip
                    key={st}
                    label={humanize(st)}
                    active={filterStatus === st}
                    onPress={() => setFilterStatus((v) => (v === st ? '' : st))}
                  />
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>PROJECT</Text>
              <View style={styles.wrapRow}>
                {projects.map((p) => {
                  const pid = p.id || p._id || '';
                  return (
                    <Chip
                      key={pid}
                      label={p.name}
                      active={filterProjectId === pid}
                      onPress={() => setFilterProjectId((v) => (v === pid ? '' : pid))}
                    />
                  );
                })}
              </View>

              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>ASSIGNEE</Text>
              <View style={styles.wrapRow}>
                {workers.map((w) => {
                  const uid = w.id || w._id || '';
                  return (
                    <Chip
                      key={uid}
                      label={w.fullName}
                      active={filterAssigneeId === uid}
                      onPress={() => setFilterAssigneeId((v) => (v === uid ? '' : uid))}
                    />
                  );
                })}
              </View>
            </ScrollView>
            <View style={[styles.sheetFooter, { borderTopColor: borderCol }]}>
              <Button title={`Show ${filteredTasks.length} Tasks`} onPress={() => setFilterOpen(false)} fullWidth />
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Sprint Modal */}
      <Modal transparent visible={sprintOpen} animationType="slide" onRequestClose={() => setSprintOpen(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated, borderColor: borderCol }]}>
            <View style={[styles.sheetHeader, { borderBottomColor: borderCol }]}>
              <Text style={[Typography.title, { color: palette.textPrimary, flex: 1 }]}>New Sprint</Text>
              <Pressable onPress={() => setSprintOpen(false)} style={[styles.closeBtn, { backgroundColor: segBg }]}>
                <Ionicons name="close" size={18} color={palette.textSecondary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: Spacing.lg }}>
              <Input label="Sprint Name" value={sprintName} onChangeText={setSprintName} placeholder="Sprint 15 — Core Polish" />
              <Input label="Goal (optional)" value={sprintGoal} onChangeText={setSprintGoal} multiline placeholder="Ship TaskFlow v2 & mobile polish" />
              <Text style={[styles.filterLabel, { color: palette.textTertiary }]}>PROJECT</Text>
              <View style={styles.wrapRow}>
                {projects.map((p) => {
                  const pid = p.id || p._id || '';
                  return (
                    <Chip key={pid} label={p.name} active={sprintProjectId === pid} onPress={() => setSprintProjectId(pid)} />
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Input label="Start (YYYY-MM-DD)" value={sprintStart} onChangeText={setSprintStart} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input label="End (YYYY-MM-DD)" value={sprintEnd} onChangeText={setSprintEnd} />
                </View>
              </View>
            </ScrollView>
            <View style={[styles.sheetFooter, { borderTopColor: borderCol }]}>
              <Button title="Cancel" variant="secondary" onPress={() => setSprintOpen(false)} style={{ flex: 1 }} />
              <Button title="Create Sprint" loading={savingSprint} onPress={() => void createSprint()} style={{ flex: 1.3 }} />
            </View>
          </View>
        </View>
      </Modal>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  controlsWrap: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: Radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kanbanCol: {
    width: 274,
    borderRadius: Radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
    flexShrink: 0,
  },
  colHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    paddingHorizontal: 2,
  },
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderTopWidth: 1,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginTop: Spacing.sm,
    marginBottom: 8,
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: Spacing.md },
});
