import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassPillButton } from '../../src/components/glass/GlassComponents';
import { Badge, Button, Card, Chip, EmptyState, Input } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { ProjectItem, ResearchExperimentItem } from '../../src/types/domain';
import { humanize, statusTone } from '../../src/utils/format';

export default function ResearchLabScreen() {
  const { palette } = useTheme();
  const { showSuccess, showError } = useToast();
  const [items, setItems] = useState<ResearchExperimentItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [objective, setObjective] = useState('');
  const [hypothesis, setHypothesis] = useState('');
  const [methodology, setMethodology] = useState('');
  const [results, setResults] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [eRes, pRes] = await Promise.all([
        apiRequest<ResearchExperimentItem[]>('/research'),
        apiRequest<{ items: ProjectItem[] }>('/projects?limit=50'),
      ]);
      setItems(eRes || []);
      setProjects(pRes.items || []);
      if (!projectId && pRes.items?.[0]) setProjectId(pRes.items[0].id);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createExp = async () => {
    if (!title.trim() || !projectId) return;
    try {
      await apiRequest('/research', {
        method: 'POST',
        body: { projectId, title: title.trim(), objective, hypothesis, methodology, results, status: 'ACTIVE' },
      });
      setCreateOpen(false);
      setTitle('');
      setObjective('');
      setHypothesis('');
      setMethodology('');
      setResults('');
      showSuccess('Experiment recorded');
      await load();
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to save experiment');
    }
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Research Lab"
        subtitle="Hypotheses, experiments & findings"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
        rightAction={<GlassPillButton icon="add" label="New Experiment" onPress={() => setCreateOpen(true)} />}
      />

      {loading && items.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><ActivityIndicator size="large" color={palette.primary} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={<EmptyState icon="flask-outline" title="No experiments logged" message="Tap + to document an R&D experiment." />}
          renderItem={({ item }) => (
            <Card style={{ marginBottom: Spacing.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{item.experimentId}</Text>
                <Badge label={humanize(item.status)} tone={statusTone(item.status)} />
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 6 }]}>{item.title}</Text>
              {item.hypothesis ? (
                <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4 }]}>
                  Hypothesis: {item.hypothesis}
                </Text>
              ) : null}
              {item.results ? (
                <Text style={[Typography.caption, { color: palette.success, marginTop: 4 }]}>
                  Results: {item.results}
                </Text>
              ) : null}
              {item.metrics && Object.keys(item.metrics).length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {Object.entries(item.metrics).map(([k, v]) => (
                    <Badge key={k} label={`${k}: ${v}`} tone="secondary" />
                  ))}
                </View>
              ) : null}
            </Card>
          )}
        />
      )}

      <Modal transparent visible={createOpen} animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <ScrollView style={[styles.sheet, { backgroundColor: palette.surfaceElevated, maxHeight: '88%' }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Log Experiment</Text>
            <Input label="Title" value={title} onChangeText={setTitle} placeholder="Quantized ViT latency study" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 12 }}>
              {projects.map((p) => (
                <Chip key={p.id} label={p.name} active={projectId === p.id} onPress={() => setProjectId(p.id)} />
              ))}
            </ScrollView>
            <Input label="Objective" multiline value={objective} onChangeText={setObjective} />
            <Input label="Hypothesis" multiline value={hypothesis} onChangeText={setHypothesis} />
            <Input label="Methodology" multiline value={methodology} onChangeText={setMethodology} />
            <Input label="Initial Results" multiline value={results} onChangeText={setResults} />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 24 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setCreateOpen(false)} style={{ flex: 1 }} />
              <Button title="Save" onPress={() => void createExp()} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </Modal>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, padding: Spacing.xl },
});
