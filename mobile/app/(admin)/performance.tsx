import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassPillButton, GlassSurface } from '../../src/components/glass/GlassComponents';
import { Badge, Button, Card, Chip, Input } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ScoreLedgerItem, UserProfile } from '../../src/types/domain';
import { formatShortDate, humanize } from '../../src/utils/format';

export default function AdminPerformanceScreen() {
  const { palette } = useTheme();
  const { showSuccess, showError } = useToast();
  const [ledger, setLedger] = useState<ScoreLedgerItem[]>([]);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [adjOpen, setAdjOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState('');
  const [points, setPoints] = useState('10');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [lRes, uRes] = await Promise.all([
        apiRequest<{ items: ScoreLedgerItem[] }>('/performance/ledger?limit=60'),
        apiRequest<{ items: UserProfile[] }>('/workforce?status=ACTIVE&limit=100'),
      ]);
      setLedger(lRes.items || []);
      setEmployees(uRes.items || []);
      if (!targetUserId && uRes.items?.[0]) setTargetUserId(uRes.items[0].id);
    } finally {
      setLoading(false);
    }
  }, [targetUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitAdjustment = async () => {
    const val = Number(points);
    if (!targetUserId || !Number.isFinite(val) || val === 0 || reason.trim().length < 5) {
      showError('Validation', 'Select an employee, non-zero points, and a reason (5+ chars).');
      return;
    }
    try {
      await apiRequest('/performance/adjustments', {
        method: 'POST',
        body: { userId: targetUserId, earnedPoints: val, reason: reason.trim(), entryType: val > 0 ? 'BONUS' : 'REVERSAL' },
      });
      setAdjOpen(false);
      setReason('');
      showSuccess('Adjustment recorded in immutable ledger');
      await load();
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to adjust points');
    }
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Performance Pulse"
        subtitle="Immutable score transaction ledger"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
        rightAction={<GlassPillButton icon="add" label="Manual Adjustment" onPress={() => setAdjOpen(true)} />}
      />

      <View style={{ padding: Spacing.lg, paddingBottom: 0 }}>
        <GlassSurface strong borderRadius={Radii.lg} padding={Spacing.md}>
          <Text style={[Typography.micro, { color: palette.primary }]}>SCORING FORMULA</Text>
          <Text style={[Typography.bodyMedium, { color: palette.textPrimary, marginTop: 2 }]}>
            Earned = Base Points × Quality Factor
          </Text>
          <Text style={[Typography.micro, { color: palette.textSecondary, marginTop: 4 }]}>
            Base: V.Low 5 • Low 10 • Med 25 • High 50 • V.High 100
          </Text>
          <Text style={[Typography.micro, { color: palette.textSecondary, marginTop: 2 }]}>
            Quality: Excellent 1.10× • Meets 1.00× • Minor Corr 0.80× • Not Accepted 0.00×
          </Text>
        </GlassSurface>
      </View>

      {loading && ledger.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <FlatList
          data={ledger}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          renderItem={({ item }) => {
            const emp = typeof item.userId === 'object' ? item.userId : null;
            const by = typeof item.awardedBy === 'object' ? item.awardedBy : null;
            return (
              <Card padding={Spacing.md} style={{ marginBottom: Spacing.xs }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>
                      {emp?.fullName || 'Employee'} • {humanize(item.entryType)}
                    </Text>
                    <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
                      {item.reason}
                    </Text>
                    <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 2 }]}>
                      By {by?.fullName || 'Admin'} • {formatShortDate(item.awardedAt)}
                    </Text>
                  </View>
                  <Badge
                    label={`${item.earnedPoints >= 0 ? '+' : ''}${item.earnedPoints} pts`}
                    tone={item.earnedPoints >= 0 ? 'success' : 'danger'}
                  />
                </View>
              </Card>
            );
          }}
        />
      )}

      <Modal transparent visible={adjOpen} animationType="slide" onRequestClose={() => setAdjOpen(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Manual Score Adjustment</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 12 }}>
              {employees.map((e) => (
                <Chip key={e.id} label={e.fullName} active={targetUserId === e.id} onPress={() => setTargetUserId(e.id)} />
              ))}
            </ScrollView>
            <Input label="Points (+ bonus or - reversal)" keyboardType="numeric" value={points} onChangeText={setPoints} />
            <Input label="Mandatory Audit Reason" multiline value={reason} onChangeText={setReason} placeholder="Explain why this adjustment is made..." />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setAdjOpen(false)} style={{ flex: 1 }} />
              <Button title="Record Entry" onPress={() => void submitAdjustment()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, padding: Spacing.xl },
});
