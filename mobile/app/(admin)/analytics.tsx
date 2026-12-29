import { session, assertCurrent } from '../../src/services/session';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BarChart } from '../../src/components/charts/Charts';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import { Badge, Button, Card, Chip, ProgressBar, SectionHeader } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useToast } from '../../src/store/ToastContext';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';

interface AnalyticsPayload {
  pointsSummary: { totalPointsAwarded: number; transactions: number };
  employeePerformance: { empId: string; fullName: string; totalPoints: number; avgQuality: number }[];
  teamComparison: { teamName: string; totalPoints: number }[];
  projectReports: { id: string; projectId: string; name: string; status: string; progress: number }[];
  overdueTasks: { id: string; taskId: string; title: string; priority: string }[];
  researchActivity: Record<string, number>;
  cvTrainingRuns: Record<string, number>;
}

export default function AdminAnalyticsScreen() {
  const { palette } = useTheme();
  const { showSuccess, showError } = useToast();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const from = new Date(Date.now() - days * 86400000).toISOString();
      const res = await apiRequest<AnalyticsPayload>(`/reports/analytics?from=${encodeURIComponent(from)}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = async (type: 'points' | 'tasks' | 'projects') => {
    const owner = session();
    try {
      const csv = await apiRequest<string>(`/reports/export/${type}`, { rawText: true });
      const filename = `welldropp-${type}-report.csv`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showSuccess(`Downloaded ${filename}`);
        return;
      }
      const file = new File(Paths.cache, String(Date.now()) + '-' + filename);
      try {
        file.write(csv);
        if (await Sharing.isAvailableAsync()) {
          assertCurrent(owner);
          await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: `Export ${type} CSV` });
        }
      } finally {
        if (file.exists) file.delete();
      }
      showSuccess(`Exported ${type} report`);
    } catch (err) {
      showError('Export failed', err instanceof Error ? err.message : 'Unable to export CSV');
    }
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Analytics & Reports"
        subtitle="Executive metrics & CSV export"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
      />
      <ScrollView
        contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
      >
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.md }}>
          {[7, 30, 90, 365].map((d) => (
            <Chip key={d} label={`${d}d`} active={days === d} onPress={() => setDays(d)} />
          ))}
        </View>

        <SectionHeader title="Export CSV Reports" />
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.lg }}>
          <Button title="Points" size="sm" variant="secondary" icon="download-outline" onPress={() => void exportCsv('points')} style={{ flex: 1 }} />
          <Button title="Tasks" size="sm" variant="secondary" icon="download-outline" onPress={() => void exportCsv('tasks')} style={{ flex: 1 }} />
          <Button title="Projects" size="sm" variant="secondary" icon="download-outline" onPress={() => void exportCsv('projects')} style={{ flex: 1 }} />
        </View>

        {loading && !data ? (
          <View style={{ paddingVertical: 60, alignItems: 'center' }}><ActivityIndicator size="large" color={palette.primary} /></View>
        ) : data ? (
          <>
            <Card style={{ marginBottom: Spacing.lg }}>
              <SectionHeader title="Points Distributed" />
              <Text style={[Typography.hero, { color: palette.primary }]}>
                {data.pointsSummary.totalPointsAwarded} pts
              </Text>
              <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                Across {data.pointsSummary.transactions} verified ledger entries
              </Text>
            </Card>

            <Card style={{ marginBottom: Spacing.lg }}>
              <SectionHeader title="Team Comparison" />
              <BarChart data={data.teamComparison.map((t) => ({ label: t.teamName, value: t.totalPoints }))} />
            </Card>

            <SectionHeader title="Top Employee Performance" />
            <Card style={{ marginBottom: Spacing.lg }}>
              {data.employeePerformance.length === 0 ? (
                <Text style={[Typography.caption, { color: palette.textTertiary }]}>No scored activity in range.</Text>
              ) : (
                data.employeePerformance.slice(0, 8).map((e) => (
                  <View key={e.empId} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>{e.fullName}</Text>
                      <Text style={[Typography.micro, { color: palette.textTertiary }]}>{e.empId} • {e.avgQuality}× avg quality</Text>
                    </View>
                    <Badge label={`${e.totalPoints} pts`} tone="success" />
                  </View>
                ))
              )}
            </Card>

            <SectionHeader title="Project Progress" />
            <Card style={{ marginBottom: Spacing.lg }}>
              {data.projectReports.map((p) => (
                <View key={p.id} style={{ marginBottom: Spacing.md }}>
                  <View style={styles.rowBetween}>
                    <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]} numberOfLines={1}>{p.name}</Text>
                    <Text style={[Typography.micro, { color: palette.primary }]}>{p.progress}%</Text>
                  </View>
                  <View style={{ marginTop: 4 }}><ProgressBar value={p.progress} /></View>
                </View>
              ))}
            </Card>

            <View style={{ flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.lg }}>
              <Card padding={Spacing.md} style={{ flex: 1 }}>
                <Text style={[Typography.micro, { color: palette.secondary }]}>RESEARCH LAB</Text>
                <Text style={[Typography.title, { color: palette.textPrimary, marginTop: 4 }]}>
                  {Object.values(data.researchActivity).reduce((a, b) => a + b, 0)}
                </Text>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>Experiments</Text>
              </Card>
              <Card padding={Spacing.md} style={{ flex: 1 }}>
                <Text style={[Typography.micro, { color: palette.primary }]}>VISIONLAB</Text>
                <Text style={[Typography.title, { color: palette.textPrimary, marginTop: 4 }]}>
                  {Object.values(data.cvTrainingRuns).reduce((a, b) => a + b, 0)}
                </Text>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>Training Runs</Text>
              </Card>
            </View>
          </>
        ) : null}
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
