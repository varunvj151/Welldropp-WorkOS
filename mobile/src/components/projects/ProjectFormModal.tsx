import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Button, Chip, Input } from '../ui/CoreUI';
import { apiRequest } from '../../services/api';
import { useToast } from '../../store/ToastContext';
import { Radii, Spacing, Typography } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';
import { ProjectCategory, ProjectItem, ProjectStatus, TeamRef, UserProfile } from '../../types/domain';
import { humanize } from '../../utils/format';

const BUILTIN_PROJECT_CATEGORIES: ProjectCategory[] = [
  'CLIENT_SOFTWARE',
  'INTERNAL_SOFTWARE',
  'RESEARCH_AND_DEVELOPMENT',
  'COMPUTER_VISION',
  'AI_ML',
  'MAINTENANCE',
];

const PROJECT_STATUSES: ProjectStatus[] = [
  'PROPOSAL',
  'PLANNING',
  'ACTIVE',
  'ON_HOLD',
  'REVIEW',
  'COMPLETED',
  'ARCHIVED',
];

function normalizeCat(val: string): string {
  return (
    val
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'INTERNAL_SOFTWARE'
  );
}

interface ProjectFormModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  editingProject?: ProjectItem | null;
  existingCategories?: string[];
  teams?: TeamRef[];
  workers?: UserProfile[];
}

