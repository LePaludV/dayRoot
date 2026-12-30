import type { BadgeTone } from '../presentation/calendarViewModel.ts';

const light = {
  bg: '#FAFBF8',
  video: '#132723',
  selected: '#D4EFE3',
  dangerSurface: '#FFE4E4',
  surface: '#EBF0EC',
  surfaceElevated: '#FFFFFF',
  border: '#DCE6DF',
  textPrimary: '#132723',
  textSecondary: '#576961',
  accent: '#097564',
  accentText: '#FFFFFF',
  success: '#097564',
  warning: '#92550A',
  danger: '#BA3939',
  info: '#176681',
  neutral: '#556960',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const RADII = {
  sm: 9,
  md: 16,
  lg: 24,
} as const;

const lightBadges: Readonly<Record<BadgeTone, { readonly bg: string; readonly fg: string }>> = {
  neutral: { bg: '#EBF0EC', fg: '#576961' },
  info: { bg: '#D9EEF4', fg: '#125F73' },
  warning: { bg: '#FFEACC', fg: '#854600' },
  success: { bg: '#D4EFE3', fg: '#066454' },
  danger: { bg: '#FFE4E4', fg: '#9E2020' },
};

export type Palette = Readonly<Record<keyof typeof light, string>>;
const dark: Palette = {
  bg: '#0E1715',
  surface: '#192925',
  surfaceElevated: '#243832',
  border: '#38514A',
  textPrimary: '#F1F7F3',
  textSecondary: '#B2C6BE',
  accent: '#71DFC1',
  accentText: '#092720',
  success: '#71DFC1',
  warning: '#FFD08C',
  danger: '#FF9C9C',
  info: '#87D6EB',
  neutral: '#B2C6BE',
  video: '#070D0B',
  selected: '#17473C',
  dangerSurface: '#46242B',
};
const darkBadges: typeof lightBadges = {
  neutral: { bg: dark.surfaceElevated, fg: dark.neutral },
  info: { bg: '#163C49', fg: dark.info },
  warning: { bg: '#493319', fg: dark.warning },
  success: { bg: dark.selected, fg: dark.success },
  danger: { bg: dark.dangerSurface, fg: dark.danger },
};

export const themes = {
  light: { colors: light, badges: lightBadges },
  dark: { colors: dark, badges: darkBadges },
};
export type ThemePreference = 'system' | 'light' | 'dark';
export function parsePreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}
export function resolveTheme(preference: ThemePreference, system: string | null) {
  return preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
}

// Les deux feuilles de styles sont créées une seule fois par écran.
export function themedStyles<T>(create: (colors: Palette) => T) {
  return { light: create(light), dark: create(dark) };
}
