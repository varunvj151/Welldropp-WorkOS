import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  Image,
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

export default function LoginScreen() {
  const { palette, toggleTheme, isDark } = useTheme();
  const { login } = useAuth();
  const { showError } = useToast();
  const insets = useSafeAreaInsets();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSignIn = async () => {
    setErrorMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg('Please enter your Employee ID or email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const profile = await login(identifier, password);
      if (profile.mustChangePassword) {
        router.replace('/(auth)/change-password');
      } else if (profile.role === 'ADMIN') {
        router.replace('/(admin)/dashboard');
      } else {
        router.replace('/(worker)/home');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to sign in';
      setErrorMsg(message);
      showError('Sign-in failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AmbientBackdrop>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + Spacing.xl, paddingBottom: insets.bottom + Spacing.xxl },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <View style={[styles.orgPill, { backgroundColor: palette.primarySoft }]}>
              <View style={[styles.dot, { backgroundColor: palette.success }]} />
              <Text style={[Typography.micro, { color: palette.primary }]}>INTERNAL EMPLOYEES ONLY</Text>
            </View>
            <Pressable
              onPress={() => void toggleTheme()}
              style={[
                styles.themeBtn,
                { backgroundColor: palette.glassBgStrong, borderColor: palette.glassBorder },
              ]}
            >
              <Ionicons
                name={isDark ? 'sunny-outline' : 'moon-outline'}
                size={18}
                color={palette.textPrimary}
              />
            </Pressable>
          </View>

          <View style={styles.brandBlock}>
            <LinearGradient
              colors={[palette.primary, palette.secondary]}
              style={styles.logoFrame}
            >
              <Image
                source={require('../../assets/icon.png')}
                style={styles.logoImg}
                resizeMode="cover"
              />
            </LinearGradient>
            <Text style={[Typography.hero, { color: palette.textPrimary, marginTop: Spacing.lg }]}>
              WellDropp WorkOS
            </Text>
            <Text
              style={[
                Typography.body,
                { color: palette.textSecondary, textAlign: 'center', marginTop: 6, maxWidth: 300 },
              ]}
            >
              Workforce, Engineering, R&D & Computer Vision Operations
            </Text>
          </View>

          <GlassSurface strong borderRadius={Radii.xl} padding={Spacing.xl}>
            <Text style={[Typography.heading, { color: palette.textPrimary, marginBottom: Spacing.xs }]}>
              Sign in to your workspace
            </Text>
            <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: Spacing.lg }]}>
              Use credentials issued by your Welldropp administrator.
            </Text>

            <Input
              label="Employee ID or Work Email"
              icon="person-outline"
              placeholder="WD-EMP-0001 or name@welldropp.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              value={identifier}
              onChangeText={setIdentifier}
            />

            <Input
              label="Password"
              icon="lock-closed-outline"
              placeholder="Enter your password"
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={() => void handleSignIn()}
              rightElement={
                <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={palette.textTertiary}
                  />
                </Pressable>
              }
            />

            {errorMsg ? (
              <View style={[styles.errBox, { backgroundColor: palette.dangerSoft }]}>
                <Ionicons name="alert-circle-outline" size={16} color={palette.danger} />
                <Text style={[Typography.caption, { color: palette.danger, flex: 1 }]}>
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            <Button
              title="Sign In"
              onPress={() => void handleSignIn()}
              loading={submitting}
              fullWidth
              size="lg"
              icon="arrow-forward-outline"
              style={{ marginTop: Spacing.sm }}
            />
          </GlassSurface>

          <View style={styles.footerNote}>
            <Ionicons name="shield-checkmark-outline" size={15} color={palette.textTertiary} />
            <Text style={[Typography.caption, { color: palette.textTertiary }]}>
              No public registration • Contact IT Admin for access
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </AmbientBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.lg,
    justifyContent: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xxl,
  },
  orgPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  themeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: Spacing.xxl,
  },
  logoFrame: {
    width: 88,
    height: 88,
    borderRadius: 24,
    padding: 2,
    shadowColor: '#5678E8',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: Spacing.sm + 2,
    borderRadius: Radii.md,
    marginBottom: Spacing.sm,
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.xl,
  },
});
