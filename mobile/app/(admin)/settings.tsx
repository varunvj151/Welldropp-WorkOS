import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { AmbientBackdrop, GlassHeader } from '../../src/components/glass/GlassComponents';
import { Button, Card } from '../../src/components/ui/CoreUI';
import { useAuth } from '../../src/store/AuthContext';
import { Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';

export default function AdminSettingsScreen() {
  const { palette, isDark, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  return (
    <AmbientBackdrop>
      <GlassHeader
        title="Settings & Security"
        subtitle={user?.email || ''}
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/more' as never))}
      />
      <ScrollView contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}>
        <Card padding={0} style={{ marginBottom: Spacing.lg, overflow: 'hidden' }}>
          <View style={styles.row}>
            <Ionicons name={isDark ? 'moon-outline' : 'sunny-outline'} size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>Dark Mode</Text>
            <Switch value={isDark} onValueChange={() => void toggleTheme()} />
          </View>
          <View style={[styles.divider, { backgroundColor: palette.borderSubtle }]} />
          <Pressable style={styles.row} onPress={() => router.push('/(auth)/change-password')}>
            <Ionicons name="key-outline" size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>Change Password</Text>
            <Ionicons name="chevron-forward" size={18} color={palette.textTertiary} />
          </Pressable>
          <View style={[styles.divider, { backgroundColor: palette.borderSubtle }]} />
          <Pressable style={styles.row} onPress={() => router.push('/notifications')}>
            <Ionicons name="notifications-outline" size={20} color={palette.primary} />
            <Text style={[Typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>Push & Notification Status</Text>
            <Ionicons name="chevron-forward" size={18} color={palette.textTertiary} />
          </Pressable>
        </Card>

        <Button title="Sign Out" variant="danger" icon="log-out-outline" fullWidth onPress={() => void logout()} />
      </ScrollView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.lg, paddingVertical: 14 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
});
