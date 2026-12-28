import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import { Badge, Card } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { formatRelativeTime } from '../../src/utils/format';

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  summary: string;
  actorEmpId?: string;
  actorRole?: string;
  createdAt: string;
}

export default function AuditLogsScreen() {
  const { palette } = useTheme();
  const [items, setItems] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: AuditItem[] }>('/reports/audit-logs?limit=80');
      setItems(res.items || []);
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
        title="Audit Logs"
        subtitle="Immutable security & operations trail"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
      />
      {loading && items.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><ActivityIndicator size="large" color={palette.primary} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          renderItem={({ item }) => (
            <Card padding={Spacing.md} style={{ marginBottom: Spacing.xs }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Badge label={item.action} tone={item.action.includes('FAIL') || item.action.includes('REUSE') || item.action.includes('DEACT') ? 'danger' : 'primary'} />
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{formatRelativeTime(item.createdAt)}</Text>
              </View>
              <Text style={[Typography.bodyMedium, { color: palette.textPrimary, marginTop: 6 }]}>{item.summary}</Text>
              <Text style={[Typography.micro, { color: palette.textTertiary, marginTop: 2 }]}>
                {item.entityType} • {item.actorRole || 'SYSTEM'} {item.actorEmpId ? `(${item.actorEmpId})` : ''}
              </Text>
            </Card>
          )}
        />
      )}
    </AmbientBackdrop>
  );
}
