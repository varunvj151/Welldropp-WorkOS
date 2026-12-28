import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassSurface } from '../src/components/glass/GlassComponents';
import { Avatar, Badge, Card, Chip, EmptyState } from '../src/components/ui/CoreUI';
import { apiRequest } from '../src/services/api';
import { useAuth } from '../src/store/AuthContext';
import { Radii, Spacing, Typography } from '../src/theme/tokens';
import { useTheme } from '../src/theme/ThemeContext';
import { LeaderboardEntry } from '../src/types/domain';

const PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'ALL_TIME'] as const;
const CATEGORIES = [
  { key: 'OVERALL', label: 'Overall' },
  { key: 'PRODUCTIVITY', label: 'Productivity' },
  { key: 'QUALITY', label: 'Quality' },
  { key: 'TIMELINESS', label: 'Timeliness' },
  { key: 'CONSISTENCY', label: 'Consistency' },
  { key: 'SOFTWARE_DEV', label: 'Software' },
  { key: 'RESEARCH', label: 'Research' },
  { key: 'COMPUTER_VISION', label: 'Vision / AI' },
];

export default function LeaderboardViewScreen() {
  const { palette } = useTheme();
  const { user } = useAuth();
  const [period, setPeriod] = useState<string>('MONTHLY');
  const [category, setCategory] = useState<string>('OVERALL');
  const [scope, setScope] = useState<'COMPANY' | 'TEAM'>('COMPANY');
  const [standings, setStandings] = useState<LeaderboardEntry[]>([]);
  const [myRank, setMyRank] = useState<LeaderboardEntry | null>(null);
  const [periodLabel, setPeriodLabel] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        periodLabel: string;
        standings: LeaderboardEntry[];
        myRank: LeaderboardEntry | null;
      }>(`/leaderboard?period=${period}&category=${category}&scope=${scope}`);
      setStandings(res.standings || []);
      setMyRank(res.myRank || null);
      setPeriodLabel(res.periodLabel);
    } finally {
      setLoading(false);
    }
  }, [period, category, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const metricSuffix =
    category === 'PRODUCTIVITY'
      ? 'tasks'
      : category === 'QUALITY'
        ? 'x avg'
        : category === 'TIMELINESS'
          ? '%'
          : category === 'CONSISTENCY'
            ? 'days'
            : 'pts';

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Leaderboards"
        subtitle={`${periodLabel} • Period-specific scores`}
        showBack
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace((user?.role === 'ADMIN' ? '/(admin)/more' : '/(worker)/home') as never)
        }
      />

      <View style={styles.filters}>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
          <Chip label="Company" active={scope === 'COMPANY'} onPress={() => setScope('COMPANY')} />
          <Chip label="My Team" active={scope === 'TEAM'} onPress={() => setScope('TEAM')} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingBottom: 8, alignItems: 'center' }}>
          {PERIODS.map((p) => (
            <Chip key={p} label={p.replace('_', ' ')} active={period === p} onPress={() => setPeriod(p)} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: 'center' }}>
          {CATEGORIES.map((c) => (
            <Chip key={c.key} label={c.label} active={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </ScrollView>
      </View>

      {myRank ? (
        <View style={{ paddingHorizontal: Spacing.lg, marginBottom: Spacing.sm }}>
          <GlassSurface strong borderRadius={Radii.lg} padding={Spacing.md}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Badge label={`Your Rank #${myRank.rank}`} tone="primary" />
                <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>{myRank.fullName}</Text>
              </View>
              <Text style={[Typography.heading, { color: palette.primary }]}>
                {myRank.metricValue} {metricSuffix}
              </Text>
            </View>
          </GlassSurface>
        </View>
      ) : null}

      {loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <FlatList
          data={standings}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={
            <EmptyState
              icon="trophy-outline"
              title="No rankings for this period"
              message="Rankings populate as approved tasks earn points in this period."
            />
          }
          renderItem={({ item }) => (
            <Card
              padding={Spacing.md}
              style={{
                marginBottom: Spacing.xs,
                borderColor: item.isSelf ? palette.primary : palette.border,
              }}
            >
              <View style={styles.row}>
                <View style={styles.rankBadge}>
                  {item.rank <= 3 ? (
                    <Ionicons
                      name="medal"
                      size={22}
                      color={item.rank === 1 ? '#E5A33C' : item.rank === 2 ? '#94A3B8' : '#B47249'}
                    />
                  ) : (
                    <Text style={[Typography.bodySemi, { color: palette.textSecondary }]}>#{item.rank}</Text>
                  )}
                </View>
                <Avatar name={item.fullName} size={38} />
                <View style={{ flex: 1 }}>
                  <Text style={[Typography.bodySemi, { color: palette.textPrimary }]}>
                    {item.fullName} {item.isSelf ? '(You)' : ''}
                  </Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>
                    {item.designation} • {item.tasksScored} scored
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[Typography.heading, { color: palette.primary }]}>{item.metricValue}</Text>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>{metricSuffix}</Text>
                </View>
              </View>
            </Card>
          )}
        />
      )}
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  filters: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rankBadge: { width: 32, alignItems: 'center', justifyContent: 'center' },
});