export function ProjectFormModal({
  visible,
  onClose,
  onSaved,
  editingProject,
  existingCategories = [],
  teams = [],
  workers = [],
}: ProjectFormModalProps) {
  const { palette, isDark } = useTheme();
  const { showSuccess, showError } = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clientName, setClientName] = useState('');
  const [category, setCategory] = useState('INTERNAL_SOFTWARE');
  const [customCategory, setCustomCategory] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('ACTIVE');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [selectedContributorIds, setSelectedContributorIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCustomCategory('');
    if (editingProject) {
      setName(editingProject.name || '');
      setDescription(editingProject.description || '');
      setClientName(editingProject.clientName || '');
      setCategory(editingProject.category || 'INTERNAL_SOFTWARE');
      setStatus(editingProject.status || 'ACTIVE');
      setStartDate(editingProject.startDate ? String(editingProject.startDate).slice(0, 10) : '');
      setEndDate(editingProject.endDate ? String(editingProject.endDate).slice(0, 10) : '');
      setSelectedTeamIds(
        (editingProject.assignedTeamIds || [])
          .map((t) => (typeof t === 'string' ? t : t.id || t._id || ''))
          .filter(Boolean)
      );
      setSelectedContributorIds(
        (editingProject.contributorIds || [])
          .map((u) => (typeof u === 'string' ? u : u.id || u._id || ''))
          .filter(Boolean)
      );
    } else {
      setName('');
      setDescription('');
      setClientName('');
      setCategory('INTERNAL_SOFTWARE');
      setStatus('ACTIVE');
      setStartDate(new Date().toISOString().slice(0, 10));
      setEndDate('');
      setSelectedTeamIds([]);
      setSelectedContributorIds([]);
    }
  }, [visible, editingProject]);

  const allCategories = useMemo(() => {
    const set = new Set<string>(BUILTIN_PROJECT_CATEGORIES);
    existingCategories.forEach((c) => c?.trim() && set.add(normalizeCat(c)));
    if (category?.trim()) set.add(normalizeCat(category));
    return Array.from(set);
  }, [existingCategories, category]);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const applyCustomCat = () => {
    if (!customCategory.trim()) return;
    setCategory(normalizeCat(customCategory));
    setCustomCategory('');
  };

  const handleSave = async () => {
    if (saving) return;
    if (name.trim().length < 2) {
      showError('Name required', 'Enter a project name (at least 2 characters).');
      return;
    }
    if (startDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) {
      showError('Invalid start date', 'Use YYYY-MM-DD format.');
      return;
    }
    if (endDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) {
      showError('Invalid target date', 'Use YYYY-MM-DD format.');
      return;
    }

    const body = {
      name: name.trim(),
      description: description.trim(),
      clientName: clientName.trim(),
      category: normalizeCat(category),
      status,
      startDate: startDate.trim() ? new Date(`${startDate.trim()}T00:00:00.000Z`).toISOString() : null,
      endDate: endDate.trim() ? new Date(`${endDate.trim()}T18:00:00.000Z`).toISOString() : null,
      assignedTeamIds: selectedTeamIds,
      contributorIds: selectedContributorIds,
    };

    setSaving(true);
    try {
      if (editingProject) {
        await apiRequest(`/projects/${editingProject.id}`, { method: 'PATCH', body });
        showSuccess('Project updated');
      } else {
        await apiRequest('/projects', { method: 'POST', body });
        showSuccess('Project launched');
      }
      onClose();
      await onSaved();
    } catch (err) {
      showError('Save failed', err instanceof Error ? err.message : 'Unable to save project');
    } finally {
      setSaving(false);
    }
  };

  const rowBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9';

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.modalBg, { backgroundColor: palette.overlay }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS !== 'web'}
      >
        <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated, borderColor: palette.border }]}>
          <View style={[styles.sheetHeader, { borderBottomColor: rowBorder }]}>
            <View style={{ flex: 1 }}>
              <Text style={[Typography.title, { color: palette.textPrimary }]}>
                {editingProject ? 'Edit Project' : 'New Project'}
              </Text>
              <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                {editingProject ? editingProject.projectId : 'Configure category, schedule & assigned teams'}
              </Text>
            </View>
            <Pressable onPress={onClose} style={[styles.closeBtn, { backgroundColor: fieldBg }]} hitSlop={8}>
              <Ionicons name="close" size={20} color={palette.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={{ flex: 1, minHeight: 0 }}
            contentContainerStyle={{ padding: Spacing.lg, paddingBottom: Spacing.xl }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Input label="Project Name" value={name} onChangeText={setName} placeholder="EdgeInspect v3" />
            <Input label="Description" value={description} onChangeText={setDescription} multiline placeholder="Scope & deliverables..." />
            <Input label="Client / Sponsor (optional)" value={clientName} onChangeText={setClientName} placeholder="Internal or client name" />

            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>STATUS</Text>
            <View style={styles.wrapRow}>
              {PROJECT_STATUSES.map((s) => (
                <Chip key={s} label={humanize(s)} active={status === s} onPress={() => setStatus(s)} />
              ))}
            </View>

            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>CATEGORY</Text>
            <View style={styles.wrapRow}>
              {allCategories.map((c) => (
                <Chip key={c} label={humanize(c)} active={normalizeCat(category) === c} onPress={() => setCategory(c)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.md }}>
              <TextInput
                value={customCategory}
                onChangeText={setCustomCategory}
                onSubmitEditing={applyCustomCat}
                placeholder="Add custom category..."
                placeholderTextColor={palette.textTertiary}
                style={[styles.inlineInput, { backgroundColor: fieldBg, color: palette.textPrimary, borderColor: rowBorder }]}
              />
              <Button title="Add" size="sm" onPress={applyCustomCat} />
            </View>

            <View style={styles.twoCol}>
              <View style={{ flexBasis: 0, flexGrow: 1, minWidth: 0 }}>
                <Input label="Start (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} placeholder="2026-12-28" />
              </View>
              <View style={{ flexBasis: 0, flexGrow: 1, minWidth: 0 }}>
                <Input label="Target (YYYY-MM-DD)" value={endDate} onChangeText={setEndDate} placeholder="2027-02-28" />
              </View>
            </View>

            {teams.length > 0 ? (
              <>
                <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>ASSIGNED TEAMS</Text>
                <View style={styles.wrapRow}>
                  {teams.map((t) => {
                    const tid = t.id || t._id || '';
                    return (
                      <Chip
                        key={tid}
                        label={t.name}
                        active={selectedTeamIds.includes(tid)}
                        onPress={() => toggleId(selectedTeamIds, tid, setSelectedTeamIds)}
                      />
                    );
                  })}
                </View>
              </>
            ) : null}

            {workers.length > 0 ? (
              <>
                <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>CONTRIBUTORS</Text>
                <View style={styles.wrapRow}>
                  {workers.map((w) => {
                    const uid = w.id || w._id || '';
                    return (
                      <Chip
                        key={uid}
                        label={w.fullName}
                        active={selectedContributorIds.includes(uid)}
                        onPress={() => toggleId(selectedContributorIds, uid, setSelectedContributorIds)}
                      />
                    );
                  })}
                </View>
              </>
            ) : null}
          </ScrollView>

          <View style={[styles.sheetFooter, { borderTopColor: rowBorder, backgroundColor: palette.surfaceElevated }]}>
            <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={editingProject ? 'Save Changes' : 'Launch Project'}
              loading={saving}
              disabled={saving}
              onPress={() => void handleSave()}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, width: '100%', alignItems: 'stretch', justifyContent: 'flex-end', overflow: 'hidden' },
  sheet: {
    width: '100%',
    maxWidth: '100%',
    height: '88%',
    maxHeight: '92%',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderTopWidth: 1,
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
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7, marginTop: Spacing.sm, marginBottom: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: Spacing.md },
  twoCol: { flexDirection: 'row', gap: 10, width: '100%' },
  inlineInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
});
