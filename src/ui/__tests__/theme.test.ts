import { expect, it } from 'bun:test';
import { parsePreference, resolveTheme, themes } from '../theme.ts';

it('suit le téléphone par défaut et ignore une ancienne valeur inconnue', () => {
  expect(parsePreference(null)).toBe('system');
  expect(parsePreference('unknown')).toBe('system');
  expect(resolveTheme('system', 'dark')).toBe('dark');
  expect(resolveTheme('system', 'light')).toBe('light');
  expect(resolveTheme('system', null)).toBe('light');
});

it('respecte les choix explicites enregistrés même si le téléphone change de mode', () => {
  for (const value of ['light', 'dark'] as const) {
    expect(resolveTheme(parsePreference(value), 'light')).toBe(value);
    expect(resolveTheme(parsePreference(value), 'dark')).toBe(value);
  }
});

function luminance(hex: string) {
  const channel = (start: number) => {
    const c = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
for (const [mode, { colors, badges }] of Object.entries(themes)) {
  it(`assure le contraste des textes, boutons et badges en mode ${mode}`, () => {
    for (const bg of [colors.bg, colors.surface, colors.surfaceElevated]) {
      for (const fg of [colors.textPrimary, colors.textSecondary, colors.accent]) {
        expect(contrast(bg, fg)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(colors.accentText, colors.accent)).toBeGreaterThanOrEqual(4.5);
    for (const { bg, fg } of Object.values(badges))
      expect(contrast(bg, fg)).toBeGreaterThanOrEqual(4.5);
  });
}
