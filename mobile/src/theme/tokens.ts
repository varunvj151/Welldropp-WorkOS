export type ThemeMode = 'light' | 'dark';

export interface Palette {
  mode: ThemeMode;
  background: string;
  backgroundSecondary: string;
  ambientOrb1: string;
  ambientOrb2: string;
  ambientOrb3: string;

  // Solid / elevated surfaces for readable dense content & forms
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  inputBg: string;

  // Selective Liquid Glass surfaces
  glassBg: string;
  glassBgStrong: string;
  glassBorder: string;
  glassHighlight: string;
  glassHighlightBottom: string;
  blurTint: 'light' | 'dark' | 'systemMaterialLight' | 'systemMaterialDark';
  blurIntensity: number;

  // Text hierarchy
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textInverse: string;

  // Brand & Semantic accents (exact product tokens)
  primary: string;
  primarySoft: string;
  secondary: string;
  secondarySoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;

  // Borders & Dividers
  border: string;
  borderSubtle: string;
  overlay: string;

  // Shadows
  shadowColor: string;
  tabBarBg: string;
}

export const LightPalette: Palette = {
  mode: 'light',
  background: '#F4F6FA',
  backgroundSecondary: '#EBEEF7',
  ambientOrb1: 'rgba(86, 120, 232, 0.16)',
  ambientOrb2: 'rgba(138, 117, 232, 0.14)',
  ambientOrb3: 'rgba(38, 162, 105, 0.08)',

  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EEF1F8',
  inputBg: '#F1F4FA',

  glassBg: 'rgba(255, 255, 255, 0.72)',
  glassBgStrong: 'rgba(255, 255, 255, 0.86)',
  glassBorder: 'rgba(255, 255, 255, 0.88)',
  glassHighlight: 'rgba(255, 255, 255, 0.65)',
  glassHighlightBottom: 'rgba(255, 255, 255, 0.08)',
  blurTint: 'light',
  blurIntensity: 42,

  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textTertiary: '#64748B',
  textInverse: '#FFFFFF',

  primary: '#5678E8',
  primarySoft: 'rgba(86, 120, 232, 0.12)',
  secondary: '#8A75E8',
  secondarySoft: 'rgba(138, 117, 232, 0.14)',
  success: '#26A269',
  successSoft: 'rgba(38, 162, 105, 0.12)',
  warning: '#E5A33C',
  warningSoft: 'rgba(229, 163, 60, 0.15)',
  danger: '#DF5A61',
  dangerSoft: 'rgba(223, 90, 97, 0.13)',

  border: 'rgba(15, 23, 42, 0.09)',
  borderSubtle: 'rgba(15, 23, 42, 0.05)',
  overlay: 'rgba(16, 21, 34, 0.45)',

  shadowColor: '#243462',
  tabBarBg: 'rgba(255, 255, 255, 0.82)',
};

export const DarkPalette: Palette = {
  mode: 'dark',
  background: '#101522',
  backgroundSecondary: '#161D30',
  ambientOrb1: 'rgba(86, 120, 232, 0.24)',
  ambientOrb2: 'rgba(138, 117, 232, 0.20)',
  ambientOrb3: 'rgba(38, 162, 105, 0.10)',

  surface: '#171F31',
  surfaceElevated: '#1E283F',
  surfaceMuted: '#202A42',
  inputBg: '#1C253A',

  glassBg: 'rgba(26, 35, 56, 0.62)',
  glassBgStrong: 'rgba(26, 35, 56, 0.84)',
  glassBorder: 'rgba(255, 255, 255, 0.14)',
  glassHighlight: 'rgba(255, 255, 255, 0.16)',
  glassHighlightBottom: 'rgba(255, 255, 255, 0.01)',
  blurTint: 'dark',
  blurIntensity: 48,

  textPrimary: '#F1F5F9',
  textSecondary: '#B3C0D8',
  textTertiary: '#8293B2',
  textInverse: '#0F172A',

  primary: '#6B8BF0',
  primarySoft: 'rgba(107, 139, 240, 0.18)',
  secondary: '#9D8AF0',
  secondarySoft: 'rgba(157, 138, 240, 0.20)',
  success: '#34BA7D',
  successSoft: 'rgba(52, 186, 125, 0.18)',
  warning: '#EDB352',
  warningSoft: 'rgba(237, 179, 82, 0.18)',
  danger: '#E86E74',
  dangerSoft: 'rgba(232, 110, 116, 0.18)',

  border: 'rgba(255, 255, 255, 0.10)',
  borderSubtle: 'rgba(255, 255, 255, 0.06)',
  overlay: 'rgba(6, 9, 16, 0.65)',

  shadowColor: '#04070D',
  tabBarBg: 'rgba(20, 27, 45, 0.84)',
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const Radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const Typography = {
  hero: { fontSize: 28, fontWeight: '700' as const, letterSpacing: -0.6, lineHeight: 34 },
  title: { fontSize: 22, fontWeight: '700' as const, letterSpacing: -0.4, lineHeight: 28 },
  heading: { fontSize: 17, fontWeight: '600' as const, letterSpacing: -0.2, lineHeight: 22 },
  body: { fontSize: 15, fontWeight: '400' as const, lineHeight: 21 },
  bodyMedium: { fontSize: 15, fontWeight: '500' as const, lineHeight: 21 },
  bodySemi: { fontSize: 15, fontWeight: '600' as const, lineHeight: 21 },
  caption: { fontSize: 13, fontWeight: '500' as const, lineHeight: 18 },
  micro: { fontSize: 11, fontWeight: '600' as const, letterSpacing: 0.3, lineHeight: 14 },
} as const;
