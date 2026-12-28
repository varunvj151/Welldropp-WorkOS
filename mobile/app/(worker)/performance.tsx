import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { TrendLineChart } from '../../src/components/charts/Charts';
import { AmbientBackdrop, GlassCard, GlassHeader, GlassPillButton } from '../../src/components/glass/GlassComponents';
import { Badge, Card, EmptyState, ErrorState, ProgressBar, SectionHeader } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ScoreLedgerItem } from '../../src/types/domain';
import { formatShortDate, humanize } from '../../src/utils/format';

interface PerfSummary {
  totals: { allTime: number; weekly: number; monthly: number; yearly: number };
  monthlyRank: number | null;
  totalRankedParticipants: number;
  categoryBreakdown: { category: string; points: number; count: number; avgQuality: number }[];
  monthlyTrend: { month: string; points: number }[];
  achievements: { id: string; earnedAt: string; achievement: { title: string; description: string; accentColor: string } }[];
  scoreHistory: ScoreLedgerItem[];
}

export default function WorkerPerformanceScreen() {
  const { palette } = useTheme();
  const [data, setData] = useState<PerfSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await apiRequest<PerfSummary>('/performance/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load performance');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Performance Pulse"
        subtitle="Audited points, trends & badges"
        rightAction={
          <GlassPillButton
            icon="podium-outline"
            label="Leaderboard"
            onPress={() => router.push('/leaderboard-view')}
          />
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 112 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.primary} />
        }
      >
        {loading && !data ? (
          <View style={{ paddingVertical: 60, alignItems: 'center' }}>
            <ActivityIndicator size="large" color={palette.primary} />
          </View>
        ) : error && !data ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : data ? (
          <>
            <View style={styles.grid}>
              {[
                [
                  { label: 'Weekly', value: data.totals.weekly, color: palette.primary },
                  { label: 'Monthly', value: data.totals.monthly, color: palette.secondary },
                ],
                [
                  { label: 'Yearly', value: data.totals.yearly, color: palette.success },
                  { label: 'All Time', value: data.totals.allTime, color: palette.warning },
                ],
              ].map((pair, rIdx) => (
                <View key={`ptile-${rIdx}`} style={styles.gridRow}>
                  {pair.map((s) => (
                    <GlassCard key={s.label} padding={Spacing.md} borderRadius={Radii.md} style={{ flex: 1 }}>
                      <Text style={[Typography.micro, { color: palette.textSecondary }]}>{s.label.toUpperCase()}</Text>
                      <Text style={[Typography.title, { color: s.color, marginTop: 4 }]}>{s.value}</Text>
                    </GlassCard>
                  ))}
                </View>
              ))}
            </View>

            <Card style={{ marginBottom: Spacing.lg }}>
              <SectionHeader title="Monthly Trend" actionLabel="Leaderboard →" onAction={() => router.push('/leaderboard-view')} />
              <TrendLineChart data={data.monthlyTrend.map((m) => ({ label: m.month, value: m.points }))} />
            </Card>

            <SectionHeader title="Category Breakdown" />
            <Card style={{ marginBottom: Spacing.lg }}>
              {data.categoryBreakdown.length === 0 ? (
                <Text style={[Typography.caption, { color: palette.textTertiary }]}>
                  No approved task scores yet.
                </Text>
              ) : (
                data.categoryBreakdown.map((c) => {
                  const maxPts = Math.max(...data.categoryBreakdown.map((x) => x.points), 1);
                  return (
                    <View key={c.category} style={{ marginBottom: Spacing.md }}>
                      <View style={styles.rowBetween}>
                        <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>
                          {humanize(c.category)}
                        </Text>
                        <Text style={[Typography.caption, { color: palette.primary, fontWeight: '700' }]}>
                          {c.points} pts ({c.avgQuality}x avg)
                        </Text>
                      </View>
                      <View style={{ marginTop: 4 }}>
                        <ProgressBar value={(c.points / maxPts) * 100} />
                      </View>
                    </View>
                  );
                })
              )}
            </Card>

            <SectionHeader title="Achievements" />
            {data.achievements.length === 0 ? (
              <Card style={{ marginBottom: Spacing.lg }}>
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                  Complete approved tasks to unlock Welldropp badges.
                </Text>
              </Card>
            ) : (
              <View style={{ gap: Spacing.sm, marginBottom: Spacing.lg }}>
                {data.achievements.map((b) => (
                  <Card key={b.id} padding={Spacing.md}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <View style={[styles.badgeIcon, { backgroundColor: `${b.achievement?.accentColor || palette.primary}22` }]}>
                        <Ionicons name="ribbon" size={22} color={b.achievement?.accentColor || palette.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>
                          {b.achievement?.title}
                        </Text>
                        <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                          {b.achievement?.description}
                        </Text>
                      </View>
                    </View>
                  </Card>
                ))}
              </View>
            )}

            <SectionHeader title="Immutable Score History" />
            {data.scoreHistory.length === 0 ? (
              <EmptyState icon="receipt-outline" title="No ledger entries yet" message="Approved submissions will appear here." />
            ) : (
              data.scoreHistory.map((item) => (
                <Card key={item.id} padding={Spacing.md} style={{ marginBottom: Spacing.xs }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={[Typography.bodyMedium, { color: palette.textPrimary }]}>
                        {item.reason}
                      </Text>
                      <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 2 }]}>
                        {humanize(item.category)} • {formatShortDate(item.awardedAt)}
                      </Text>
                    </View>
                    <Badge
                      label={`${item.earnedPoints >= 0 ? '+' : ''}${item.earnedPoints} pts`}
                      tone={item.earnedPoints >= 0 ? 'success' : 'danger'}
                    />
                  </View>
                </Card>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  grid: { gap: Spacing.sm, marginBottom: Spacing.lg },
  gridRow: { flexDirection: 'row', gap: Spacing.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
