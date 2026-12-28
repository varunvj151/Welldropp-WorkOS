import { Redirect } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AmbientBackdrop } from '../src/components/glass/GlassComponents';
import { Typography } from '../src/theme/tokens';
import { useTheme } from '../src/theme/ThemeContext';
import { useAuth } from '../src/store/AuthContext';

export default function IndexGate() {
  const { user, loading } = useAuth();
  const { palette } = useTheme();

  if (loading) {
    return (
      <AmbientBackdrop>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 12 }]}>
            Loading WellDropp WorkOS...
          </Text>
        </View>
      </AmbientBackdrop>
    );
  }

  if (!user) return <Redirect href="/(auth)/login" />;
  if (user.mustChangePassword) return <Redirect href="/(auth)/change-password" />;
  if (user.role === 'ADMIN') return <Redirect href="/(admin)/dashboard" />;
  return <Redirect href="/(worker)/home" />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
