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
import { Avatar, Badge, Button, Chip, Input } from '../ui/CoreUI';
import { apiRequest } from '../../services/api';
import { useToast } from '../../store/ToastContext';
import { Radii, Spacing, Typography } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';
import { ComplexityLevel, ProjectItem, TaskItem, TaskPriority, UserProfile } from '../../types/domain';
import { humanize } from '../../utils/format';

export const BUILTIN_CATEGORIES = [
  'SOFTWARE_DEV',
  'RESEARCH',
  'COMPUTER_VISION',
  'AI_ML',
  'QA_TESTING',
  'DEVOPS',
  'DESIGN',
  'DOCUMENTATION',
  'MAINTENANCE',
] as const;

const COMPLEXITY_PRESETS: { key: ComplexityLevel; label: string; points: number }[] = [
  { key: 'VERY_LOW', label: 'V. Low', points: 5 },
  { key: 'LOW', label: 'Low', points: 10 },
  { key: 'MEDIUM', label: 'Med', points: 25 },
  { key: 'HIGH', label: 'High', points: 50 },
  { key: 'VERY_HIGH', label: 'V. High', points: 100 },
];

export interface SprintLite {
  id: string;
  name: string;
  status: string;
  projectId?: { _id?: string; id?: string; name?: string } | string;
}

interface TaskFormModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  editingTask?: TaskItem | null;
  projects: ProjectItem[];
  workers: UserProfile[];
  sprints: SprintLite[];
  existingCategories?: string[];
  defaultProjectId?: string;
}

type PickerType = null | 'PROJECT' | 'ASSIGNEES' | 'CATEGORY' | 'SPRINT';

