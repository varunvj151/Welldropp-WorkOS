import { validateSelection } from '../../src/services/evidence';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassSurface } from '../../src/components/glass/GlassComponents';
import { SprintLite, TaskFormModal } from '../../src/components/tasks/TaskFormModal';
import {
  Badge,
  Button,
  Card,
  Chip,
  ErrorState,
  Input,
  ProgressBar,
  SectionHeader,
} from '../../src/components/ui/CoreUI';
import { downloadAttachment, apiRequest, peekCachedGet } from '../../src/services/api';

import { enqueueMutation } from '../../src/services/offlineQueue';
import { useSocketEvents } from '../../src/services/socket';
import { assertCurrent, session } from '../../src/services/session';
import { useAuth } from '../../src/store/AuthContext';
import { useNetwork } from '../../src/store/NetworkContext';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ProjectItem, QualityRating, TaskItem, UserProfile } from '../../src/types/domain';
import { formatDate, formatRelativeTime, humanize, priorityTone, statusTone } from '../../src/utils/format';

function confirmAction(title: string, message: string, onConfirm: () => void, confirmLabel = 'Confirm') {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

interface TaskDetailPayload {
  task: TaskItem;
  subtasks: { id: string; title: string; status: 'TODO' | 'IN_PROGRESS' | 'DONE' }[];
  comments: { id: string; body: string; createdAt: string; authorId?: UserProfile }[];
  submissions: {
    id: string;
    summary: string;
    status: string;
    qualityRating?: string;
    awardedPoints?: number;
    reviewNotes?: string;
    createdAt: string;
    attachments?: { name: string; url: string }[];
    submittedBy?: UserProfile;
  }[];
  history: { id: string; fromStatus?: string; toStatus: string; note?: string; createdAt: string; changedBy?: UserProfile }[];
}

export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  const { user } = useAuth();
  const viewer = session();
  const { isConnected, refreshQueueCount } = useNetwork();
  const { showSuccess, showError, showToast } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const cachedInitial = id ? peekCachedGet<TaskDetailPayload>(`/tasks/${id}`) : null;
  const [detail, setDetail] = useState<TaskDetailPayload | null>(cachedInitial);
  const [loading, setLoading] = useState(!cachedInitial);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [subtaskText, setSubtaskText] = useState('');

  // Modals
  const [submitModal, setSubmitModal] = useState(false);
  const [submissionSummary, setSubmissionSummary] = useState('');
  const [evidenceLink, setEvidenceLink] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<{ name: string; url: string; mimeType: string; sizeBytes: number }[]>([]);

  const [blockerModal, setBlockerModal] = useState(false);
  const [blockerReason, setBlockerReason] = useState('');

  const [extModal, setExtModal] = useState(false);
  const [extDate, setExtDate] = useState(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [extReason, setExtReason] = useState('');

  const [reviewModal, setReviewModal] = useState(false);
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REVISION_REQUIRED' | 'REJECT'>('APPROVE');
  const [qualityRating, setQualityRating] = useState<QualityRating>('MEETS_EXPECTATIONS');
  const [reviewNotes, setReviewNotes] = useState('');

  // Admin Edit modal state
  const [editModal, setEditModal] = useState(false);
  const [metaProjects, setMetaProjects] = useState<ProjectItem[]>([]);
  const [metaWorkers, setMetaWorkers] = useState<UserProfile[]>([]);
  const [metaSprints, setMetaSprints] = useState<SprintLite[]>([]);

  const openEditModal = async () => {
    try {
      const [pRes, wRes, sRes] = await Promise.all([
        apiRequest<{ items: ProjectItem[] }>('/projects?limit=100'),
        apiRequest<{ items: UserProfile[] }>('/workforce?status=ACTIVE&limit=100'),
        apiRequest<SprintLite[]>('/sprints'),
      ]);
      setMetaProjects(pRes.items || []);
      setMetaWorkers(wRes.items || []);
      setMetaSprints(sRes || []);
      setEditModal(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to load form options');
    }
  };

  const duplicateTask = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const copy = await apiRequest<{ id: string; taskId: string }>(`/tasks/${detail.task.id}/duplicate`, {
        method: 'POST',
      });
      showSuccess('Task duplicated', `Created ${copy.taskId}`);
      router.push(`/task/${copy.id}` as never);
    } catch (err) {
      showError('Duplicate failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const cancelTask = () => {
    if (!detail) return;
    confirmAction(
      'Cancel Task',
      `Mark "${detail.task.title}" as Cancelled?`,
      async () => {
        setBusy(true);
        try {
          await apiRequest(`/tasks/${detail.task.id}`, {
            method: 'PATCH',
            body: { status: 'CANCELLED' },
          });
          showSuccess('Task cancelled');
          await load(true);
        } catch (err) {
          showError('Cancel failed', err instanceof Error ? err.message : 'Try again');
        } finally {
          setBusy(false);
        }
      },
      'Cancel Task'
    );
  };

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace((isAdmin ? '/(admin)/tasks' : '/(worker)/tasks') as never);
    }
  }, [isAdmin]);

  const deleteTask = () => {
    if (!detail) return;
    confirmAction(
      'Delete Task',
      `Permanently delete ${detail.task.taskId} ("${detail.task.title}")? This cannot be undone.`,
      async () => {
        setBusy(true);
        try {
          await apiRequest(`/tasks/${detail.task.id}`, { method: 'DELETE' });
          showSuccess('Task deleted');
          handleBack();
        } catch (err) {
          showError('Cannot delete', err instanceof Error ? err.message : 'Try again');
        } finally {
          setBusy(false);
        }
      },
      'Delete'
    );
  };

  const load = useCallback(async (isPull = false) => {
    if (!id) return;
    const cached = peekCachedGet<TaskDetailPayload>(`/tasks/${id}`);
    if (isPull || cached) setRefreshing(isPull);
    else setLoading(true);
    setError('');
    try {
      const res = await apiRequest<TaskDetailPayload>(`/tasks/${id}`);
      setDetail(res);
    } catch (err) {
      if (!cached) setError(err instanceof Error ? err.message : 'Unable to load task');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useSocketEvents(
    ['task:updated', 'task:comment', 'task:reviewed', 'task:blocker'],
    (payload?: { taskId?: string }) => {
      if (!payload?.taskId || payload.taskId === id) void load(true);
    }
  );

  const updateProgress = async (updates: { status?: string; progress?: number; checklist?: TaskItem['checklist'] }) => {
    if (!detail) return;
    setBusy(true);
    try {
      await apiRequest(`/tasks/${detail.task.id}/progress`, { method: 'PATCH', body: updates });
      showSuccess('Task updated');
      await load(true);
    } catch (err) {
      showError('Update failed', err instanceof Error ? err.message : 'Unable to update task');
    } finally {
      setBusy(false);
    }
  };

  const uploadEvidenceAsset = async (
    uri: string,
    name: string,
    mimeType: string,
    webFile?: File | Blob
  ) => {
    const form = new FormData();
    form.append('folder', 'evidence');
    if (Platform.OS === 'web') {
      if (webFile) {
        form.append('file', webFile, name);
      } else {
        if (!/^(blob|data):/.test(uri)) throw new Error('Select a local file');
        const resp = await fetch(uri, { redirect: 'error', credentials: 'omit' });
        const blob = await resp.blob();
        form.append('file', blob, name);
      }
    } else {
      if (!/^(file|content):/.test(uri)) throw new Error('Select a local file');
      form.append('file', new File(uri), name);
    }
    assertCurrent(viewer);
    const stored = await apiRequest<{ url: string; originalName: string; mimeType: string; sizeBytes: number }>(
      '/files/upload',
      { method: 'POST', body: form }
    );
    setUploadedFiles((prev) => [
      ...prev,
      { name: stored.originalName, url: stored.url, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes },
    ]);
    showSuccess('File attached', stored.originalName);
  };

  const pickImage = async () => {
    try {
      setBusy(true);
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: true,
      });
      if (!res.canceled && res.assets.length > 0) {
        assertCurrent(viewer);
        validateSelection(uploadedFiles.length, res.assets.map(asset => asset.fileSize));
        for (const raw of res.assets) {
          const asset = raw as typeof raw & { file?: File };
          await uploadEvidenceAsset(
            asset.uri,
            asset.fileName || asset.file?.name || `evidence-${Date.now()}.jpg`,
            asset.mimeType || asset.file?.type || 'image/jpeg',
            asset.file
          );
        }
        if (res.assets.length > 1) {
          showSuccess(`${res.assets.length} images attached`);
        }
      }
    } catch (err) {
      if (session() === viewer) showError('Image attachment failed', err instanceof Error ? err.message : 'Unable to select or upload images');
    } finally {
      setBusy(false);
    }
  };

  const pickDocument = async () => {
    try {
      setBusy(true);
      const res = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (!res.canceled && res.assets.length > 0) {
        assertCurrent(viewer);
        validateSelection(uploadedFiles.length, res.assets.map(asset => asset.size));
        for (const raw of res.assets) {
          const asset = raw as typeof raw & { file?: File };
          await uploadEvidenceAsset(
            asset.uri,
            asset.name,
            asset.mimeType || asset.file?.type || 'application/pdf',
            asset.file
          );
        }
        if (res.assets.length > 1) {
          showSuccess(`${res.assets.length} documents attached`);
        }
      }
    } catch (err) {
      if (session() === viewer) showError('Document attachment failed', err instanceof Error ? err.message : 'Unable to select or upload documents');
    } finally {
      setBusy(false);
    }
  };

  const openAttachment = async (att: { name: string; url: string }) => {
    if (!att.url) return;
    try {
      const bytes = await downloadAttachment(att.url);
      const name = att.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
      }
      const downloaded = new File(Paths.cache, 'workos-' + Date.now() + '-' + name);
      downloaded.create();
      try {
        downloaded.write(new Uint8Array(bytes));
        const canShare = await Sharing.isAvailableAsync();
        assertCurrent(viewer);
        if (canShare) {
          await Sharing.shareAsync(downloaded.uri, { dialogTitle: att.name });
        } else {
          await Linking.openURL(downloaded.uri);
        }
      } finally {
        if (downloaded.exists) downloaded.delete();
      }
    } catch (err) {
      showError('Unable to open file', err instanceof Error ? err.message : 'Try again');
    }
  };

  const submissionAttempt = useRef({ payload: '', key: '' });
  const submitWork = async () => {
    if (!detail || submissionSummary.trim().length < 5) {
      showError('Summary required', 'Describe your completed work (at least 5 characters).');
      return;
    }
    const payload = {
      summary: submissionSummary.trim(),
      evidenceLinks: evidenceLink.trim() ? [evidenceLink.trim()] : [],
      attachments: uploadedFiles,
    };

    const serialized = JSON.stringify([detail.task.id, payload]);
    if (submissionAttempt.current.payload !== serialized)
      submissionAttempt.current = { payload: serialized, key: 'sub_' + Date.now() + '_' + detail.task.id };
    if (!isConnected) {
      await enqueueMutation({
        idempotencyKey: submissionAttempt.current.key,
        endpoint: `/tasks/${detail.task.id}/submit`,
        method: 'POST',
        body: payload,
        description: `Submit ${detail.task.taskId}`,
      });
      await refreshQueueCount();
      setSubmitModal(false);
      setSubmissionSummary('');
      showToast({
        title: 'Queued for Sync',
        body: 'You are offline. Submission will sync automatically when online — not yet accepted by server.',
        tone: 'warning',
      });
      return;
    }

    setBusy(true);
    try {
      await apiRequest(`/tasks/${detail.task.id}/submit`, {
        method: 'POST',
        body: { ...payload, idempotencyKey: submissionAttempt.current.key },
      });
      setSubmitModal(false);
      setSubmissionSummary('');
      setEvidenceLink('');
      submissionAttempt.current = { payload: '', key: '' };
      setUploadedFiles([]);
      showSuccess('Submitted for Review', 'An administrator will review your work shortly.');
      await load(true);
    } catch (err) {
      showError('Submission failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const submitBlocker = async () => {
    if (!detail || blockerReason.trim().length < 3) return;
    setBusy(true);
    try {
      await apiRequest(`/tasks/${detail.task.id}/blocker`, { method: 'POST', body: { reason: blockerReason.trim() } });
      setBlockerModal(false);
      setBlockerReason('');
      showSuccess('Blocker Reported', 'Administrators have been alerted.');
      await load(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const submitExtension = async () => {
    if (!detail || extReason.trim().length < 5) return;
    setBusy(true);
    try {
      await apiRequest(`/tasks/${detail.task.id}/extension-request`, {
        method: 'POST',
        body: { requestedDeadline: new Date(extDate).toISOString(), reason: extReason.trim() },
      });
      setExtModal(false);
      setExtReason('');
      showSuccess('Extension Requested');
      await load(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ earnedPoints: number }>(`/tasks/${detail.task.id}/review`, {
        method: 'POST',
        body: {
          submissionId: detail.submissions.find(s => s.status === 'PENDING_REVIEW')?.id,
          decision: reviewDecision,
          qualityRating: reviewDecision === 'APPROVE' ? qualityRating : 'NOT_ACCEPTED',
          reviewNotes: reviewNotes.trim(),
        },
      });
      setReviewModal(false);
      setReviewNotes('');
      showSuccess(
        reviewDecision === 'APPROVE' ? `Approved (+${res.earnedPoints} pts)` : 'Review Recorded',
        'Score ledger and notifications updated.'
      );
      await load(true);
    } catch (err) {
      showError('Review failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const postComment = async () => {
    if (!detail || !commentText.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/tasks/${detail.task.id}/comments`, { method: 'POST', body: { body: commentText.trim() } });
      setCommentText('');
      await load(true);
    } catch (err) {
      showError('Comment failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(false);
    }
  };

  const addSubtask = async () => {
    if (!detail || !subtaskText.trim()) return;
    try {
      await apiRequest(`/tasks/${detail.task.id}/subtasks`, { method: 'POST', body: { title: subtaskText.trim() } });
      setSubtaskText('');
      await load(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Try again');
    }
  };

  const task = detail?.task;
  const projectObj = typeof task?.projectId === 'object' ? task.projectId : null;

  return (
    <AmbientBackdrop>
      <GlassHeader
        title={task?.taskId || 'Task Details'}
        subtitle={projectObj?.name || ''}
        showBack
        onBack={handleBack}
        rightAction={
          isAdmin && task ? (
            <Pressable
              onPress={() => setActionsMenuOpen(true)}
              hitSlop={10}
              accessibilityLabel="Task options"
              style={[
                styles.morePill,
                {
                  backgroundColor: palette.surfaceMuted,
                  borderColor: palette.glassBorder,
                },
              ]}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={palette.textPrimary} />
            </Pressable>
          ) : undefined
        }
      />

      {loading && !detail ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : error && !detail ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : task ? (
        <ScrollView
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          <GlassSurface strong borderRadius={Radii.xl} style={{ marginBottom: Spacing.lg }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <Badge label={humanize(task.status)} tone={statusTone(task.status)} />
              <Badge label={humanize(task.priority)} tone={priorityTone(task.priority)} />
              <Badge label={`${task.basePoints} base pts`} tone="secondary" />
              {task.earnedPoints !== null && task.earnedPoints !== undefined ? (
                <Badge label={`Earned ${task.earnedPoints} pts`} tone="success" />
              ) : null}
            </View>
            <Text style={[Typography.title, { color: palette.textPrimary }]}>{task.title}</Text>
            {task.description ? (
              <Text style={[Typography.body, { color: palette.textSecondary, marginTop: 8 }]}>
                {task.description}
              </Text>
            ) : null}
            <View style={{ marginTop: Spacing.md }}>
              <View style={styles.rowBetween}>
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>Progress</Text>
                <Text style={[Typography.caption, { color: palette.primary, fontWeight: '700' }]}>{task.progress}%</Text>
              </View>
              <View style={{ marginTop: 6 }}>
                <ProgressBar value={task.progress} height={9} />
              </View>
              {task.status !== 'COMPLETED' ? (
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
                  {[25, 50, 75, 90].map((pct) => (
                    <Chip
                      key={pct}
                      label={`${pct}%`}
                      active={task.progress === pct}
                      onPress={() => void updateProgress({ progress: pct, status: task.status === 'ASSIGNED' || task.status === 'ACCEPTED' ? 'IN_PROGRESS' : undefined })}
                    />
                  ))}
                </View>
              ) : null}
            </View>
            <View style={styles.metaGrid}>
              <Text style={[Typography.caption, { color: palette.textTertiary }]}>Due: {formatDate(task.deadline)}</Text>
              <Text style={[Typography.caption, { color: palette.textTertiary }]}>Est: {task.estimatedHours}h • {humanize(task.complexity)}</Text>
            </View>
          </GlassSurface>

          {/* Action Bar (Apple-style hierarchy: primary action + subtle secondary pills; admin actions in header ••• sheet) */}
          <View style={styles.actionRow}>
            {task.status === 'ASSIGNED' ? (
              <Button title="Accept" icon="checkmark" onPress={() => void updateProgress({ status: 'ACCEPTED' })} style={{ flex: 1 }} />
            ) : null}
            {['ACCEPTED', 'ASSIGNED', 'REVISION_REQUIRED'].includes(task.status) ? (
              <Button title="Start Work" icon="play" onPress={() => void updateProgress({ status: 'IN_PROGRESS', progress: Math.max(task.progress, 10) })} style={{ flex: 1 }} />
            ) : null}
            {!['COMPLETED', 'CANCELLED'].includes(task.status) && !isAdmin ? (
              <Button title="Submit Work" variant="success" icon="cloud-upload-outline" onPress={() => setSubmitModal(true)} style={{ flex: 1 }} />
            ) : null}
            {isAdmin && task.status !== 'COMPLETED' ? (
              <Button title="Review & Score" variant="success" icon="shield-checkmark-outline" onPress={() => setReviewModal(true)} style={{ flex: 1 }} />
            ) : null}
          </View>

          {!['COMPLETED', 'CANCELLED'].includes(task.status) ? (
            <View style={styles.quickActionRow}>
              <Pressable
                onPress={() => setBlockerModal(true)}
                style={[styles.quickActionPill, { backgroundColor: palette.surfaceMuted, borderColor: palette.borderSubtle }]}
              >
                <Ionicons name="warning-outline" size={16} color={palette.warning} />
                <Text style={[Typography.caption, { color: palette.textPrimary, fontWeight: '600' }]}>
                  Report Blocker
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setExtModal(true)}
                style={[styles.quickActionPill, { backgroundColor: palette.surfaceMuted, borderColor: palette.borderSubtle }]}
              >
                <Ionicons name="calendar-outline" size={16} color={palette.primary} />
                <Text style={[Typography.caption, { color: palette.textPrimary, fontWeight: '600' }]}>
                  Extend Deadline
                </Text>
              </Pressable>
            </View>
          ) : null}

          {task.blocker && !task.blocker.resolved ? (
            <Card style={{ marginTop: Spacing.md, borderColor: palette.danger, backgroundColor: palette.dangerSoft }}>
              <Text style={[Typography.bodySemi, { color: palette.danger }]}>Active Blocker</Text>
              <Text style={[Typography.body, { color: palette.textPrimary, marginTop: 4 }]}>{task.blocker.reason}</Text>
              {isAdmin ? (
                <Button
                  title="Mark Resolved"
                  variant="success"
                  size="sm"
                  style={{ marginTop: 10, alignSelf: 'flex-start' }}
                  onPress={async () => {
                    await apiRequest(`/tasks/${task.id}/blocker/resolve`, { method: 'POST', body: { resolutionNote: 'Resolved by admin' } });
                    await load(true);
                  }}
                />
              ) : null}
            </Card>
          ) : null}

          {/* Admin Extension Decisions */}
          {isAdmin && (task.extensionRequests || []).filter((e) => e.status === 'PENDING').length > 0 ? (
            <Card style={{ marginTop: Spacing.md, borderColor: palette.warning }}>
              <Text style={[Typography.bodySemi, { color: palette.warning }]}>Pending Extension Request</Text>
              {task.extensionRequests!.filter((e) => e.status === 'PENDING').map((reqItem) => (
                <View key={reqItem._id} style={{ marginTop: 8 }}>
                  <Text style={[Typography.body, { color: palette.textPrimary }]}>
                    New deadline: {formatDate(reqItem.requestedDeadline)} — {reqItem.reason}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <Button
                      title="Approve"
                      variant="success"
                      size="sm"
                      onPress={async () => {
                        await apiRequest(`/tasks/${task.id}/extension-request/${reqItem._id}/decide`, { method: 'POST', body: { decision: 'APPROVED' } });
                        await load(true);
                      }}
                    />
                    <Button
                      title="Reject"
                      variant="danger"
                      size="sm"
                      onPress={async () => {
                        await apiRequest(`/tasks/${task.id}/extension-request/${reqItem._id}/decide`, { method: 'POST', body: { decision: 'REJECTED' } });
                        await load(true);
                      }}
                    />
                  </View>
                </View>
              ))}
            </Card>
          ) : null}

          {/* Checklist */}
          <View style={{ marginTop: Spacing.xl }}>
            <SectionHeader title="Checklist" />
            <Card padding={Spacing.md}>
              {(task.checklist || []).length === 0 ? (
                <Text style={[Typography.caption, { color: palette.textTertiary }]}>No checklist items.</Text>
              ) : (
                task.checklist.map((item, idx) => (
                  <Pressable
                    key={idx}
                    style={styles.checkRow}
                    onPress={() => {
                      const next = task.checklist.map((c, i) => (i === idx ? { ...c, completed: !c.completed } : c));
                      void updateProgress({ checklist: next });
                    }}
                  >
                    <Ionicons
                      name={item.completed ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={item.completed ? palette.success : palette.textTertiary}
                    />
                    <Text
                      style={[
                        Typography.body,
                        {
                          color: item.completed ? palette.textTertiary : palette.textPrimary,
                          textDecorationLine: item.completed ? 'line-through' : 'none',
                          flex: 1,
                        },
                      ]}
                    >
                      {item.text}
                    </Text>
                  </Pressable>
                ))
              )}
            </Card>
          </View>

          {/* Subtasks */}
          <View style={{ marginTop: Spacing.xl }}>
            <SectionHeader title="Subtasks" />
            <Card padding={Spacing.md}>
              {detail.subtasks.map((s) => (
                <Pressable
                  key={s.id}
                  style={styles.checkRow}
                  onPress={async () => {
                    await apiRequest(`/tasks/${task.id}/subtasks/${s.id}`, {
                      method: 'PATCH',
                      body: { status: s.status === 'DONE' ? 'TODO' : 'DONE' },
                    });
                    await load(true);
                  }}
                >
                  <Ionicons
                    name={s.status === 'DONE' ? 'checkmark-circle' : 'ellipse-outline'}
                    size={20}
                    color={s.status === 'DONE' ? palette.success : palette.textTertiary}
                  />
                  <Text style={[Typography.body, { color: palette.textPrimary, flex: 1 }]}>{s.title}</Text>
                </Pressable>
              ))}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Input placeholder="Add subtask..." value={subtaskText} onChangeText={setSubtaskText} style={{ minHeight: 38 }} />
                </View>
                <Button title="Add" size="sm" onPress={() => void addSubtask()} style={{ marginBottom: Spacing.md }} />
              </View>
            </Card>
          </View>

          {/* Submissions */}
          {detail.submissions.length > 0 ? (
            <View style={{ marginTop: Spacing.xl }}>
              <SectionHeader title="Submissions & Reviews" />
              {detail.submissions.map((sub) => (
                <Card key={sub.id} padding={Spacing.md} style={{ marginBottom: Spacing.xs }}>
                  <View style={styles.rowBetween}>
                    <Badge label={humanize(sub.status)} tone={statusTone(sub.status)} />
                    <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                      {formatRelativeTime(sub.createdAt)}
                    </Text>
                  </View>
                  <Text style={[Typography.body, { color: palette.textPrimary, marginTop: 6 }]}>{sub.summary}</Text>
                  {(sub.attachments || []).length > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {(sub.attachments || []).map((att, idx) => (
                        <Pressable
                          key={idx}
                          onPress={() => void openAttachment(att)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: Radii.pill,
                            backgroundColor: palette.primarySoft,
                          }}
                        >
                          <Ionicons name="attach-outline" size={14} color={palette.primary} />
                          <Text style={[Typography.micro, { color: palette.primary, maxWidth: 180 }]} numberOfLines={1}>
                            {att.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  {sub.reviewNotes ? (
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4 }]}>
                      Reviewer note: {sub.reviewNotes}
                    </Text>
                  ) : null}
                  {sub.awardedPoints ? (
                    <Text style={[Typography.caption, { color: palette.success, fontWeight: '700', marginTop: 4 }]}>
                      Awarded: +{sub.awardedPoints} pts ({humanize(sub.qualityRating)})
                    </Text>
                  ) : null}
                </Card>
              ))}
            </View>
          ) : null}

          {/* Comments */}
          <View style={{ marginTop: Spacing.xl }}>
            <SectionHeader title={`Discussion (${detail.comments.length})`} />
            <Card padding={Spacing.md}>
              {detail.comments.map((c) => (
                <View key={c.id} style={[styles.commentBox, { borderBottomColor: palette.borderSubtle }]}>
                  <View style={styles.rowBetween}>
                    <Text style={[Typography.caption, { color: palette.primary, fontWeight: '700' }]}>
                      {c.authorId?.fullName || 'Team Member'}
                    </Text>
                    <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                      {formatRelativeTime(c.createdAt)}
                    </Text>
                  </View>
                  <Text style={[Typography.body, { color: palette.textPrimary, marginTop: 2 }]}>{c.body}</Text>
                </View>
              ))}
              <View style={{ marginTop: 10 }}>
                <Input placeholder="Write a comment..." value={commentText} onChangeText={setCommentText} multiline />
                <Button title="Post Comment" icon="send-outline" loading={busy} onPress={() => void postComment()} fullWidth size="sm" />
              </View>
            </Card>
          </View>
        </ScrollView>
      ) : null}

      {/* Submit Work Modal */}
      <Modal transparent visible={submitModal} animationType="slide" onRequestClose={() => setSubmitModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Submit Completed Work</Text>
            <Input label="Work Summary" placeholder="Summarize deliverables & test results..." multiline value={submissionSummary} onChangeText={setSubmissionSummary} />
            <Input label="Evidence / PR / Artifact Link (optional)" placeholder="https://..." autoCapitalize="none" value={evidenceLink} onChangeText={setEvidenceLink} />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <Button title="Attach Image" variant="secondary" size="sm" icon="image-outline" disabled={busy} onPress={() => void pickImage()} style={{ flex: 1 }} />
              <Button title="Attach Doc" variant="secondary" size="sm" icon="document-attach-outline" disabled={busy} onPress={() => void pickDocument()} style={{ flex: 1 }} />
            </View>
            {uploadedFiles.map((f, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={[Typography.micro, { color: palette.success, flex: 1 }]} numberOfLines={1}>✓ {f.name}</Text>
                <Pressable onPress={() => setUploadedFiles((prev) => prev.filter((_, idx) => idx !== i))} hitSlop={8}>
                  <Ionicons name="close-circle" size={16} color={palette.textTertiary} />
                </Pressable>
              </View>
            ))}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setSubmitModal(false)} style={{ flex: 1 }} />
              <Button title="Submit" variant="success" loading={busy} onPress={() => void submitWork()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Blocker Modal */}
      <Modal transparent visible={blockerModal} animationType="slide" onRequestClose={() => setBlockerModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Report Blocker</Text>
            <Input label="Reason" placeholder="Explain what is blocking progress..." multiline value={blockerReason} onChangeText={setBlockerReason} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setBlockerModal(false)} style={{ flex: 1 }} />
              <Button title="Alert Admin" variant="danger" loading={busy} onPress={() => void submitBlocker()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Extension Request Modal */}
      <Modal transparent visible={extModal} animationType="slide" onRequestClose={() => setExtModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Request Extension</Text>
            <Input label="Requested Deadline (YYYY-MM-DD)" value={extDate} onChangeText={setExtDate} />
            <Input label="Reason" placeholder="Why is extra time needed?" multiline value={extReason} onChangeText={setExtReason} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setExtModal(false)} style={{ flex: 1 }} />
              <Button title="Send Request" loading={busy} onPress={() => void submitExtension()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Admin Review & Quality Scoring Modal */}
      <Modal transparent visible={reviewModal} animationType="slide" onRequestClose={() => setReviewModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Review & Score Task</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {(['APPROVE', 'REVISION_REQUIRED', 'REJECT'] as const).map((d) => (
                <Chip key={d} label={humanize(d)} active={reviewDecision === d} onPress={() => setReviewDecision(d)} />
              ))}
            </View>
            {reviewDecision === 'APPROVE' ? (
              <>
                <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 8 }]}>
                  Quality Rating (Earned = {task?.basePoints || 0} × factor)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {(
                    [
                      { k: 'EXCELLENT', label: 'Excellent (1.10x)' },
                      { k: 'MEETS_EXPECTATIONS', label: 'Meets (1.00x)' },
                      { k: 'MINOR_CORRECTIONS', label: 'Minor Corr. (0.80x)' },
                    ] as const
                  ).map((q) => (
                    <Chip key={q.k} label={q.label} active={qualityRating === q.k} onPress={() => setQualityRating(q.k)} />
                  ))}
                </View>
              </>
            ) : null}
            <Input label="Review Notes" placeholder="Feedback for the employee..." multiline value={reviewNotes} onChangeText={setReviewNotes} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setReviewModal(false)} style={{ flex: 1 }} />
              <Button title="Confirm Review" variant="success" loading={busy} onPress={() => void submitReview()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
      {/* Admin Edit Task Modal */}
      <TaskFormModal
        visible={editModal}
        onClose={() => setEditModal(false)}
        onSaved={() => load(true)}
        editingTask={task || null}
        projects={metaProjects}
        workers={metaWorkers}
        sprints={metaSprints}
        existingCategories={task?.category ? [task.category] : []}
      />
      {/* Apple-style Task Options Action Sheet */}
      <Modal
        transparent
        visible={actionsMenuOpen}
        animationType="fade"
        onRequestClose={() => setActionsMenuOpen(false)}
      >
        <Pressable
          style={[styles.actionSheetBackdrop, { backgroundColor: palette.overlay }]}
          onPress={() => setActionsMenuOpen(false)}
        >
          <View style={styles.actionSheetContainer}>
            <View style={[styles.actionSheetGroup, { backgroundColor: palette.surfaceElevated, borderColor: palette.glassBorder }]}>
              {task ? (
                <View style={[styles.actionSheetHeader, { borderBottomColor: palette.borderSubtle }]}>
                  <Text style={[Typography.micro, { color: palette.textTertiary, letterSpacing: 0.6 }]}>
                    {task.taskId}
                  </Text>
                  <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                    {task.title}
                  </Text>
                </View>
              ) : null}
              <Pressable
                style={[styles.actionSheetItem, { borderBottomColor: palette.borderSubtle }]}
                onPress={() => {
                  setActionsMenuOpen(false);
                  void openEditModal();
                }}
              >
                <Ionicons name="create-outline" size={20} color={palette.primary} />
                <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>Edit Task</Text>
              </Pressable>
              <Pressable
                style={[styles.actionSheetItem, { borderBottomColor: palette.borderSubtle }]}
                onPress={() => {
                  setActionsMenuOpen(false);
                  void duplicateTask();
                }}
              >
                <Ionicons name="copy-outline" size={20} color={palette.primary} />
                <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>Duplicate Task</Text>
              </Pressable>
              {task && !['COMPLETED', 'CANCELLED'].includes(task.status) ? (
                <Pressable
                  style={[styles.actionSheetItem, { borderBottomColor: palette.borderSubtle }]}
                  onPress={() => {
                    setActionsMenuOpen(false);
                    cancelTask();
                  }}
                >
                  <Ionicons name="ban-outline" size={20} color={palette.warning} />
                  <Text style={[Typography.bodySemi, { color: palette.warning }]}>Cancel Task</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={[styles.actionSheetItem, { borderBottomWidth: 0 }]}
                onPress={() => {
                  setActionsMenuOpen(false);
                  deleteTask();
                }}
              >
                <Ionicons name="trash-outline" size={20} color={palette.danger} />
                <Text style={[Typography.bodySemi, { color: palette.danger }]}>Delete Task</Text>
              </Pressable>
            </View>
            <Pressable
              style={[styles.actionSheetCancel, { backgroundColor: palette.surfaceElevated, borderColor: palette.glassBorder }]}
              onPress={() => setActionsMenuOpen(false)}
            >
              <Text style={[Typography.bodySemi, { color: palette.primary }]}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metaGrid: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.md },
  actionRow: { flexDirection: 'row', gap: 10 },
  quickActionRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  quickActionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  morePill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionSheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  actionSheetContainer: {
    gap: 10,
  },
  actionSheetGroup: {
    borderRadius: Radii.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  actionSheetHeader: {
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionSheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 15,
    paddingHorizontal: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionSheetCancel: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: Radii.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  commentBox: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, padding: Spacing.xl },
});
