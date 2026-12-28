import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import { Badge, Card, Chip, EmptyState } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { DatasetItem, ModelItem, TrainingRunItem } from '../../src/types/domain';
import { humanize, statusTone } from '../../src/utils/format';

export default function VisionLabScreen() {
  const { palette } = useTheme();
  const [tab, setTab] = useState<'MODELS' | 'DATASETS' | 'RUNS' | 'COMPARE'>('MODELS');
  const [models, setModels] = useState<ModelItem[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [runs, setRuns] = useState<TrainingRunItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, d, r] = await Promise.all([
        apiRequest<ModelItem[]>('/visionlab/models'),
        apiRequest<DatasetItem[]>('/visionlab/datasets'),
        apiRequest<TrainingRunItem[]>('/visionlab/runs'),
      ]);
      setModels(m || []);
      setDatasets(d || []);
      setRuns(r || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="VisionLab"
        subtitle="Metadata registry (external GPU training)"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
      />

      <View style={{ flexShrink: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md }}>
        {(['MODELS', 'DATASETS', 'RUNS', 'COMPARE'] as const).map((t) => (
          <Chip key={t} label={humanize(t)} active={tab === t} onPress={() => setTab(t)} />
        ))}
      </View>

      {loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><ActivityIndicator size="large" color={palette.primary} /></View>
      ) : tab === 'DATASETS' ? (
        <FlatList
          data={datasets}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={<EmptyState icon="images-outline" title="No datasets registered" message="Register dataset versions and annotation batches via API or admin tools." />}
          renderItem={({ item }) => (
            <Card style={{ marginBottom: Spacing.md }}>
              <View style={styles.rowBetween}>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{item.datasetId} • {item.modality}</Text>
                <Badge label={`${item.versions.length} ver`} tone="primary" />
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 4 }]}>{item.name}</Text>
              <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>{item.taskType}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {item.classes.slice(0, 6).map((c) => <Badge key={c} label={c} tone="neutral" />)}
              </View>
              {item.versions.map((v) => (
                <Text key={v.version} style={[Typography.micro, { color: palette.success, marginTop: 6 }]}>
                  {v.version} — {v.sampleCount.toLocaleString()} samples ({v.splitSummary || 'split recorded'})
                </Text>
              ))}
            </Card>
          )}
        />
      ) : tab === 'RUNS' ? (
        <FlatList
          data={runs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={<EmptyState icon="hardware-chip-outline" title="No training runs logged" message="Log external GPU training metadata here." />}
          renderItem={({ item }) => (
            <Card style={{ marginBottom: Spacing.md }}>
              <View style={styles.rowBetween}>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{item.runId}</Text>
                <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 4 }]}>
                {typeof item.modelId === 'object' ? item.modelId?.name : 'Model Run'}
              </Text>
              <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                {item.computeTarget} • {item.epochs} epochs • {item.durationMinutes} min
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {Object.entries(item.metrics || {}).map(([k, v]) => (
                  <Badge key={k} label={`${k}: ${v}`} tone="success" />
                ))}
              </View>
            </Card>
          )}
        />
      ) : (
        <FlatList
          data={models}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={<EmptyState icon="eye-outline" title="No models registered" message="Track architectures, metrics, and deployments here." />}
          renderItem={({ item }) => (
            <Card style={{ marginBottom: Spacing.md }}>
              <View style={styles.rowBetween}>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{item.modelId} • v{item.currentVersion}</Text>
                <Badge label={humanize(item.stage)} tone={statusTone(item.stage)} />
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 4 }]}>{item.name}</Text>
              <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                {item.architecture} • {item.framework}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {Object.entries(item.latestMetrics || {}).map(([k, v]) => (
                  <Badge key={k} label={`${k}: ${v}`} tone={tab === 'COMPARE' ? 'primary' : 'secondary'} />
                ))}
              </View>
              {tab !== 'COMPARE' && item.deployments?.length > 0 ? (
                <Text style={[Typography.micro, { color: palette.success, marginTop: 8 }]}>
                  Deployed: {item.deployments[item.deployments.length - 1].environment} → {item.deployments[item.deployments.length - 1].endpointOrTarget}
                </Text>
              ) : null}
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
