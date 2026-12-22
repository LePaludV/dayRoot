import type { BadgeTone } from '../presentation/calendarViewModel.ts';

export const COLORS = {
  bg: '#0E1116',
  surface: '#161B22',
  surfaceElevated: '#1F2630',
  border: '#2D3643',
  textPrimary: '#F0F4F8',
  textSecondary: '#9AA7B8',
  accent: '#3B82F6',
  accentText: '#FFFFFF',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#38BDF8',
  neutral: '#4B5563',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const RADII = {
  sm: 6,
  md: 10,
  lg: 14,
} as const;

export const BADGE_TONE_COLORS: Readonly<Record<BadgeTone, { readonly bg: string; readonly fg: string }>> = {
  neutral: { bg: '#21262D', fg: '#9AA7B8' },
  info: { bg: '#102A43', fg: '#60A5FA' },
  warning: { bg: '#3B2806', fg: '#FBBF24' },
  success: { bg: '#06372A', fg: '#34D399' },
  danger: { bg: '#3E1111', fg: '#F87171' },
};
