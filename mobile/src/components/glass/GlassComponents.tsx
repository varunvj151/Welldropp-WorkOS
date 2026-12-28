import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import {
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Radii, Spacing, Typography } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';

/**
 * Ambient luminous wash backdrop so selective Liquid Glass surfaces have
 * subtle depth and refraction without reducing readability or hurting FPS.
 */
export const AmbientBackdrop: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { palette, isDark } = useTheme();
  return (
    <View style={[styles.backdrop, { backgroundColor: palette.background }]}>
      <LinearGradient
        colors={
          isDark
            ? ['#101522', '#141B30', '#101522']
            : ['#F4F6FA', '#ECF1FC', '#F4F6FA']
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Soft ambient glass light orbs */}
      <View
        pointerEvents="none"
        style={[
          styles.orb,
          styles.orbTopRight,
          { backgroundColor: palette.ambientOrb1 },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.orb,
          styles.orbMidLeft,
          { backgroundColor: palette.ambientOrb2 },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.orb,
          styles.orbBottomRight,
          { backgroundColor: palette.ambientOrb3 },
        ]}
      />
      {children}
    </View>
  );
};

interface GlassSurfaceProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  strong?: boolean;
  borderRadius?: number;
  padding?: number;
}

/**
 * Selective frosted Liquid Glass panel with specular top highlight bevel,
 * fine translucent border, and soft layered shadow.
 */
export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  children,
  style,
  intensity,
  strong = false,
  borderRadius = Radii.lg,
  padding = Spacing.lg,
}) => {
  const { palette, isDark } = useTheme();
  const bg = strong ? palette.glassBgStrong : palette.glassBg;

  return (
    <View
      style={[
        styles.glassShadow,
        {
          borderRadius,
          shadowColor: palette.shadowColor,
          shadowOpacity: isDark ? 0.36 : 0.1,
          elevation: Platform.OS === 'android' ? (strong ? 6 : 3) : 0,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.glassClip,
          {
            borderRadius,
            borderColor: palette.glassBorder,
            backgroundColor: bg,
          },
        ]}
      >
        <BlurView
          intensity={intensity ?? palette.blurIntensity}
          tint={palette.blurTint}
          experimentalBlurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[palette.glassHighlight, palette.glassHighlightBottom]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <View style={{ padding }}>{children}</View>
      </View>
    </View>
  );
};

interface GlassCardProps extends GlassSurfaceProps {
  onPress?: () => void;
}

export const GlassCard: React.FC<GlassCardProps> = ({ onPress, style, ...rest }) => {
  if (!onPress) return <GlassSurface style={style} {...rest} />;
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        style,
        { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
      ]}
    >
      <GlassSurface {...rest} />
    </Pressable>
  );
};

interface GlassHeaderProps {
  title: string;
  subtitle?: string;
  leftAction?: React.ReactNode;
  rightAction?: React.ReactNode;
  showBack?: boolean;
  onBack?: () => void;
}

export const GlassHeader: React.FC<GlassHeaderProps> = ({
  title,
  subtitle,
  leftAction,
  rightAction,
  showBack,
  onBack,
}) => {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();

  return (
    <View
      style={[
        styles.headerOuter,
        {
          paddingTop: insets.top + Spacing.sm,
          borderBottomColor: palette.borderSubtle,
          backgroundColor: palette.glassBgStrong,
        },
      ]}
    >
      <BlurView
        intensity={45}
        tint={palette.blurTint}
        experimentalBlurMethod="dimezisBlurView"
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          {showBack ? (
            <Pressable
              onPress={onBack}
              hitSlop={10}
              style={[
                styles.iconPill,
                {
                  backgroundColor: palette.surfaceMuted,
                  borderColor: palette.glassBorder,
                },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={palette.textPrimary} />
            </Pressable>
          ) : (
            leftAction
          )}
          <View style={styles.headerTitleWrap}>
            <Text style={[Typography.title, { color: palette.textPrimary }]} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={[Typography.caption, { color: palette.textSecondary }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        {rightAction ? <View style={styles.headerRight}>{rightAction}</View> : null}
      </View>
    </View>
  );
};

export interface TabBarItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  badge?: number;
}

interface GlassTabBarProps {
  items: TabBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}

/**
 * Floating translucent Apple Liquid Glass-inspired bottom navigation capsule.
 * Respects Android gesture navigation / 3-button safe areas cleanly.
 */
export const GlassTabBar: React.FC<GlassTabBarProps> = ({ items, activeKey, onSelect }) => {
  const insets = useSafeAreaInsets();
  const { palette, isDark } = useTheme();

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.tabBarContainer,
        { bottom: Math.max(insets.bottom, 10) + 4 },
      ]}
    >
      <View
        style={[
          styles.tabBarShadow,
          {
            shadowColor: palette.shadowColor,
            shadowOpacity: isDark ? 0.45 : 0.16,
          },
        ]}
      >
        <View
          style={[
            styles.tabBarCapsule,
            {
              backgroundColor: palette.tabBarBg,
              borderColor: palette.glassBorder,
            },
          ]}
        >
          <BlurView
            intensity={55}
            tint={palette.blurTint}
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={[palette.glassHighlight, 'transparent']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.tabRow}>
            {items.map((item) => {
              const active = item.key === activeKey;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onSelect(item.key);
                  }}
                  style={[
                    styles.tabItem,
                    active && {
                      backgroundColor: isDark
                        ? 'rgba(107, 139, 240, 0.24)'
                        : 'rgba(86, 120, 232, 0.14)',
                    },
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={item.label}
                >
                  <View style={styles.tabIconWrap}>
                    <Ionicons
                      name={active ? item.activeIcon : item.icon}
                      size={21}
                      color={active ? palette.primary : palette.textTertiary}
                    />
                    {item.badge && item.badge > 0 ? (
                      <View style={[styles.tabBadge, { backgroundColor: palette.danger }]}>
                        <Text style={styles.tabBadgeText}>
                          {item.badge > 9 ? '9+' : item.badge}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      Typography.micro,
                      {
                        color: active ? palette.primary : palette.textTertiary,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

export const GlassPillButton: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  badge?: number;
  label?: string;
}> = ({ icon, onPress, badge, label }) => {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.pillBtn,
        {
          backgroundColor: palette.glassBgStrong,
          borderColor: palette.glassBorder,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Ionicons name={icon} size={20} color={palette.textPrimary} />
      {badge && badge > 0 ? (
        <View style={[styles.pillBadge, { backgroundColor: palette.danger }]}>
          <Text style={styles.tabBadgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
    maxWidth: '100%',
  },
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbTopRight: {
    width: 280,
    height: 280,
    top: -80,
    right: -70,
  },
  orbMidLeft: {
    width: 240,
    height: 240,
    top: '38%',
    left: -90,
  },
  orbBottomRight: {
    width: 220,
    height: 220,
    bottom: 60,
    right: -60,
  },
  glassShadow: {
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
  },
  glassClip: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  headerOuter: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconPill: {
    width: 38,
    height: 38,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBarContainer: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    alignItems: 'center',
  },
  tabBarShadow: {
    width: '100%',
    maxWidth: 460,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 10,
  },
  tabBarCapsule: {
    borderRadius: Radii.xl + 4,
    borderWidth: 1,
    overflow: 'hidden',
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: Radii.lg,
  },
  tabIconWrap: {
    position: 'relative',
  },
  tabBadge: {
    position: 'absolute',
    top: -4,
    right: -9,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
});
