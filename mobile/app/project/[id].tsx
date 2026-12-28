import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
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
  View,
} from 'react-native';
import { ProgressRing } from '../../src/components/charts/Charts';
import { AmbientBackdrop, GlassHeader, GlassSurface } from '../../src/components/glass/GlassComponents';
import { ProjectFormModal } from '../../src/components/projects/ProjectFormModal';
import { Badge, Button, Card, ErrorState, Input, SectionHeader } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useSocketEvents } from '../../src/services/socket';
import { useAuth } from '../../src/store/AuthContext';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { MilestoneItem, ProjectItem, TaskItem, TeamRef, UserProfile } from '../../src/types/domain';
import { formatDate, formatShortDate, humanize, statusTone } from '../../src/utils/format';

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

export default function ProjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const [data, setData] = useState<{ project: ProjectItem; milestones: MilestoneItem[]; tasks: TaskItem[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Milestone modal
  const [msModal, setMsModal] = useState(false);
  const [msTitle, setMsTitle] = useState('');
  const [msDueDate, setMsDueDate] = useState('');

  // Edit project modal
  const [editOpen, setEditOpen] = useState(false);
  const [metaTeams, setMetaTeams] = useState<TeamRef[]>([]);
  const [metaWorkers, setMetaWorkers] = useState<UserProfile[]>([]);

  const load = useCallback(async (isPull = false) => {
    if (!id) return;
    if (isPull) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ project: ProjectItem; milestones: MilestoneItem[]; tasks: TaskItem[] }>(`/projects/${id}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load])
  );

  useSocketEvents(['project:updated', 'project:milestone_created', 'task:updated', 'task:reviewed'], (payload?: { projectId?: string }) => {
    if (!payload?.projectId || payload.projectId === id) void load(true);
  });

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace((isAdmin ? '/(admin)/projects' : '/(worker)/projects') as never);
    }
  }, [isAdmin]);

  const openEditProject = async () => {
    try {
      const [tRes, wRes] = await Promise.all([
        apiRequest<TeamRef[]>('/teams'),
        apiRequest<{ items: UserProfile[] }>('/workforce?status=ACTIVE&limit=100'),
      ]);
      setMetaTeams(tRes || []);
      setMetaWorkers(wRes.items || []);
      setEditOpen(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to load teams/staff');
    }
  };

  const deleteProject = () => {
    if (!data) return;
    confirmAction(
      'Delete Project',
      `Permanently delete "${data.project.name}"? (Projects with existing tasks must be archived or have tasks removed first.)`,
      async () => {
        try {
          await apiRequest(`/projects/${data.project.id}`, { method: 'DELETE' });
          showSuccess('Project deleted');
          handleBack();
        } catch (err) {
          showError('Cannot delete', err instanceof Error ? err.message : 'Try archiving this project instead.');
        }
      }
    );
  };

  const addMilestone = async () => {
    if (!id || msTitle.trim().length < 2) {
      showError('Title required', 'Enter a milestone title.');
      return;
    }
    if (msDueDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(msDueDate.trim())) {
      showError('Invalid date', 'Use YYYY-MM-DD format.');
      return;
    }
    try {
      await apiRequest(`/projects/${id}/milestones`, {
        method: 'POST',
        body: {
          title: msTitle.trim(),
          status: 'PENDING',
          dueDate: msDueDate.trim() ? new Date(`${msDueDate.trim()}T18:00:00.000Z`).toISOString() : null,
        },
      });
      setMsModal(false);
      setMsTitle('');
      setMsDueDate('');
      showSuccess('Milestone added');
      await load(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to add milestone');
    }
  };

  const deleteMilestone = (ms: MilestoneItem) => {
    confirmAction('Delete Milestone', `Remove milestone "${ms.title}"?`, async () => {
      try {
        await apiRequest(`/projects/${id}/milestones/${ms.id}`, { method: 'DELETE' });
        showSuccess('Milestone removed');
        await load(true);
      } catch (err) {
        showError('Failed', err instanceof Error ? err.message : 'Unable to delete milestone');
      }
    });
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title={data?.project.projectId || 'Project'}
        subtitle={data?.project.name}
        showBack
        onBack={handleBack}
      />

      {loading && !data ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : data ? (
        <ScrollView
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          <GlassSurface strong borderRadius={Radii.xl} style={{ marginBottom: Spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <ProgressRing percent={data.project.progress} size={82} label="done" />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  <Badge label={humanize(data.project.category)} tone="primary" />
                  <Badge label={humanize(data.project.status)} tone={statusTone(data.project.status)} />
                </View>
                <Text style={[Typography.title, { color: palette.textPrimary }]}>{data.project.name}</Text>
                <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4 }]}>
                  Target: {data.project.endDate ? formatDate(data.project.endDate) : 'Not set'}
                  {data.project.clientName ? ` • ${data.project.clientName}` : ''}
                </Text>
              </View>
            </View>
            {data.project.description ? (
              <Text style={[Typography.body, { color: palette.textSecondary, marginTop: 12 }]}>{data.project.description}</Text>
            ) : null}
          </GlassSurface>

          {isAdmin ? (
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.lg }}>
              <Button title="Edit Project" variant="secondary" size="sm" icon="create-outline" onPress={() => void openEditProject()} style={{ flex: 1 }} />
              <Button title="Delete" variant="danger" size="sm" icon="trash-outline" onPress={deleteProject} style={{ flex: 1 }} />
            </View>
          ) : null}

          <SectionHeader
            title={`Milestones (${data.milestones.length})`}
            actionLabel={isAdmin ? '+ Add' : undefined}
            onAction={isAdmin ? () => setMsModal(true) : undefined}
          />
          {data.milestones.length === 0 ? (
            <Card style={{ marginBottom: Spacing.lg }}>
              <Text style={[Typography.caption, { color: palette.textTertiary }]}>No milestones configured.</Text>
            </Card>
          ) : (
            <View style={{ gap: Spacing.xs, marginBottom: Spacing.lg }}>
              {data.milestones.map((m) => (
                <Card key={m.id} padding={Spacing.md}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>{m.title}</Text>
                      <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                        {m.dueDate ? `Due ${formatShortDate(m.dueDate)}` : 'No due date'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Badge label={humanize(m.status)} tone={statusTone(m.status)} />
                      {isAdmin ? (
                        <Pressable onPress={() => deleteMilestone(m)} hitSlop={8}>
                          <Ionicons name="trash-outline" size={16} color={palette.danger} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                  {isAdmin && m.status !== 'COMPLETED' ? (
                    <Button
                      title="Mark Complete"
                      size="sm"
                      variant="outline"
                      style={{ marginTop: 8, alignSelf: 'flex-start' }}
                      onPress={async () => {
                        await apiRequest(`/projects/${id}/milestones/${m.id}`, { method: 'PATCH', body: { status: 'COMPLETED' } });
                        showSuccess('Milestone completed');
                        await load(true);
                      }}
                    />
                  ) : null}
                </Card>
              ))}
            </View>
          )}

          <SectionHeader title={`Tasks (${data.tasks.length})`} />
          {data.tasks.length === 0 ? (
            <Card>
              <Text style={[Typography.caption, { color: palette.textTertiary }]}>No tasks in this project yet.</Text>
            </Card>
          ) : (
            data.tasks.map((t) => (
              <Card key={t.id} padding={Spacing.md} style={{ marginBottom: Spacing.xs }} onPress={() => router.push(`/task/${t.id}` as never)}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>{t.title}</Text>
                    <Text style={[Typography.micro, { color: palette.textTertiary }]}>{t.taskId} • {t.basePoints} pts</Text>
                  </View>
                  <Badge label={humanize(t.status)} tone={statusTone(t.status)} />
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      ) : null}

      <Modal transparent visible={msModal} animationType="slide" onRequestClose={() => setMsModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Add Milestone</Text>
            <Input label="Title" placeholder="e.g., Production Model Freeze" value={msTitle} onChangeText={setMsTitle} />
            <Input label="Due Date (optional, YYYY-MM-DD)" placeholder="2027-01-30" value={msDueDate} onChangeText={setMsDueDate} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setMsModal(false)} style={{ flex: 1 }} />
              <Button title="Create" onPress={() => void addMilestone()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      <ProjectFormModal
        visible={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={() => load(true)}
        editingProject={data?.project || null}
        existingCategories={data?.project.category ? [data.project.category] : []}
        teams={metaTeams}
        workers={metaWorkers}
      />
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, padding: Spacing.xl },
});
