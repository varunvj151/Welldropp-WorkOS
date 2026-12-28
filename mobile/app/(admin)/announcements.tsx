import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader, GlassPillButton } from '../../src/components/glass/GlassComponents';
import { Badge, Button, Card, Chip, EmptyState, Input } from '../../src/components/ui/CoreUI';
import { apiRequest } from '../../src/services/api';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { formatRelativeTime, priorityTone } from '../../src/utils/format';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  priority: string;
  audience: string;
  createdAt: string;
  publishedBy?: { fullName: string };
}

export default function AnnouncementsScreen() {
  const { palette } = useTheme();
  const { showSuccess, showError } = useToast();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT' | 'URGENT'>('NORMAL');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AnnouncementItem[]>('/announcements');
      setItems(res || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const publish = async () => {
    if (title.trim().length < 2 || body.trim().length < 5) return;
    try {
      await apiRequest('/announcements', { method: 'POST', body: { title: title.trim(), body: body.trim(), priority, audience: 'ALL' } });
      setOpen(false);
      setTitle('');
      setBody('');
      showSuccess('Announcement Broadcasted', 'Push notifications dispatched to active employees.');
      await load();
    } catch (err) {
      showError('Failed', err instanceof Error ? err.message : 'Unable to publish');
    }
  };

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Announcements"
        subtitle="Company-wide broadcasts & push alerts"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
        rightAction={<GlassPillButton icon="add" label="Broadcast" onPress={() => setOpen(true)} />}
      />
      {loading && items.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><ActivityIndicator size="large" color={palette.primary} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
          ListEmptyComponent={<EmptyState icon="megaphone-outline" title="No announcements" message="Tap + to send a company-wide alert." />}
          renderItem={({ item }) => (
            <Card style={{ marginBottom: Spacing.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Badge label={item.priority} tone={priorityTone(item.priority)} />
                <Text style={[Typography.micro, { color: palette.textTertiary }]}>{formatRelativeTime(item.createdAt)}</Text>
              </View>
              <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: 6 }]}>{item.title}</Text>
              <Text style={[Typography.body, { color: palette.textSecondary, marginTop: 4 }]}>{item.body}</Text>
            </Card>
          )}
        />
      )}

      <Modal transparent visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={[styles.modalBg, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surfaceElevated }]}>
            <Text style={[Typography.title, { color: palette.textPrimary, marginBottom: 12 }]}>Broadcast Announcement</Text>
            <Input label="Headline" value={title} onChangeText={setTitle} />
            <Input label="Message" multiline value={body} onChangeText={setBody} />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              {(['NORMAL', 'IMPORTANT', 'URGENT'] as const).map((p) => (
                <Chip key={p} label={p} active={priority === p} onPress={() => setPriority(p)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setOpen(false)} style={{ flex: 1 }} />
              <Button title="Broadcast Now" onPress={() => void publish()} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  modalBg: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, padding: Spacing.xl },
});