function normalizeCat(val: string): string {
  return (
    val
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'SOFTWARE_DEV'
  );
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function extractRefId(ref: unknown): string {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  if (typeof ref === 'object') {
    const obj = ref as { id?: string; _id?: string };
    return obj.id || obj._id || '';
  }
  return '';
}

export function TaskFormModal({
  visible,
  onClose,
  onSaved,
  editingTask,
  projects,
  workers,
  sprints,
  existingCategories = [],
  defaultProjectId = '',
}: TaskFormModalProps) {
  const { palette, isDark } = useTheme();
  const { showSuccess, showError } = useToast();

  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [projectId, setProjectId] = useState('');
  const [sprintId, setSprintId] = useState('');
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [primaryAssigneeId, setPrimaryAssigneeId] = useState('');
  const [category, setCategory] = useState('SOFTWARE_DEV');
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [complexity, setComplexity] = useState<ComplexityLevel>('MEDIUM');
  const [basePointsText, setBasePointsText] = useState('25');
  const [estimatedHoursText, setEstimatedHoursText] = useState('4');
  const [deadline, setDeadline] = useState('');
  const [checklist, setChecklist] = useState<{ text: string; completed: boolean }[]>([]);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [saving, setSaving] = useState(false);

  const [picker, setPicker] = useState<PickerType>(null);
  const [pickerQuery, setPickerQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    setPicker(null);
    setPickerQuery('');
    setCustomCategoryInput('');
    setNewCheckItem('');

    if (editingTask) {
      setTitle(editingTask.title || '');
      setDesc(editingTask.description || '');
      setProjectId(extractRefId(editingTask.projectId));
      setSprintId(extractRefId(editingTask.sprintId));
      const ids = Array.from(
        new Set(
          (editingTask.assigneeIds || [])
            .map((a) => extractRefId(a))
            .filter(Boolean)
        )
      );
      const prim = extractRefId(editingTask.primaryAssigneeId);
      if (prim && !ids.includes(prim)) ids.unshift(prim);
      setAssigneeIds(ids);
      setPrimaryAssigneeId(prim || ids[0] || '');
      setCategory(editingTask.category || 'SOFTWARE_DEV');
      setPriority(editingTask.priority || 'MEDIUM');
      setComplexity(editingTask.complexity || 'MEDIUM');
      setBasePointsText(String(editingTask.basePoints ?? 25));
      setEstimatedHoursText(String(editingTask.estimatedHours ?? 4));
      setDeadline(editingTask.deadline ? String(editingTask.deadline).slice(0, 10) : '');
      setChecklist((editingTask.checklist || []).map((c) => ({ text: c.text, completed: Boolean(c.completed) })));
    } else {
      setTitle('');
      setDesc('');
      setProjectId(defaultProjectId || '');
      setSprintId('');
      setAssigneeIds([]);
      setPrimaryAssigneeId('');
      setCategory('SOFTWARE_DEV');
      setPriority('MEDIUM');
      setComplexity('MEDIUM');
      setBasePointsText('25');
      setEstimatedHoursText('4');
      setDeadline(addDaysIso(7));
      setChecklist([]);
    }
  }, [visible, editingTask, defaultProjectId]);

  const allCategories = useMemo(() => {
    const merged = new Set<string>([...BUILTIN_CATEGORIES]);
    existingCategories.forEach((c) => {
      if (c?.trim()) merged.add(normalizeCat(c));
    });
    if (category?.trim()) merged.add(normalizeCat(category));
    return Array.from(merged);
  }, [existingCategories, category]);

  const selectedProject = projects.find((p) => (p.id || p._id) === projectId);
  const selectedSprint = sprints.find((s) => s.id === sprintId);

  const projectSprints = useMemo(() => {
    if (!projectId) return sprints;
    return sprints.filter((s) => {
      const spId = extractRefId(s.projectId);
      return !spId || spId === projectId;
    });
  }, [sprints, projectId]);

  const assigneeSummary = useMemo(() => {
    if (assigneeIds.length === 0) return 'Unassigned';
    const names = assigneeIds
      .map((id) => workers.find((w) => (w.id || w._id) === id)?.fullName)
      .filter(Boolean) as string[];
    if (names.length === 0) return `${assigneeIds.length} selected`;
    if (names.length === 1) return names[0];
    return `${names[0]} +${names.length - 1}`;
  }, [assigneeIds, workers]);

  const toggleAssignee = (uid: string) => {
    setAssigneeIds((prev) => {
      if (prev.includes(uid)) {
        const next = prev.filter((id) => id !== uid);
        if (primaryAssigneeId === uid) setPrimaryAssigneeId(next[0] || '');
        return next;
      }
      if (!primaryAssigneeId) setPrimaryAssigneeId(uid);
      return [...prev, uid];
    });
  };

  const addChecklistItem = () => {
    const t = newCheckItem.trim();
    if (!t) return;
    setChecklist((prev) => [...prev, { text: t, completed: false }]);
    setNewCheckItem('');
  };

  const applyCustomCategory = () => {
    if (!customCategoryInput.trim()) return;
    const norm = normalizeCat(customCategoryInput);
    setCategory(norm);
    setCustomCategoryInput('');
    setPicker(null);
  };

  const handleSave = async () => {
    if (saving) return;
    if (!title.trim()) {
      showError('Title required', 'Enter a clear task title.');
      return;
    }
    if (!projectId) {
      showError('Project required', 'Select a project for this task.');
      return;
    }
    if (deadline.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(deadline.trim())) {
      showError('Invalid deadline', 'Use YYYY-MM-DD format or clear the date.');
      return;
    }
    const basePoints = Number(basePointsText);
    const estimatedHours = Number(estimatedHoursText);
    if (Number.isNaN(basePoints) || basePoints < 0) {
      showError('Invalid base points', 'Enter a valid non-negative number.');
      return;
    }
    if (Number.isNaN(estimatedHours) || estimatedHours < 0) {
      showError('Invalid hours', 'Enter a valid estimated hours value.');
      return;
    }

    const body = {
      title: title.trim(),
      description: desc.trim(),
      projectId,
      sprintId: sprintId || null,
      category: normalizeCat(category),
      priority,
      complexity,
      basePoints,
      estimatedHours,
      assigneeIds,
      primaryAssigneeId: primaryAssigneeId && assigneeIds.includes(primaryAssigneeId) ? primaryAssigneeId : assigneeIds[0] || null,
      deadline: deadline.trim() ? new Date(`${deadline.trim()}T18:00:00.000Z`).toISOString() : null,
      checklist,
    };

    setSaving(true);
    try {
      if (editingTask) {
        await apiRequest(`/tasks/${editingTask.id}`, { method: 'PATCH', body });
        showSuccess('Task updated');
      } else {
        await apiRequest('/tasks', { method: 'POST', body });
        showSuccess('Task created', assigneeIds.length > 0 ? 'Assignees have been notified.' : 'Added to Backlog.');
      }
      onClose();
      await onSaved();
    } catch (err) {
      showError('Save failed', err instanceof Error ? err.message : 'Unable to save task');
    } finally {
      setSaving(false);
    }
  };

  const groupBg = isDark ? 'rgba(255,255,255,0.05)' : '#FFFFFF';
  const rowBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9';

  const openPicker = (type: PickerType) => {
    setPickerQuery('');
    setPicker(type);
  };

  const q = pickerQuery.trim().toLowerCase();

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.modalBg, { backgroundColor: palette.overlay }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS !== 'web'}
      >
        <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated, borderColor: palette.border }]}>
          {/* Sticky Header */}
          <View style={[styles.sheetHeader, { borderBottomColor: rowBorder }]}>
            <View style={{ flex: 1 }}>
              <Text style={[Typography.title, { color: palette.textPrimary }]}>
                {editingTask ? 'Edit Task' : 'New Task'}
              </Text>
              <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                {editingTask ? editingTask.taskId : 'Assign work with flexible category & scoring'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: fieldBg }]}
              hitSlop={8}
            >
              <Ionicons name="close" size={20} color={palette.textSecondary} />
            </Pressable>
          </View>

          {/* Scrollable Body */}
          <ScrollView
            style={{ flex: 1, minHeight: 0 }}
            contentContainerStyle={{ padding: Spacing.lg, paddingBottom: Spacing.xl }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Input
              label="Task Title"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Quantize YOLOv9 checkpoint"
            />
            <Input
              label="Description / Acceptance Criteria"
              value={desc}
              onChangeText={setDesc}
              multiline
              placeholder="What does done look like?"
            />

            {/* Inset-grouped selectors */}
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>ORGANIZATION</Text>
            <View style={[styles.group, { backgroundColor: groupBg, borderColor: rowBorder }]}>
              <Pressable style={[styles.pickerRow, { borderBottomColor: rowBorder, borderBottomWidth: StyleSheet.hairlineWidth }]} onPress={() => openPicker('PROJECT')}>
                <View style={styles.pickerLeft}>
                  <Ionicons name="briefcase-outline" size={18} color={palette.primary} />
                  <Text style={[Typography.body, { color: palette.textPrimary }]}>Project</Text>
                </View>
                <View style={styles.pickerRight}>
                  <Text
                    style={[
                      Typography.caption,
                      { color: selectedProject ? palette.textPrimary : palette.danger, maxWidth: 170 },
                    ]}
                    numberOfLines={1}
                  >
                    {selectedProject ? selectedProject.name : 'Select required'}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                </View>
              </Pressable>

              <Pressable style={[styles.pickerRow, { borderBottomColor: rowBorder, borderBottomWidth: StyleSheet.hairlineWidth }]} onPress={() => openPicker('ASSIGNEES')}>
                <View style={styles.pickerLeft}>
                  <Ionicons name="people-outline" size={18} color={palette.secondary} />
                  <Text style={[Typography.body, { color: palette.textPrimary }]}>Assignees</Text>
                </View>
                <View style={styles.pickerRight}>
                  <Text style={[Typography.caption, { color: assigneeIds.length ? palette.textPrimary : palette.textTertiary, maxWidth: 170 }]} numberOfLines={1}>
                    {assigneeSummary}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                </View>
              </Pressable>

              <Pressable style={[styles.pickerRow, { borderBottomColor: rowBorder, borderBottomWidth: StyleSheet.hairlineWidth }]} onPress={() => openPicker('CATEGORY')}>
                <View style={styles.pickerLeft}>
                  <Ionicons name="pricetag-outline" size={18} color={palette.warning} />
                  <Text style={[Typography.body, { color: palette.textPrimary }]}>Category</Text>
                </View>
                <View style={styles.pickerRight}>
                  <Text style={[Typography.caption, { color: palette.textPrimary, maxWidth: 170 }]} numberOfLines={1}>
                    {humanize(category)}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                </View>
              </Pressable>

              <Pressable style={styles.pickerRow} onPress={() => openPicker('SPRINT')}>
                <View style={styles.pickerLeft}>
                  <Ionicons name="rocket-outline" size={18} color={palette.success} />
                  <Text style={[Typography.body, { color: palette.textPrimary }]}>Sprint</Text>
                </View>
                <View style={styles.pickerRight}>
                  <Text style={[Typography.caption, { color: selectedSprint ? palette.textPrimary : palette.textTertiary, maxWidth: 170 }]} numberOfLines={1}>
                    {selectedSprint ? selectedSprint.name : 'None'}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                </View>
              </Pressable>
            </View>

            {/* Priority */}
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>PRIORITY</Text>
            <View style={styles.wrapRow}>
              {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const).map((p) => (
                <Chip key={p} label={humanize(p)} active={priority === p} onPress={() => setPriority(p)} />
              ))}
            </View>

            {/* Complexity & Editable Points */}
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>COMPLEXITY & POINTS</Text>
            <View style={styles.wrapRow}>
              {COMPLEXITY_PRESETS.map((c) => (
                <Chip
                  key={c.key}
                  label={`${c.label} (${c.points})`}
                  active={complexity === c.key}
                  onPress={() => {
                    setComplexity(c.key);
                    setBasePointsText(String(c.points));
                  }}
                />
              ))}
            </View>
            <View style={styles.twoCol}>
              <View style={{ flexBasis: 0, flexGrow: 1, minWidth: 0 }}>
                <Input
                  label="Base Points"
                  value={basePointsText}
                  onChangeText={setBasePointsText}
                  keyboardType="numeric"
                  placeholder="25"
                />
              </View>
              <View style={{ flexBasis: 0, flexGrow: 1, minWidth: 0 }}>
                <Input
                  label="Est. Hours"
                  value={estimatedHoursText}
                  onChangeText={setEstimatedHoursText}
                  keyboardType="numeric"
                  placeholder="4"
                />
              </View>
            </View>

            {/* Deadline with presets */}
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>DEADLINE</Text>
            <View style={styles.wrapRow}>
              <Chip label="Tomorrow" active={deadline === addDaysIso(1)} onPress={() => setDeadline(addDaysIso(1))} />
              <Chip label="+3 days" active={deadline === addDaysIso(3)} onPress={() => setDeadline(addDaysIso(3))} />
              <Chip label="+7 days" active={deadline === addDaysIso(7)} onPress={() => setDeadline(addDaysIso(7))} />
              <Chip label="+14 days" active={deadline === addDaysIso(14)} onPress={() => setDeadline(addDaysIso(14))} />
              <Chip label="None" active={!deadline} onPress={() => setDeadline('')} />
            </View>
            <Input
              label="Custom Date (YYYY-MM-DD)"
              value={deadline}
              onChangeText={setDeadline}
              placeholder="2027-01-15"
              autoCapitalize="none"
            />

            {/* Checklist Builder */}
            <Text style={[styles.sectionLabel, { color: palette.textTertiary }]}>CHECKLIST ({checklist.length})</Text>
            <View style={[styles.group, { backgroundColor: groupBg, borderColor: rowBorder, padding: Spacing.md }]}>
              {checklist.map((item, idx) => (
                <View key={idx} style={[styles.checkRow, { borderBottomColor: rowBorder }]}>
                  <Pressable
                    onPress={() =>
                      setChecklist((prev) => prev.map((c, i) => (i === idx ? { ...c, completed: !c.completed } : c)))
                    }
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
                  >
                    <Ionicons
                      name={item.completed ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={item.completed ? palette.success : palette.textTertiary}
                    />
                    <Text
                      style={[
                        Typography.caption,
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
                  <Pressable onPress={() => setChecklist((prev) => prev.filter((_, i) => i !== idx))} hitSlop={8}>
                    <Ionicons name="trash-outline" size={16} color={palette.danger} />
                  </Pressable>
                </View>
              ))}
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: checklist.length ? 8 : 0 }}>
                <TextInput
                  value={newCheckItem}
                  onChangeText={setNewCheckItem}
                  onSubmitEditing={addChecklistItem}
                  placeholder="Add checklist item..."
                  placeholderTextColor={palette.textTertiary}
                  style={[styles.inlineInput, { backgroundColor: fieldBg, color: palette.textPrimary, borderColor: rowBorder }]}
                />
                <Pressable
                  onPress={addChecklistItem}
                  style={[styles.addIconBtn, { backgroundColor: palette.primary }]}
                >
                  <Ionicons name="add" size={18} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          </ScrollView>

          {/* Sticky Footer */}
          <View style={[styles.sheetFooter, { borderTopColor: rowBorder, backgroundColor: palette.surfaceElevated }]}>
            <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={editingTask ? 'Save Changes' : 'Create Task'}
              loading={saving}
              disabled={saving}
              onPress={() => void handleSave()}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>

        {/* Sub-picker Modal */}
        <Modal transparent visible={picker !== null} animationType="fade" onRequestClose={() => setPicker(null)}>
          <View style={[styles.subBg, { backgroundColor: 'rgba(0,0,0,0.55)' }]}>
            <View style={[styles.subSheet, { backgroundColor: palette.surfaceElevated, borderColor: palette.border }]}>
              <View style={[styles.sheetHeader, { borderBottomColor: rowBorder }]}>
                <Text style={[Typography.heading, { color: palette.textPrimary, flex: 1 }]}>
                  {picker === 'PROJECT'
                    ? 'Select Project'
                    : picker === 'ASSIGNEES'
                      ? 'Select Assignees'
                      : picker === 'CATEGORY'
                        ? 'Select or Add Category'
                        : 'Select Sprint'}
                </Text>
                <Pressable onPress={() => setPicker(null)} style={[styles.closeBtn, { backgroundColor: fieldBg }]}>
                  <Ionicons name="close" size={18} color={palette.textSecondary} />
                </Pressable>
              </View>

              {picker !== 'SPRINT' ? (
                <View style={{ paddingHorizontal: Spacing.lg, paddingTop: Spacing.md }}>
                  <View style={[styles.searchBox, { backgroundColor: fieldBg, borderColor: rowBorder }]}>
                    <Ionicons name="search" size={16} color={palette.textTertiary} />
                    <TextInput
                      value={pickerQuery}
                      onChangeText={setPickerQuery}
                      placeholder={
                        picker === 'PROJECT'
                          ? 'Search projects...'
                          : picker === 'ASSIGNEES'
                            ? 'Search staff...'
                            : 'Filter categories...'
                      }
                      placeholderTextColor={palette.textTertiary}
                      style={[Typography.body, { color: palette.textPrimary, flex: 1, paddingVertical: 8 }]}
                    />
                  </View>
                </View>
              ) : null}

              <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ padding: Spacing.lg }}>
                {picker === 'PROJECT' ? (
                  projects.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.projectId || '').toLowerCase().includes(q)).length === 0 ? (
                    <Text style={[Typography.caption, { color: palette.textTertiary, textAlign: 'center', paddingVertical: 24 }]}>
                      No matching projects. Create one in the Projects tab first.
                    </Text>
                  ) : (
                    projects
                      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.projectId || '').toLowerCase().includes(q))
                      .map((p) => {
                        const pid = p.id || p._id || '';
                        const active = pid === projectId;
                        return (
                          <Pressable
                            key={pid}
                            onPress={() => {
                              setProjectId(pid);
                              setSprintId('');
                              setPicker(null);
                            }}
                            style={[
                              styles.optionRow,
                              { borderBottomColor: rowBorder, backgroundColor: active ? palette.primarySoft : 'transparent' },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>{p.name}</Text>
                              <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                                {p.projectId} • {humanize(p.category)}
                              </Text>
                            </View>
                            {active ? <Ionicons name="checkmark-circle" size={20} color={palette.primary} /> : null}
                          </Pressable>
                        );
                      })
                  )
                ) : null}

                {picker === 'ASSIGNEES' ? (
                  <>
                    <Text style={[Typography.micro, { color: palette.textTertiary, marginBottom: 8 }]}>
                      Tap rows to select multiple assignees. Tap ★ to mark the primary owner.
                    </Text>
                    {[...workers]
                      .sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === 'WORKER' ? -1 : 1))
                      .filter((w) => !q || w.fullName.toLowerCase().includes(q) || w.empId.toLowerCase().includes(q))
                      .map((w) => {
                        const uid = w.id || w._id || '';
                        const selected = assigneeIds.includes(uid);
                        const isPrimary = primaryAssigneeId === uid;
                        return (
                          <View
                            key={uid}
                            style={[
                              styles.optionRow,
                              { borderBottomColor: rowBorder, backgroundColor: selected ? palette.primarySoft : 'transparent' },
                            ]}
                          >
                            <Pressable onPress={() => toggleAssignee(uid)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                              <Avatar name={w.fullName} size={34} />
                              <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Text style={[Typography.bodySemi, { color: palette.textPrimary }]} numberOfLines={1}>
                                    {w.fullName}
                                  </Text>
                                  {w.role === 'ADMIN' ? <Badge label="Admin" tone="secondary" /> : null}
                                </View>
                                <Text style={[Typography.micro, { color: palette.textTertiary }]} numberOfLines={1}>
                                  {w.empId} • {w.designation || 'Staff'}
                                </Text>
                              </View>
                            </Pressable>
                            {selected ? (
                              <Pressable onPress={() => setPrimaryAssigneeId(uid)} hitSlop={8} style={{ marginRight: 10 }}>
                                <Ionicons
                                  name={isPrimary ? 'star' : 'star-outline'}
                                  size={20}
                                  color={isPrimary ? palette.warning : palette.textTertiary}
                                />
                              </Pressable>
                            ) : null}
                            <Pressable onPress={() => toggleAssignee(uid)} hitSlop={8}>
                              <Ionicons
                                name={selected ? 'checkbox' : 'square-outline'}
                                size={22}
                                color={selected ? palette.primary : palette.textTertiary}
                              />
                            </Pressable>
                          </View>
                        );
                      })}
                    <Button title="Done" onPress={() => setPicker(null)} style={{ marginTop: Spacing.md }} />
                  </>
                ) : null}

                {picker === 'CATEGORY' ? (
                  <>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.md }}>
                      <TextInput
                        value={customCategoryInput}
                        onChangeText={setCustomCategoryInput}
                        onSubmitEditing={applyCustomCategory}
                        placeholder="Add custom category (e.g. Firmware)"
                        placeholderTextColor={palette.textTertiary}
                        style={[styles.inlineInput, { backgroundColor: fieldBg, color: palette.textPrimary, borderColor: rowBorder }]}
                      />
                      <Button title="Add" size="sm" onPress={applyCustomCategory} />
                    </View>
                    {allCategories
                      .filter((c) => !q || humanize(c).toLowerCase().includes(q) || c.toLowerCase().includes(q))
                      .map((c) => {
                        const active = normalizeCat(category) === c;
                        return (
                          <Pressable
                            key={c}
                            onPress={() => {
                              setCategory(c);
                              setPicker(null);
                            }}
                            style={[
                              styles.optionRow,
                              { borderBottomColor: rowBorder, backgroundColor: active ? palette.primarySoft : 'transparent' },
                            ]}
                          >
                            <Text style={[Typography.bodySemi, { color: palette.textPrimary, flex: 1 }]}>
                              {humanize(c)}
                            </Text>
                            {active ? <Ionicons name="checkmark-circle" size={20} color={palette.primary} /> : null}
                          </Pressable>
                        );
                      })}
                  </>
                ) : null}

                {picker === 'SPRINT' ? (
                  <>
                    <Pressable
                      onPress={() => {
                        setSprintId('');
                        setPicker(null);
                      }}
                      style={[
                        styles.optionRow,
                        { borderBottomColor: rowBorder, backgroundColor: !sprintId ? palette.primarySoft : 'transparent' },
                      ]}
                    >
                      <Text style={[Typography.bodySemi, { color: palette.textSecondary, flex: 1 }]}>No Sprint</Text>
                      {!sprintId ? <Ionicons name="checkmark-circle" size={20} color={palette.primary} /> : null}
                    </Pressable>
                    {projectSprints.map((s) => {
                      const active = s.id === sprintId;
                      return (
                        <Pressable
                          key={s.id}
                          onPress={() => {
                            setSprintId(s.id);
                            setPicker(null);
                          }}
                          style={[
                            styles.optionRow,
                            { borderBottomColor: rowBorder, backgroundColor: active ? palette.primarySoft : 'transparent' },
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>{s.name}</Text>
                            <Text style={[Typography.micro, { color: palette.textTertiary }]}>{humanize(s.status)}</Text>
                          </View>
                          {active ? <Ionicons name="checkmark-circle" size={20} color={palette.primary} /> : null}
                        </Pressable>
                      );
                    })}
                  </>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBg: {
    flex: 1,
    width: '100%',
    alignItems: 'stretch',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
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
    justifyContent: 'space-between',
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
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginTop: Spacing.sm,
    marginBottom: 8,
    marginLeft: 2,
  },
  group: {
    borderRadius: Radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.md,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 13,
  },
  pickerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 },
  pickerRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0, justifyContent: 'flex-end' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: Spacing.md },
  twoCol: { flexDirection: 'row', gap: 10, width: '100%' },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inlineInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  addIconBtn: {
    width: 38,
    height: 38,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subBg: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
  subSheet: {
    borderRadius: Radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '80%',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: Radii.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 2,
  },
});
