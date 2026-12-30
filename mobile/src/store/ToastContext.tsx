import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/ui/CoreUI';
import { Radii, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/ThemeContext';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastMessage {
  id: string;
  title: string;
  body?: string;
  tone?: ToastTone;
  urgentPopup?: boolean;
  onPress?: () => void;
}

interface ToastContextValue {
  clearToasts: () => void;
  showToast: (msg: Omit<ToastMessage, 'id'>) => void;
  showSuccess: (title: string, body?: string) => void;
  showError: (title: string, body?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<ToastMessage | null>(null);
  const [popup, setPopup] = useState<ToastMessage | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToasts = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setBanner(null);
    setPopup(null);
  }, []);

  const showToast = useCallback((msg: Omit<ToastMessage, 'id'>) => {
    const entry: ToastMessage = { id: String(Date.now()), ...msg };
    if (msg.tone === 'danger') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } else if (msg.tone === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }

    if (msg.urgentPopup) {
      setPopup(entry);
      return;
    }

    setBanner(entry);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setBanner(null), 4200);
  }, []);

  const showSuccess = useCallback(
    (title: string, body?: string) => showToast({ title, body, tone: 'success' }),
    [showToast]
  );

  const showError = useCallback(
    (title: string, body?: string) => showToast({ title, body, tone: 'danger' }),
    [showToast]
  );

  const toneColor = (tone?: ToastTone) => {
    if (tone === 'success') return palette.success;
    if (tone === 'warning') return palette.warning;
    if (tone === 'danger') return palette.danger;
    return palette.primary;
  };

  const toneIcon = (tone?: ToastTone): keyof typeof Ionicons.glyphMap => {
    if (tone === 'success') return 'checkmark-circle';
    if (tone === 'warning') return 'warning';
    if (tone === 'danger') return 'alert-circle';
    return 'notifications';
  };

  return (
    <ToastContext.Provider value={{ clearToasts, showToast, showSuccess, showError }}>
      {children}

      {/* Liquid Glass foreground notification banner */}
      {banner ? (
        <Animated.View
          entering={FadeInUp.duration(260)}
          exiting={FadeOutUp.duration(200)}
          style={[styles.bannerWrap, { top: insets.top + 8 }]}
          pointerEvents="box-none"
        >
          <Pressable
            onPress={() => {
              const fn = banner.onPress;
              setBanner(null);
              fn?.();
            }}
            style={[
              styles.banner,
              {
                borderColor: palette.glassBorder,
                backgroundColor: palette.glassBgStrong,
                shadowColor: palette.shadowColor,
              },
            ]}
          >
            <BlurView
              intensity={60}
              tint={palette.blurTint}
              experimentalBlurMethod="dimezisBlurView"
              style={StyleSheet.absoluteFill}
            />
            <View style={[styles.bannerIcon, { backgroundColor: `${toneColor(banner.tone)}22` }]}>
              <Ionicons name={toneIcon(banner.tone)} size={20} color={toneColor(banner.tone)} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[Typography.bodySemi, { color: palette.textPrimary }]} numberOfLines={1}>
                {banner.title}
              </Text>
              {banner.body ? (
                <Text style={[Typography.caption, { color: palette.textSecondary }]} numberOfLines={2}>
                  {banner.body}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={() => setBanner(null)} hitSlop={8}>
              <Ionicons name="close" size={18} color={palette.textTertiary} />
            </Pressable>
          </Pressable>
        </Animated.View>
      ) : null}

      {/* Prominent in-app pop-up for urgent foreground notification events */}
      <Modal transparent visible={Boolean(popup)} animationType="fade" onRequestClose={() => setPopup(null)}>
        <View style={[styles.modalBackdrop, { backgroundColor: palette.overlay }]}>
          <View
            style={[
              styles.popupCard,
              { backgroundColor: palette.surfaceElevated, borderColor: palette.glassBorder },
            ]}
          >
            <View style={[styles.popupIcon, { backgroundColor: `${toneColor(popup?.tone)}22` }]}>
              <Ionicons name={toneIcon(popup?.tone)} size={30} color={toneColor(popup?.tone)} />
            </View>
            <Text style={[Typography.title, { color: palette.textPrimary, textAlign: 'center', marginTop: Spacing.md }]}>
              {popup?.title}
            </Text>
            {popup?.body ? (
              <Text
                style={[
                  Typography.body,
                  { color: palette.textSecondary, textAlign: 'center', marginTop: Spacing.xs },
                ]}
              >
                {popup.body}
              </Text>
            ) : null}
            <View style={styles.popupActions}>
              {popup?.onPress ? (
                <Button
                  title="Open Now"
                  fullWidth
                  onPress={() => {
                    const fn = popup.onPress;
                    setPopup(null);
                    fn?.();
                  }}
                />
              ) : null}
              <Button
                title="Dismiss"
                variant="secondary"
                fullWidth
                onPress={() => setPopup(null)}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  bannerWrap: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 9999,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 10,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 20,
    shadowOpacity: 0.2,
  },
  bannerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  popupCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: Radii.xl,
    borderWidth: 1,
    padding: Spacing.xxl,
    alignItems: 'center',
  },
  popupIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupActions: {
    width: '100%',
    gap: Spacing.sm,
    marginTop: Spacing.xl,
  },
});
