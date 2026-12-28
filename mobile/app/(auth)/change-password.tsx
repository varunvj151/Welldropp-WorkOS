import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackdrop, GlassSurface } from '../../src/components/glass/GlassComponents';
import { Button, Input } from '../../src/components/ui/CoreUI';
import { useAuth } from '../../src/store/AuthContext';
import { useToast } from '../../src/store/ToastContext';
import { Radii, Spacing, Typography } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';

export default function ChangePasswordScreen() {
  const { palette } = useTheme();
  const { completePasswordChange, logout, user } = useAuth();
  const { showSuccess, showError } = useToast();
  const insets = useSafeAreaInsets();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [loading, setLoading] = useState(false);

  const checks = [
    { label: 'At least 10 characters', ok: newPassword.length >= 10 },
    { label: 'One uppercase letter (A-Z)', ok: /[A-Z]/.test(newPassword) },
    { label: 'One lowercase letter (a-z)', ok: /[a-z]/.test(newPassword) },
    { label: 'One number (0-9)', ok: /[0-9]/.test(newPassword) },
    { label: 'One special symbol (!@#$...)', ok: /[^A-Za-z0-9]/.test(newPassword) },
    { label: 'Matches confirmation', ok: Boolean(confirmPassword) && newPassword === confirmPassword },
  ];

  const handleSubmit = async () => {
    if (!currentPassword || !newPassword) {
      showError('Missing fields', 'Enter both temporary and new passwords.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showError('Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const updated = await completePasswordChange(currentPassword, newPassword);
      showSuccess('Security Updated', 'Your permanent password is now active.');
      router.replace(updated.role === 'ADMIN' ? '/(admin)/dashboard' : '/(worker)/home');
    } catch (err) {
      showError('Update failed', err instanceof Error ? err.message : 'Check password policy.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AmbientBackdrop>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[
            styles.wrap,
            { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <GlassSurface strong borderRadius={Radii.xl} padding={Spacing.xl}>
            <Text style={[Typography.title, { color: palette.textPrimary }]}>
              Create Your Password
            </Text>
            <Text style={[Typography.body, { color: palette.textSecondary, marginTop: 6, marginBottom: Spacing.lg }]}>
              Welcome {user?.fullName || ''}! For security, replace your temporary password before entering WellDropp WorkOS.
            </Text>

            <Input
              label="Temporary Password"
              icon="key-outline"
              secureTextEntry={!showCurrent}
              value={currentPassword}
              onChangeText={setCurrentPassword}
              placeholder="Issued by admin"
              rightElement={
                <Pressable onPress={() => setShowCurrent((v) => !v)} hitSlop={8}>
                  <Ionicons
                    name={showCurrent ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={palette.textTertiary}
                  />
                </Pressable>
              }
            />
            <Input
              label="New Permanent Password"
              icon="lock-closed-outline"
              secureTextEntry={!showNew}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="e.g., Welldropp#2026"
              rightElement={
                <Pressable onPress={() => setShowNew((v) => !v)} hitSlop={8}>
                  <Ionicons
                    name={showNew ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={palette.textTertiary}
                  />
                </Pressable>
              }
            />
            <Input
              label="Confirm New Password"
              icon="checkmark-circle-outline"
              secureTextEntry={!showNew}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Repeat new password"
            />

            <View style={[styles.hintBox, { backgroundColor: palette.primarySoft }]}>
              {checks.map((c) => (
                <View key={c.label} style={styles.checkRow}>
                  <Ionicons
                    name={c.ok ? 'checkmark-circle' : 'ellipse-outline'}
                    size={15}
                    color={c.ok ? palette.success : palette.textTertiary}
                  />
                  <Text
                    style={[
                      Typography.caption,
                      { color: c.ok ? palette.success : palette.textSecondary },
                    ]}
                  >
                    {c.label}
                  </Text>
                </View>
              ))}
            </View>

            <Button
              title="Set Password & Continue"
              onPress={() => void handleSubmit()}
              loading={loading}
              fullWidth
              size="lg"
              style={{ marginTop: Spacing.md }}
            />
            <Button
              title="Sign Out"
              variant="ghost"
              onPress={() => void logout()}
              fullWidth
              style={{ marginTop: Spacing.xs }}
            />
          </GlassSurface>
        </ScrollView>
      </KeyboardAvoidingView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: Spacing.lg },
  hintBox: { padding: Spacing.md, borderRadius: Radii.md, marginTop: Spacing.xs, gap: 6 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
