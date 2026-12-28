import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { Radii, Spacing, Typography } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';

/**
 * Crisp high-contrast solid card for dense content (tasks, forms, tables, logs).
 * Pairs with GlassCard used selectively for hero/navigation surfaces.
 */
export const Card: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padding?: number;
}> = ({ children, style, onPress, padding = Spacing.lg }) => {
  const { palette, isDark } = useTheme();
  const cardStyle = [
    styles.solidCard,
    {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      padding,
      shadowColor: palette.shadowColor,
      shadowOpacity: isDark ? 0.25 : 0.06,
    },
  ];
  if (!onPress) return <View style={[cardStyle, style]}>{children}</View>;
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        cardStyle,
        style,
        { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] },
      ]}
    >
      {children}
    </Pressable>
  );
};

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  style,
  fullWidth = false,
}) => {
  const { palette } = useTheme();
  const height = size === 'sm' ? 38 : size === 'lg' ? 52 : 46;
  const textColor =
    variant === 'outline' || variant === 'ghost'
      ? palette.primary
      : variant === 'secondary'
        ? palette.textPrimary
        : '#FFFFFF';

  const content = (
    <View style={styles.btnContent}>
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={textColor} /> : null}
          <Text
            style={[
              size === 'sm' ? Typography.caption : Typography.bodySemi,
              { color: textColor, fontWeight: '600' },
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </View>
  );

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        {
          opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
          borderRadius: Radii.md,
          overflow: 'hidden',
          alignSelf: fullWidth ? 'stretch' : 'auto',
        },
        style,
      ]}
    >
      {variant === 'primary' ? (
        <LinearGradient
          colors={[palette.primary, palette.secondary]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.btnBase, { height }]}
        >
          {content}
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.btnBase,
            {
              height,
              backgroundColor:
                variant === 'danger'
                  ? palette.danger
                  : variant === 'success'
                    ? palette.success
                    : variant === 'secondary'
                      ? palette.surfaceMuted
                      : 'transparent',
              borderWidth: variant === 'outline' ? 1.2 : 0,
              borderColor: variant === 'outline' ? palette.primary : 'transparent',
            },
          ]}
        >
          {content}
        </View>
      )}
    </Pressable>
  );
};

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  rightElement?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  icon,
  rightElement,
  style,
  ...rest
}) => {
  const { palette } = useTheme();
  return (
    <View style={styles.inputGroup}>
      {label ? (
        <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 6 }]}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: palette.inputBg,
            borderColor: error ? palette.danger : palette.border,
          },
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={palette.textTertiary} /> : null}
        <TextInput
          placeholderTextColor={palette.textTertiary}
          style={[
            Typography.body,
            styles.textInput,
            { color: palette.textPrimary },
            style,
          ]}
          {...rest}
        />
        {rightElement}
      </View>
      {error ? (
        <Text style={[Typography.micro, { color: palette.danger, marginTop: 4 }]}>{error}</Text>
      ) : null}
    </View>
  );
};

export type BadgeTone = 'primary' | 'secondary' | 'success' | 'warning' | 'danger' | 'neutral';

export const Badge: React.FC<{ label: string; tone?: BadgeTone }> = ({
  label,
  tone = 'neutral',
}) => {
  const { palette } = useTheme();
  const colors: Record<BadgeTone, { bg: string; fg: string }> = {
    primary: { bg: palette.primarySoft, fg: palette.primary },
    secondary: { bg: palette.secondarySoft, fg: palette.secondary },
    success: { bg: palette.successSoft, fg: palette.success },
    warning: { bg: palette.warningSoft, fg: palette.warning },
    danger: { bg: palette.dangerSoft, fg: palette.danger },
    neutral: { bg: palette.surfaceMuted, fg: palette.textSecondary },
  };
  const c = colors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      <Text style={[Typography.micro, { color: c.fg }]}>{label}</Text>
    </View>
  );
};

