import { Ionicons } from '@expo/vector-icons';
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
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, GlassPillButton, GlassSurface } from '../../src/components/glass/GlassComponents';
import { Avatar, Badge, Button, Chip, EmptyState, Input } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useAuth } from '../../src/store/AuthContext';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { DepartmentRef, TeamRef, UserProfile } from '../../src/types/domain';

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

function getDeptId(ref?: DepartmentRef | string | null): string {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  return ref.id || ref._id || '';
}

function getDeptName(ref?: DepartmentRef | string | null, depts: DepartmentRef[] = []): string {
  const id = getDeptId(ref);
  if (!id) return 'Unassigned';
  if (typeof ref === 'object' && ref?.name) return ref.name;
  return depts.find((d) => (d.id || d._id) === id)?.name || 'Unassigned';
}

type TabKey = 'EMPLOYEES' | 'DEPARTMENTS' | 'TEAMS';

export default function AdminWorkforceScreen() {
  const { palette, isDark } = useTheme();
  const { user: currentUser } = useAuth();
  const { showSuccess, showError } = useToast();
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState<TabKey>('EMPLOYEES');
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [departments, setDepartments] = useState<DepartmentRef[]>([]);
  const [teams, setTeams] = useState<TeamRef[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Selected detail sheets
  const [viewEmp, setViewEmp] = useState<UserProfile | null>(null);
  const [viewDept, setViewDept] = useState<DepartmentRef | null>(null);
  const [viewTeam, setViewTeam] = useState<TeamRef | null>(null);

  // Add/Edit Employee sheet
  const [empModal, setEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<UserProfile | null>(null);
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRole, setEmpRole] = useState<'WORKER' | 'ADMIN'>('WORKER');
  const [empDesignation, setEmpDesignation] = useState('Software Engineer');
  const [empSkills, setEmpSkills] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');

  // Add/Edit Department sheet
  const [deptModal, setDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentRef | null>(null);
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  // Add/Edit Team sheet
  const [teamModal, setTeamModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamRef | null>(null);
  const [teamCode, setTeamCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamFocus, setTeamFocus] = useState('Software Engineering');
  const [teamDeptId, setTeamDeptId] = useState('');

  // Add member to team state
  const [addMemberUserId, setAddMemberUserId] = useState('');
  const [addMemberPrimary, setAddMemberPrimary] = useState(false);

  // One-time temp credentials dialog
  const [tempCredModal, setTempCredModal] = useState<{ empId: string; password: string } | null>(null);

  const loadAll = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      const [eRes, dRes, tRes] = await Promise.all([
        apiRequest<{ items: UserProfile[] }>(
          `/workforce?limit=100${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''}`
        ),
        apiRequest<DepartmentRef[]>('/departments'),
        apiRequest<TeamRef[]>('/teams'),
      ]);
      const eItems = eRes.items || [];
      const dItems = dRes || [];
      const tItems = tRes || [];
      setEmployees(eItems);
      setDepartments(dItems);
      setTeams(tItems);
      setViewEmp((prev) => (prev ? eItems.find((e) => e.id === prev.id) || null : null));
      setViewDept((prev) => (prev ? dItems.find((d) => (d.id || d._id) === (prev.id || prev._id)) || null : null));
      setViewTeam((prev) => (prev ? tItems.find((t) => (t.id || t._id) === (prev.id || prev._id)) || null : null));
    } catch (err) {
      showError('Load failed', err instanceof Error ? err.message : 'Unable to fetch workforce');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // --- Employee CRUD ---
  const openCreateEmployee = () => {
    setEditingEmp(null);
    setEmpName('');
    setEmpEmail('');
    setEmpPhone('');
    setEmpRole('WORKER');
    setEmpDesignation('Software Engineer');
    setEmpSkills('');
    setSelectedDeptId('');
    setSelectedTeamId('');
    setEmpModal(true);
  };

  const openEditEmployee = (emp: UserProfile) => {
    setViewEmp(null);
    setEditingEmp(emp);
    setEmpName(emp.fullName || '');
    setEmpEmail(emp.email || '');
    setEmpPhone(emp.phone || '');
    setEmpRole(emp.role);
    setEmpDesignation(emp.designation || 'Software Engineer');
    setEmpSkills((emp.skills || []).join(', '));
    setSelectedDeptId(getDeptId(emp.departmentId || emp.department));
    setSelectedTeamId('');
    setEmpModal(true);
  };

  const saveEmployee = async () => {
    if (!empName.trim() || (!editingEmp && !empEmail.trim())) {
      showError('Missing fields', 'Full name and work email are required.');
      return;
    }
    setSaving(true);
    const parsedSkills = empSkills.split(',').map((s) => s.trim()).filter(Boolean);
    try {
      if (editingEmp) {
        await apiRequest(`/workforce/${editingEmp.id}`, {
          method: 'PATCH',
          body: {
            fullName: empName.trim(),
            phone: empPhone.trim(),
            role: empRole,
            designation: empDesignation.trim() || 'Software Engineer',
            departmentId: selectedDeptId || null,
            skills: parsedSkills,
          },
        });
        setEmpModal(false);
        showSuccess('Employee updated');
      } else {
        const res = await apiRequest<{
          employee: { empId: string };
          onboarding: { temporaryPassword: string };
        }>('/workforce', {
          method: 'POST',
          body: {
            fullName: empName.trim(),
            email: empEmail.trim(),
            phone: empPhone.trim(),
            role: empRole,
            designation: empDesignation.trim() || 'Software Engineer',
            departmentId: selectedDeptId || null,
            primaryTeamId: selectedTeamId || null,
            skills: parsedSkills,
          },
        });
        setEmpModal(false);
        setTempCredModal({ empId: res.employee.empId, password: res.onboarding.temporaryPassword });
      }
      await loadAll(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Could not save employee');
    } finally {
      setSaving(false);
    }
  };

  const resetCreds = async (emp: UserProfile) => {
    try {
      const res = await apiRequest<{ empId: string; temporaryPassword: string }>(
        `/workforce/${emp.id}/reset-credentials`,
        { method: 'POST' }
      );
      setViewEmp(null);
      setTempCredModal({ empId: res.empId, password: res.temporaryPassword });
    } catch (err) {
      showError('Reset failed', err instanceof Error ? err.message : 'Unable to reset');
    }
  };

  const toggleActiveStatus = (emp: UserProfile) => {
    const isDeactivating = emp.status === 'ACTIVE';
    confirmAction(
      isDeactivating ? 'Deactivate Account' : 'Reactivate Account',
      isDeactivating
        ? `Revoke access for ${emp.fullName} (${emp.empId})? Active sessions will end immediately.`
        : `Restore access for ${emp.fullName} (${emp.empId})?`,
      async () => {
        try {
          await apiRequest(`/workforce/${emp.id}/${isDeactivating ? 'deactivate' : 'reactivate'}`, {
            method: 'POST',
            body: isDeactivating ? { reason: 'Deactivated via admin console' } : undefined,
          });
          showSuccess(isDeactivating ? 'Account deactivated' : 'Account reactivated');
          await loadAll(true);
        } catch (err) {
          showError('Failed', err instanceof Error ? err.message : 'Action failed');
        }
      },
      isDeactivating ? 'Deactivate' : 'Reactivate'
    );
  };

  const deleteEmp = (emp: UserProfile) => {
    confirmAction(
      'Delete Employee',
      `Permanently remove ${emp.fullName} (${emp.empId}) and revoke all memberships and tokens?`,
      async () => {
        try {
          await apiRequest(`/workforce/${emp.id}`, { method: 'DELETE' });
          setViewEmp(null);
          showSuccess('Employee deleted');
          await loadAll(true);
        } catch (err) {
          showError('Failed', err instanceof Error ? err.message : 'Could not delete employee');
        }
      }
    );
  };

  // --- Department CRUD ---
  const openCreateDepartment = () => {
    setEditingDept(null);
    setDeptCode('');
    setDeptName('');
    setDeptDesc('');
    setDeptModal(true);
  };

  const openEditDepartment = (dept: DepartmentRef) => {
    setViewDept(null);
    setEditingDept(dept);
    setDeptCode(dept.code || '');
    setDeptName(dept.name || '');
    setDeptDesc(dept.description || '');
    setDeptModal(true);
  };

  const saveDepartment = async () => {
    if (!deptCode.trim() || !deptName.trim()) {
      showError('Missing fields', 'Department code and name are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        code: deptCode.trim().toUpperCase(),
        name: deptName.trim(),
        description: deptDesc.trim(),
      };
      if (editingDept) {
        await apiRequest(`/departments/${editingDept.id || editingDept._id}`, { method: 'PATCH', body: payload });
        showSuccess('Department updated');
      } else {
        await apiRequest('/departments', { method: 'POST', body: payload });
        showSuccess('Department created');
      }
      setDeptModal(false);
      await loadAll(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Could not save department');
    } finally {
      setSaving(false);
    }
  };

  const deleteDepartment = (dept: DepartmentRef) => {
    confirmAction(
      'Delete Department',
      `Remove "${dept.name}"? Staff and teams in it will be unassigned.`,
      async () => {
        try {
          await apiRequest(`/departments/${dept.id || dept._id}`, { method: 'DELETE' });
          setViewDept(null);
          showSuccess('Department deleted');
          await loadAll(true);
        } catch (err) {
          showError('Failed', err instanceof Error ? err.message : 'Could not delete department');
        }
      }
    );
  };

  // --- Team CRUD ---
  const openCreateTeam = () => {
    setEditingTeam(null);
    setTeamCode('');
    setTeamName('');
    setTeamFocus('Software Engineering');
    setTeamDeptId('');
    setTeamModal(true);
  };

  const openEditTeam = (team: TeamRef) => {
    setViewTeam(null);
    setEditingTeam(team);
    setTeamCode(team.code || '');
    setTeamName(team.name || '');
    setTeamFocus(team.focusArea || 'Software Engineering');
    setTeamDeptId(getDeptId(team.departmentId));
    setTeamModal(true);
  };

  const saveTeam = async () => {
    if (!teamCode.trim() || !teamName.trim()) {
      showError('Missing fields', 'Team code and name are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        code: teamCode.trim().toUpperCase(),
        name: teamName.trim(),
        focusArea: teamFocus.trim(),
        departmentId: teamDeptId || null,
      };
      if (editingTeam) {
        await apiRequest(`/teams/${editingTeam.id || editingTeam._id}`, { method: 'PATCH', body: payload });
        showSuccess('Team updated');
      } else {
        await apiRequest('/teams', { method: 'POST', body: payload });
        showSuccess('Team created');
      }
      setTeamModal(false);
      await loadAll(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Could not save team');
    } finally {
      setSaving(false);
    }
  };

  const deleteTeam = (team: TeamRef) => {
    confirmAction(
      'Delete Team',
      `Remove "${team.name}" and unassign all members?`,
      async () => {
        try {
          await apiRequest(`/teams/${team.id || team._id}`, { method: 'DELETE' });
          setViewTeam(null);
          showSuccess('Team deleted');
          await loadAll(true);
        } catch (err) {
          showError('Failed', err instanceof Error ? err.message : 'Could not delete team');
        }
      }
    );
  };

  const addMemberToTeam = async () => {
    if (!viewTeam || !addMemberUserId) {
      showError('Select employee', 'Choose an employee to add.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/teams/${viewTeam.id || viewTeam._id}/members`, {
        method: 'POST',
        body: { userId: addMemberUserId, isPrimary: addMemberPrimary, roleInTeam: 'Member' },
      });
      setAddMemberUserId('');
      setAddMemberPrimary(false);
      showSuccess('Member added');
      await loadAll(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Could not add member');
    } finally {
      setSaving(false);
    }
  };

  const removeMemberFromTeam = async (teamId: string, userId: string) => {
    try {
      await apiRequest(`/teams/${teamId}/members/${userId}`, { method: 'DELETE' });
      showSuccess('Member removed');
      await loadAll(true);
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Could not remove member');
    }
  };

  const openAdd = () => {
    if (tab === 'EMPLOYEES') openCreateEmployee();
    else if (tab === 'DEPARTMENTS') openCreateDepartment();
    else openCreateTeam();
  };

  const deptStaff = viewDept
    ? employees.filter((e) => getDeptId(e.departmentId || e.department) === (viewDept.id || viewDept._id))
    : [];
  const deptTeams = viewDept
    ? teams.filter((t) => getDeptId(t.departmentId) === (viewDept.id || viewDept._id))
    : [];

  const dividerColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  const segmentBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
  const segmentActiveBg = isDark ? 'rgba(255,255,255,0.14)' : '#FFFFFF';
  const searchBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';

  return (
    <AmbientBackdrop>
      {/* Airy Apple-style Header */}
      <View style={[styles.header, { paddingTop: insets.top + Spacing.md }]}>
        <View style={{ flex: 1 }}>
          <Text style={[Typography.hero, { color: palette.textPrimary }]}>People</Text>
          <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
            {employees.length} employees · {departments.length} departments · {teams.length} teams
          </Text>
        </View>
        <GlassPillButton icon="add" label="Add" onPress={openAdd} />
      </View>

      {/* Unified iOS Frosted Segmented Control */}
      <View style={styles.controls}>
        <View style={[styles.segmentedTrack, { backgroundColor: segmentBg, borderColor: palette.borderSubtle }]}>
          {(
            [
              { key: 'EMPLOYEES', label: 'Employees' },
              { key: 'DEPARTMENTS', label: 'Depts' },
              { key: 'TEAMS', label: 'Teams' },
            ] as const
          ).map((seg) => {
            const active = tab === seg.key;
            return (
              <Pressable
                key={seg.key}
                onPress={() => setTab(seg.key)}
                style={[
                  styles.segmentItem,
                  active && [
                    styles.segmentActive,
                    {
                      backgroundColor: segmentActiveBg,
                      shadowColor: palette.shadowColor,
                      shadowOpacity: isDark ? 0.35 : 0.1,
                    },
                  ],
                ]}
              >
                <Text
                  style={[
                    Typography.caption,
                    {
                      color: active ? palette.textPrimary : palette.textTertiary,
                      fontWeight: active ? '600' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {seg.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'EMPLOYEES' ? (
          <View style={[styles.searchBar, { backgroundColor: searchBg, borderColor: palette.borderSubtle }]}>
            <Ionicons name="search-outline" size={17} color={palette.textTertiary} />
            <TextInput
              placeholder="Search name, ID, or role..."
              placeholderTextColor={palette.textTertiary}
              style={[Typography.body, { flex: 1, color: palette.textPrimary, paddingVertical: 0 }]}
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={palette.textTertiary} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Main Inset-Grouped Scroll Content */}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 112 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void loadAll(true)} tintColor={palette.primary} />
        }
      >
        {loading && employees.length === 0 ? (
          <View style={{ paddingVertical: 64, alignItems: 'center' }}>
            <ActivityIndicator size="large" color={palette.primary} />
          </View>
        ) : tab === 'EMPLOYEES' ? (
          employees.length === 0 ? (
            <EmptyState icon="people-outline" title="No employees found" message="Try clearing search or tap + to onboard." />
          ) : (
            <GlassSurface borderRadius={Radii.xl} padding={0}>
              {employees.map((item, idx) => {
                const isSelf = item.id === currentUser?.id;
                const isDeactivated = item.status === 'DEACTIVATED';
                return (
                  <React.Fragment key={item.id}>
                    <Pressable
                      onPress={() => setViewEmp(item)}
                      style={({ pressed }) => [
                        styles.listRow,
                        pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)' },
                      ]}
                    >
                      <View style={styles.avatarWrap}>
                        <Avatar name={item.fullName} size={42} accent={isDeactivated ? '#64748B' : undefined} />
                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor: isDeactivated ? palette.danger : palette.success,
                              borderColor: palette.surface,
                            },
                          ]}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text
                            style={[
                              styles.rowTitle,
                              { color: isDeactivated ? palette.textTertiary : palette.textPrimary },
                            ]}
                            numberOfLines={1}
                          >
                            {item.fullName}
                          </Text>
                          {isSelf ? (
                            <Text style={[Typography.micro, { color: palette.primary }]}>You</Text>
                          ) : null}
                        </View>
                        <Text
                          style={[Typography.caption, { color: palette.textSecondary, marginTop: 1 }]}
                          numberOfLines={1}
                        >
                          {item.designation} · {item.empId}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {item.role === 'ADMIN' ? (
                          <Badge label="Admin" tone="secondary" />
                        ) : isDeactivated ? (
                          <Badge label="Inactive" tone="danger" />
                        ) : null}
                        <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                      </View>
                    </Pressable>
                    {idx < employees.length - 1 ? (
                      <View style={[styles.rowDivider, { backgroundColor: dividerColor }]} />
                    ) : null}
                  </React.Fragment>
                );
              })}
            </GlassSurface>
          )
        ) : tab === 'DEPARTMENTS' ? (
          departments.length === 0 ? (
            <EmptyState icon="business-outline" title="No departments" message="Tap + to create a department." />
          ) : (
            <GlassSurface borderRadius={Radii.xl} padding={0}>
              {departments.map((item, idx) => (
                <React.Fragment key={item.id || item.code}>
                  <Pressable
                    onPress={() => setViewDept(item)}
                    style={({ pressed }) => [
                      styles.listRow,
                      pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)' },
                    ]}
                  >
                    <View style={[styles.iconTile, { backgroundColor: palette.primarySoft }]}>
                      <Ionicons name="business-outline" size={20} color={palette.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.rowTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 1 }]} numberOfLines={1}>
                        {item.code} · {item.employeeCount || 0} staff · {item.teamCount || 0} teams
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                  </Pressable>
                  {idx < departments.length - 1 ? (
                    <View style={[styles.rowDivider, { backgroundColor: dividerColor }]} />
                  ) : null}
                </React.Fragment>
              ))}
            </GlassSurface>
          )
        ) : teams.length === 0 ? (
          <EmptyState icon="people-circle-outline" title="No teams" message="Tap + to create a team." />
        ) : (
          <GlassSurface borderRadius={Radii.xl} padding={0}>
            {teams.map((item, idx) => (
              <React.Fragment key={item.id || item.code}>
                <Pressable
                  onPress={() => setViewTeam(item)}
                  style={({ pressed }) => [
                    styles.listRow,
                    pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)' },
                  ]}
                >
                  <View style={[styles.iconTile, { backgroundColor: palette.secondarySoft }]}>
                    <Ionicons name="layers-outline" size={20} color={palette.secondary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.rowTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 1 }]} numberOfLines={1}>
                      {item.focusArea} · {item.code}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={[styles.countPill, { backgroundColor: palette.surfaceMuted }]}>
                      <Text style={[Typography.micro, { color: palette.textSecondary }]}>
                        {item.memberCount || 0}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                  </View>
                </Pressable>
                {idx < teams.length - 1 ? (
                  <View style={[styles.rowDivider, { backgroundColor: dividerColor }]} />
                ) : null}
              </React.Fragment>
            ))}
          </GlassSurface>
        )}
      </ScrollView>

      {/* ============ Employee Profile Detail Sheet (Progressive Disclosure) ============ */}
      <Modal transparent visible={Boolean(viewEmp)} animationType="slide" onRequestClose={() => setViewEmp(null)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setViewEmp(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            {viewEmp ? (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 540 }}>
                <View style={styles.profileHero}>
                  <Avatar
                    name={viewEmp.fullName}
                    size={64}
                    accent={viewEmp.status === 'DEACTIVATED' ? '#64748B' : undefined}
                  />
                  <Text style={[Typography.title, { color: palette.textPrimary, marginTop: 10 }]}>
                    {viewEmp.fullName}
                  </Text>
                  <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
                    {viewEmp.designation} · {viewEmp.empId}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                    <Badge label={viewEmp.role} tone={viewEmp.role === 'ADMIN' ? 'secondary' : 'primary'} />
                    <Badge
                      label={viewEmp.status === 'DEACTIVATED' ? 'Inactive' : 'Active'}
                      tone={viewEmp.status === 'DEACTIVATED' ? 'danger' : 'success'}
                    />
                  </View>
                </View>

                {/* Metadata Group */}
                <View style={[styles.insetGroup, { backgroundColor: palette.inputBg, borderColor: palette.borderSubtle }]}>
                  {[
                    { icon: 'mail-outline' as const, label: 'Email', value: viewEmp.email || '—' },
                    { icon: 'call-outline' as const, label: 'Phone', value: viewEmp.phone || 'Not set' },
                    { icon: 'business-outline' as const, label: 'Department', value: getDeptName(viewEmp.departmentId || viewEmp.department, departments) },
                    { icon: 'trophy-outline' as const, label: 'Points', value: `${viewEmp.totalPoints || 0} pts` },
                  ].map((meta, idx) => (
                    <React.Fragment key={meta.label}>
                      <View style={styles.metaRow}>
                        <Ionicons name={meta.icon} size={17} color={palette.textTertiary} />
                        <Text style={[Typography.caption, { color: palette.textTertiary, width: 82 }]}>{meta.label}</Text>
                        <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]} numberOfLines={1}>
                          {meta.value}
                        </Text>
                      </View>
                      {idx < 3 ? <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} /> : null}
                    </React.Fragment>
                  ))}
                </View>

                {viewEmp.skills && viewEmp.skills.length > 0 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: Spacing.md }}>
                    {viewEmp.skills.map((sk) => (
                      <Badge key={sk} label={sk} tone="neutral" />
                    ))}
                  </View>
                ) : null}

                {/* Grouped Actions */}
                <View style={[styles.insetGroup, { backgroundColor: palette.inputBg, borderColor: palette.borderSubtle }]}>
                  <Pressable style={styles.actionRow} onPress={() => openEditEmployee(viewEmp)}>
                    <Ionicons name="create-outline" size={19} color={palette.primary} />
                    <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>Edit Details</Text>
                    <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                  </Pressable>
                  <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} />
                  <Pressable style={styles.actionRow} onPress={() => void resetCreds(viewEmp)}>
                    <Ionicons name="key-outline" size={19} color={palette.primary} />
                    <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>Reset Password</Text>
                    <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                  </Pressable>
                  {viewEmp.id !== currentUser?.id ? (
                    <>
                      <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} />
                      <Pressable style={styles.actionRow} onPress={() => toggleActiveStatus(viewEmp)}>
                        <Ionicons
                          name={viewEmp.status === 'ACTIVE' ? 'pause-circle-outline' : 'play-circle-outline'}
                          size={19}
                          color={viewEmp.status === 'ACTIVE' ? palette.warning : palette.success}
                        />
                        <Text
                          style={[
                            Typography.bodyMedium,
                            { color: viewEmp.status === 'ACTIVE' ? palette.warning : palette.success, flex: 1 },
                          ]}
                        >
                          {viewEmp.status === 'ACTIVE' ? 'Deactivate Account' : 'Reactivate Account'}
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                      </Pressable>
                    </>
                  ) : null}
                </View>

                {viewEmp.id !== currentUser?.id ? (
                  <Pressable
                    style={[styles.dangerRow, { backgroundColor: palette.dangerSoft }]}
                    onPress={() => deleteEmp(viewEmp)}
                  >
                    <Ionicons name="trash-outline" size={18} color={palette.danger} />
                    <Text style={[Typography.bodySemi, { color: palette.danger }]}>Delete Employee</Text>
                  </Pressable>
                ) : null}

                <View style={{ height: 12 }} />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* ============ Department Detail Sheet ============ */}
      <Modal transparent visible={Boolean(viewDept)} animationType="slide" onRequestClose={() => setViewDept(null)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setViewDept(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            {viewDept ? (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 540 }}>
                <View style={styles.sheetHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Badge label={viewDept.code} tone="primary" />
                    <Text style={[Typography.title, { color: palette.textPrimary, marginTop: 6 }]}>{viewDept.name}</Text>
                    {viewDept.description ? (
                      <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
                        {viewDept.description}
                      </Text>
                    ) : null}
                  </View>
                  <Pressable onPress={() => setViewDept(null)} hitSlop={10}>
                    <Ionicons name="close-circle" size={26} color={palette.textTertiary} />
                  </Pressable>
                </View>

                <Text style={[styles.groupLabel, { color: palette.textTertiary }]}>
                  STAFF ({deptStaff.length})
                </Text>
                <View style={[styles.insetGroup, { backgroundColor: palette.inputBg, borderColor: palette.borderSubtle }]}>
                  {deptStaff.length === 0 ? (
                    <Text style={[Typography.caption, { color: palette.textTertiary, padding: Spacing.md }]}>
                      No employees assigned yet.
                    </Text>
                  ) : (
                    deptStaff.map((s, idx) => (
                      <React.Fragment key={s.id}>
                        <Pressable
                          style={styles.actionRow}
                          onPress={() => { setViewDept(null); setViewEmp(s); }}
                        >
                          <Avatar name={s.fullName} size={32} />
                          <View style={{ flex: 1 }}>
                            <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]} numberOfLines={1}>{s.fullName}</Text>
                            <Text style={[Typography.micro, { color: palette.textTertiary }]} numberOfLines={1}>{s.designation}</Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                        </Pressable>
                        {idx < deptStaff.length - 1 ? <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} /> : null}
                      </React.Fragment>
                    ))
                  )}
                </View>

                <Text style={[styles.groupLabel, { color: palette.textTertiary }]}>
                  TEAMS ({deptTeams.length})
                </Text>
                <View style={[styles.insetGroup, { backgroundColor: palette.inputBg, borderColor: palette.borderSubtle }]}>
                  {deptTeams.length === 0 ? (
                    <Text style={[Typography.caption, { color: palette.textTertiary, padding: Spacing.md }]}>
                      No teams assigned yet.
                    </Text>
                  ) : (
                    deptTeams.map((t, idx) => (
                      <React.Fragment key={t.id || t.code}>
                        <Pressable
                          style={styles.actionRow}
                          onPress={() => { setViewDept(null); setViewTeam(t); }}
                        >
                          <Ionicons name="layers-outline" size={19} color={palette.secondary} />
                          <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>{t.name}</Text>
                          <Text style={[Typography.micro, { color: palette.textTertiary }]}>{t.memberCount || 0}</Text>
                          <Ionicons name="chevron-forward" size={16} color={palette.textTertiary} />
                        </Pressable>
                        {idx < deptTeams.length - 1 ? <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} /> : null}
                      </React.Fragment>
                    ))
                  )}
                </View>

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <Button title="Edit Dept" variant="secondary" icon="create-outline" onPress={() => openEditDepartment(viewDept)} style={{ flex: 1 }} />
                  <Button title="Delete" variant="danger" icon="trash-outline" onPress={() => deleteDepartment(viewDept)} style={{ flex: 1 }} />
                </View>
                <View style={{ height: 14 }} />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* ============ Team Detail & Members Sheet ============ */}
      <Modal transparent visible={Boolean(viewTeam)} animationType="slide" onRequestClose={() => setViewTeam(null)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setViewTeam(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            {viewTeam ? (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 560 }}>
                <View style={styles.sheetHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Badge label={viewTeam.code} tone="secondary" />
                    <Text style={[Typography.title, { color: palette.textPrimary, marginTop: 6 }]}>{viewTeam.name}</Text>
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>{viewTeam.focusArea}</Text>
                  </View>
                  <Pressable onPress={() => setViewTeam(null)} hitSlop={10}>
                    <Ionicons name="close-circle" size={26} color={palette.textTertiary} />
                  </Pressable>
                </View>

                <Text style={[styles.groupLabel, { color: palette.textTertiary }]}>
                  MEMBERS ({viewTeam.members?.length || 0})
                </Text>
                <View style={[styles.insetGroup, { backgroundColor: palette.inputBg, borderColor: palette.borderSubtle }]}>
                  {(viewTeam.members || []).length === 0 ? (
                    <Text style={[Typography.caption, { color: palette.textTertiary, padding: Spacing.md }]}>
                      No members in this team yet.
                    </Text>
                  ) : (
                    (viewTeam.members || []).map((m, idx) => {
                      const u = m.user;
                      const uid = u?.id || u?._id || '';
                      return (
                        <React.Fragment key={`${uid}-${idx}`}>
                          <View style={styles.actionRow}>
                            <Avatar name={u?.fullName || 'WD'} size={32} />
                            <View style={{ flex: 1 }}>
                              <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]} numberOfLines={1}>{u?.fullName}</Text>
                              <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                                {m.roleInTeam}{m.isPrimary ? ' · Primary' : ''}
                              </Text>
                            </View>
                            <Pressable
                              onPress={() => uid && void removeMemberFromTeam(viewTeam.id || viewTeam._id || '', uid)}
                              hitSlop={8}
                            >
                              <Ionicons name="remove-circle-outline" size={21} color={palette.danger} />
                            </Pressable>
                          </View>
                          {idx < (viewTeam.members?.length || 0) - 1 ? <View style={[styles.groupDivider, { backgroundColor: dividerColor }]} /> : null}
                        </React.Fragment>
                      );
                    })
                  )}
                </View>

                <Text style={[styles.groupLabel, { color: palette.textTertiary }]}>ADD MEMBER</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 10 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
                  {employees
                    .filter((e) => e.status === 'ACTIVE')
                    .map((e) => (
                      <Chip key={e.id} label={e.fullName} active={addMemberUserId === e.id} onPress={() => setAddMemberUserId(e.id)} />
                    ))}
                </ScrollView>
                <View style={[styles.rowBetween, { marginBottom: 12 }]}>
                  <Text style={[Typography.caption, { color: palette.textSecondary }]}>Set as primary team</Text>
                  <Switch value={addMemberPrimary} onValueChange={setAddMemberPrimary} trackColor={{ true: palette.primary }} />
                </View>
                <Button title="Add Selected Member" icon="person-add-outline" loading={saving} onPress={() => void addMemberToTeam()} fullWidth style={{ marginBottom: 10 }} />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title="Edit Team" variant="secondary" icon="create-outline" onPress={() => openEditTeam(viewTeam)} style={{ flex: 1 }} />
                  <Button title="Delete" variant="danger" icon="trash-outline" onPress={() => deleteTeam(viewTeam)} style={{ flex: 1 }} />
                </View>
                <View style={{ height: 14 }} />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* ============ Add / Edit Employee Sheet ============ */}
      <Modal transparent visible={empModal} animationType="slide" onRequestClose={() => setEmpModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setEmpModal(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 540 }}>
              <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>
                {editingEmp ? `Edit ${editingEmp.empId}` : 'Onboard Employee'}
              </Text>
              <Input label="Full Name" value={empName} onChangeText={setEmpName} placeholder="Jane Doe" />
              {!editingEmp ? (
                <Input label="Work Email" value={empEmail} onChangeText={setEmpEmail} autoCapitalize="none" placeholder="name@welldropp.com" />
              ) : null}
              <Input label="Phone" value={empPhone} onChangeText={setEmpPhone} placeholder="+91 ..." />
              <Input label="Designation" value={empDesignation} onChangeText={setEmpDesignation} />
              <Input label="Skills (comma-separated)" value={empSkills} onChangeText={setEmpSkills} placeholder="React Native, PyTorch, Node.js" />
              <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 6 }]}>Role</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                <Chip label="Worker" active={empRole === 'WORKER'} onPress={() => setEmpRole('WORKER')} />
                <Chip label="Admin" active={empRole === 'ADMIN'} onPress={() => setEmpRole('ADMIN')} />
              </View>
              <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 6 }]}>Department</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 12 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
                <Chip label="None" active={!selectedDeptId} onPress={() => setSelectedDeptId('')} />
                {departments.map((d) => (
                  <Chip key={d.id || d.code} label={d.name} active={selectedDeptId === (d.id || d._id)} onPress={() => setSelectedDeptId(d.id || d._id || '')} />
                ))}
              </ScrollView>
              {!editingEmp ? (
                <>
                  <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 6 }]}>Primary Team</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 16 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
                    <Chip label="None" active={!selectedTeamId} onPress={() => setSelectedTeamId('')} />
                    {teams.map((t) => (
                      <Chip key={t.id || t.code} label={t.name} active={selectedTeamId === (t.id || t._id)} onPress={() => setSelectedTeamId(t.id || t._id || '')} />
                    ))}
                  </ScrollView>
                </>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                <Button title="Cancel" variant="secondary" onPress={() => setEmpModal(false)} style={{ flex: 1 }} />
                <Button title={editingEmp ? 'Save' : 'Create'} loading={saving} onPress={() => void saveEmployee()} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ============ Add / Edit Department Sheet ============ */}
      <Modal transparent visible={deptModal} animationType="slide" onRequestClose={() => setDeptModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setDeptModal(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>
              {editingDept ? 'Edit Department' : 'New Department'}
            </Text>
            <Input label="Code" value={deptCode} onChangeText={setDeptCode} placeholder="CVAI" autoCapitalize="characters" />
            <Input label="Name" value={deptName} onChangeText={setDeptName} placeholder="Computer Vision & AI" />
            <Input label="Description (optional)" value={deptDesc} onChangeText={setDeptDesc} multiline />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setDeptModal(false)} style={{ flex: 1 }} />
              <Button title={editingDept ? 'Save' : 'Create'} loading={saving} onPress={() => void saveDepartment()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* ============ Add / Edit Team Sheet ============ */}
      <Modal transparent visible={teamModal} animationType="slide" onRequestClose={() => setTeamModal(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <Pressable style={{ flex: 1 }} onPress={() => setTeamModal(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <View style={styles.sheetHandle} />
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>
              {editingTeam ? 'Edit Team' : 'New Team'}
            </Text>
            <Input label="Code" value={teamCode} onChangeText={setTeamCode} placeholder="VISION" autoCapitalize="characters" />
            <Input label="Team Name" value={teamName} onChangeText={setTeamName} placeholder="VisionLab Squad" />
            <Input label="Focus Area" value={teamFocus} onChangeText={setTeamFocus} />
            <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 6 }]}>Department</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 14 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
              <Chip label="None" active={!teamDeptId} onPress={() => setTeamDeptId('')} />
              {departments.map((d) => (
                <Chip key={d.id || d.code} label={d.name} active={teamDeptId === (d.id || d._id)} onPress={() => setTeamDeptId(d.id || d._id || '')} />
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setTeamModal(false)} style={{ flex: 1 }} />
              <Button title={editingTeam ? 'Save' : 'Create'} loading={saving} onPress={() => void saveTeam()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* ============ One-Time Credentials Dialog ============ */}
      <Modal transparent visible={Boolean(tempCredModal)} animationType="fade" onRequestClose={() => setTempCredModal(null)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay, justifyContent: 'center', padding: 24 }]}>
          <View style={[styles.dialog, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary }]}>One-Time Credentials</Text>
            <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 6 }]}>
              Share securely with the employee. This temporary password is not stored in plaintext and cannot be viewed again.
            </Text>
            <View style={[styles.credBox, { backgroundColor: palette.inputBg }]}>
              <Text style={[Typography.micro, { color: palette.textTertiary }]}>EMPLOYEE ID</Text>
              <Text selectable style={[Typography.heading, { color: palette.primary, marginTop: 2 }]}>{tempCredModal?.empId}</Text>
              <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 10 }]}>TEMPORARY PASSWORD</Text>
              <Text selectable style={[Typography.heading, { color: palette.textPrimary, marginTop: 2 }]}>{tempCredModal?.password}</Text>
            </View>
            <Button title="Done" fullWidth onPress={() => setTempCredModal(null)} />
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
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  controls: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm + 2,
    marginBottom: Spacing.md,
  },
  segmentedTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.pill,
  },
  segmentActive: {
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 12,
    gap: 12,
  },
  rowTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 70,
  },
  avatarWrap: {
    position: 'relative',
  },
  statusDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPill: {
    minWidth: 26,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalBg: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: Radii.xl + 4,
    borderTopRightRadius: Radii.xl + 4,
    paddingHorizontal: Spacing.xl,
    paddingTop: 10,
    paddingBottom: Spacing.xl,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148,163,184,0.45)',
    marginBottom: Spacing.md,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginBottom: Spacing.sm,
  },
  profileHero: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  groupLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 6,
    marginTop: 4,
    marginLeft: 4,
  },
  insetGroup: {
    borderRadius: Radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Spacing.md,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 11,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 12,
  },
  groupDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 44,
  },
  dangerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: Radii.lg,
  },
  dialog: {
    borderRadius: Radii.xl,
    padding: Spacing.xl,
  },
  credBox: {
    padding: Spacing.lg,
    borderRadius: Radii.md,
    marginVertical: Spacing.md,
  },
});
