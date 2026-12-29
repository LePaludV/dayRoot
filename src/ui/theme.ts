import type { BadgeTone } from '../presentation/calendarViewModel.ts';

export const COLORS = {
  bg: '#FAFBF8',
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

export const BADGE_TONE_COLORS: Readonly<
  Record<BadgeTone, { readonly bg: string; readonly fg: string }>
> = {
  neutral: { bg: '#EBF0EC', fg: '#576961' },
  info: { bg: '#D9EEF4', fg: '#125F73' },
  warning: { bg: '#FFEACC', fg: '#854600' },
  success: { bg: '#D4EFE3', fg: '#066454' },
  danger: { bg: '#FFE4E4', fg: '#9E2020' },
};