export const Chip: React.FC<{
  label: string;
  active?: boolean;
  onPress: () => void;
}> = ({ label, active = false, onPress }) => {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: active ? palette.primary : palette.surface,
          borderColor: active ? palette.primary : palette.border,
        },
      ]}
    >
      <Text
        style={[
          Typography.caption,
          { color: active ? '#FFFFFF' : palette.textSecondary, fontWeight: active ? '600' : '500' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

export const Avatar: React.FC<{ name: string; size?: number; accent?: string }> = ({
  name,
  size = 40,
  accent,
}) => {
  const { palette } = useTheme();
  const initials = (name || 'WD')
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <LinearGradient
      colors={[accent || palette.primary, palette.secondary]}
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: Math.round(size * 0.36) }}>
        {initials}
      </Text>
    </LinearGradient>
  );
};

export const ProgressBar: React.FC<{
  value: number;
  height?: number;
  color?: string;
}> = ({ value, height = 7, color }) => {
  const { palette } = useTheme();
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <View style={[styles.progressTrack, { height, backgroundColor: palette.surfaceMuted }]}>
      <LinearGradient
        colors={color ? [color, color] : [palette.primary, palette.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ width: `${pct}%`, height: '100%', borderRadius: Radii.pill }}
      />
    </View>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, actionLabel, onAction }) => {
  const { palette } = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <Text
        style={[Typography.heading, { color: palette.textPrimary, flex: 1, marginRight: Spacing.sm }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} style={{ flexShrink: 0 }}>
          <Text style={[Typography.caption, { color: palette.primary, fontWeight: '600' }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

export const EmptyState: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, message, actionLabel, onAction }) => {
  const { palette } = useTheme();
  return (
    <View style={styles.stateBox}>
      <View style={[styles.stateIcon, { backgroundColor: palette.primarySoft }]}>
        <Ionicons name={icon} size={28} color={palette.primary} />
      </View>
      <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: Spacing.md }]}>
        {title}
      </Text>
      <Text
        style={[
          Typography.body,
          { color: palette.textSecondary, textAlign: 'center', marginTop: 4 },
        ]}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Button
          title={actionLabel}
          onPress={onAction}
          variant="outline"
          size="sm"
          style={{ marginTop: Spacing.md }}
        />
      ) : null}
    </View>
  );
};

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => {
  const { palette } = useTheme();
  return (
    <View style={styles.stateBox}>
      <View style={[styles.stateIcon, { backgroundColor: palette.dangerSoft }]}>
        <Ionicons name="alert-circle-outline" size={28} color={palette.danger} />
      </View>
      <Text style={[Typography.heading, { color: palette.textPrimary, marginTop: Spacing.md }]}>
        Unable to load data
      </Text>
      <Text style={[Typography.body, { color: palette.textSecondary, textAlign: 'center', marginTop: 4 }]}>
        {message}
      </Text>
      {onRetry ? (
        <Button title="Try Again" onPress={onRetry} variant="primary" size="sm" style={{ marginTop: Spacing.md }} />
      ) : null}
    </View>
  );
};

export const OfflineBanner: React.FC<{ pendingCount: number; onSync?: () => void }> = ({
  pendingCount,
  onSync,
}) => {
  const { palette } = useTheme();
  return (
    <View style={[styles.offlineBanner, { backgroundColor: palette.warningSoft, borderColor: palette.warning }]}>
      <Ionicons name="cloud-offline-outline" size={16} color={palette.warning} />
      <Text style={[Typography.caption, { color: palette.textPrimary, flex: 1 }]}>
        Offline mode — showing cached data
        {pendingCount > 0 ? ` • ${pendingCount} queued update${pendingCount === 1 ? '' : 's'}` : ''}
      </Text>
      {onSync && pendingCount > 0 ? (
        <Pressable onPress={onSync}>
          <Text style={[Typography.caption, { color: palette.primary, fontWeight: '700' }]}>Sync</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  solidCard: {
    borderRadius: Radii.lg,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 2,
  },
  btnBase: {
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.md,
  },
  btnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  inputGroup: {
    marginBottom: Spacing.md,
    minWidth: 0,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.md,
    minHeight: 48,
    minWidth: 0,
    gap: Spacing.sm,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    width: '100%',
    paddingVertical: 10,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    alignSelf: 'flex-start',
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    width: '100%',
    borderRadius: Radii.pill,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxxl,
    paddingHorizontal: Spacing.xl,
  },
  stateIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radii.md,
    borderWidth: 1,
    marginBottom: Spacing.md,
  },
});
