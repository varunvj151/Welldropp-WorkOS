import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, GlassPillButton } from '../../src/components/glass/GlassComponents';
import { ProjectFormModal } from '../../src/components/projects/ProjectFormModal';
import { Badge, Card, EmptyState, ProgressBar } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useSocketEvents } from '../../src/services/socket';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ProjectItem, TeamRef, UserProfile } from '../../src/types/domain';
import { formatShortDate, humanize, statusTone } from '../../src/utils/format';

type FilterTab = 'ALL' | 'ACTIVE' | 'PLANNING' | 'DONE';

export default function AdminProjectsScreen() {
  const { palette, isDark } = useTheme();
  const { showError } = useToast();
  const insets = useSafeAreaInsets();

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [teams, setTeams] = useState<TeamRef[]>([]);
  const [workers, setWorkers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [tab, setTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      const [pRes, tRes, wRes] = await Promise.all([
        apiRequest<{ items: ProjectItem[] }>('/projects?limit=100'),
        apiRequest<TeamRef[]>('/teams'),
        apiRequest<{ items: UserProfile[] }>('/workforce?status=ACTIVE&limit=100'),
      ]);
      setProjects(pRes.items || []);
      setTeams(tRes || []);
      setWorkers(wRes.items || []);
    } catch (err) {
      showError('Load failed', err instanceof Error ? err.message : 'Unable to fetch projects');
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

  useSocketEvents(['project:updated', 'project:deleted', 'project:milestone_created', 'task:updated', 'task:reviewed'], () => {
    void load(true);
  });

  const existingCategories = useMemo(
    () => Array.from(new Set(projects.map((p) => p.category).filter(Boolean))),
    [projects]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (tab === 'ACTIVE' && !['ACTIVE', 'REVIEW', 'ON_HOLD'].includes(p.status)) return false;
      if (tab === 'PLANNING' && !['PROPOSAL', 'PLANNING'].includes(p.status)) return false;
      if (tab === 'DONE' && !['COMPLETED', 'ARCHIVED'].includes(p.status)) return false;
      if (q) {
        const hay = `${p.projectId} ${p.name} ${p.category} ${p.clientName || ''} ${p.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, tab, search]);

  const segBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';
  const activeSegBg = isDark ? 'rgba(255,255,255,0.16)' : '#FFFFFF';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF';
  const borderCol = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';

  return (
    <AmbientBackdrop>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[Typography.hero, { color: palette.textPrimary }]}>ProjectHub</Text>
          <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
            {filtered.length} of {projects.length} projects
          </Text>
        </View>
        <GlassPillButton icon="add" label="New Project" onPress={() => setCreateOpen(true)} />
      </View>

      <View style={styles.controlsWrap}>
        <View style={[styles.segmented, { backgroundColor: segBg, borderColor: borderCol }]}>
          {(
            [
              { k: 'ALL', label: 'All' },
              { k: 'ACTIVE', label: 'Active' },
              { k: 'PLANNING', label: 'Planning' },
              { k: 'DONE', label: 'Done' },
            ] as const
          ).map((item) => {
            const active = tab === item.k;
            return (
              <Pressable
                key={item.k}
                onPress={() => setTab(item.k)}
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

        <View style={[styles.searchBar, { backgroundColor: fieldBg, borderColor: borderCol }]}>
          <Ionicons name="search" size={16} color={palette.textTertiary} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search projects, category, client..."
            placeholderTextColor={palette.textTertiary}
            style={[Typography.body, { color: palette.textPrimary, flex: 1, paddingVertical: 8 }]}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={palette.textTertiary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {loading && projects.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {filtered.length === 0 ? (
            <EmptyState
              icon="briefcase-outline"
              title="No matching projects"
              message={search || tab !== 'ALL' ? 'Try another filter or clear search.' : 'Tap + to launch your first project.'}
            />
          ) : (
            filtered.map((item) => (
              <Card
                key={item.id}
                style={{ marginBottom: Spacing.md }}
                onPress={() => router.push(`/project/${item.id}` as never)}
              >
                <View style={styles.rowBetween}>
                  <Badge label={humanize(item.category)} tone="primary" />
                  <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
                </View>
                <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 8 }]}>{item.name}</Text>
                <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 3 }]} numberOfLines={2}>
                  {item.description || item.projectId}
                </Text>
                <View style={{ marginTop: 12 }}>
                  <ProgressBar value={item.progress} />
                </View>
                <View style={[styles.rowBetween, { marginTop: 8 }]}>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                    {item.completedTasks || 0}/{item.totalTasks || 0} tasks • {item.progress}%
                    {item.clientName ? ` • ${item.clientName}` : ''}
                  </Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                    {item.endDate ? `Due ${formatShortDate(item.endDate)}` : 'No target'}
                  </Text>
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      )}

      <ProjectFormModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={() => load(true)}
        existingCategories={existingCategories}
        teams={teams}
        workers={workers}
      />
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
  segBtn: { flex: 1, paddingVertical: 7, borderRadius: Radii.sm, alignItems: 'center', justifyContent: 'center' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
