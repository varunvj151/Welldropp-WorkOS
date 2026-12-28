import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import { Badge, Card, EmptyState, ErrorState, ProgressBar } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ProjectItem } from '../../src/types/domain';
import { formatShortDate, humanize, statusTone } from '../../src/utils/format';

export default function WorkerProjectsScreen() {
  const { palette } = useTheme();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ items: ProjectItem[] }>('/projects?limit=50');
      setProjects(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects');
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
      <GlassHeader title="My Projects" subtitle="Authorized engineering & lab initiatives" />
      {loading && projects.length === 0 ? (
        <View style={{ paddingVertical: 60, alignItems: 'center' }}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : error && projects.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <FlatList
          data={projects}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 112 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.primary} />
          }
          ListEmptyComponent={
            <EmptyState
              icon="folder-open-outline"
              title="No assigned projects"
              message="Projects assigned to you or your teams will appear here."
            />
          }
          renderItem={({ item }) => (
            <Card
              style={{ marginBottom: Spacing.md }}
              onPress={() => router.push(`/project/${item.id}` as never)}
            >
              <View style={styles.rowBetween}>
                <Badge label={humanize(item.category)} tone="primary" />
                <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 8 }]}>
                {item.name}
              </Text>
              <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4 }]} numberOfLines={2}>
                {item.description || 'No description provided.'}
              </Text>
              <View style={{ marginTop: 12 }}>
                <View style={styles.rowBetween}>
                  <Text style={[Typography.micro, { color: palette.textTertiary }]}>PROGRESS</Text>
                  <Text style={[Typography.micro, { color: palette.primary }]}>{item.progress}%</Text>
                </View>
                <View style={{ marginTop: 4 }}>
                  <ProgressBar value={item.progress} />
                </View>
              </View>
              <View style={[styles.rowBetween, { marginTop: 10 }]}>
                <Text style={[Typography.caption, { color: palette.textTertiary }]}>
                  {item.completedTasks || 0}/{item.totalTasks || 0} tasks • {item.completedMilestones || 0}/{item.totalMilestones || 0} milestones
                </Text>
                <Text style={[Typography.caption, { color: palette.textTertiary }]}>
                  Due {formatShortDate(item.endDate)}
                </Text>
              </View>
            </Card>
          )}
        />
      )}
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
