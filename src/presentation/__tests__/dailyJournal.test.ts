import { expect, it } from 'bun:test';
import { assertDateIso } from '../../domain/filename.ts';
import { dailyStats, reminderMinute, friendlyError } from '../dailyJournal.ts';

it('compte chaque journée une fois et ignore le futur', () => {
  const dates = ['2024-02-29', '2024-02-28', '2024-02-28', '2024-03-01', '2024-03-05'].map((s) =>
    assertDateIso(s),
  );
  expect(dailyStats(dates, assertDateIso('2024-03-01'))).toEqual({ total: 3, current: 3, best: 3 });
  expect(dailyStats(dates, assertDateIso('2024-03-02')).current).toBe(3);
  expect(dailyStats(dates, assertDateIso('2024-03-03')).current).toBe(0);
  expect(dailyStats(dates, assertDateIso('2024-03-05'))).toEqual({ total: 4, current: 1, best: 3 });
});
it('gère le changement d’année et le premier lancement', () => {
  const today = assertDateIso('2027-01-01');
  expect(dailyStats([], today)).toEqual({ total: 0, current: 0, best: 0 });
  expect(dailyStats([assertDateIso('2026-12-31'), today], today).current).toBe(2);
});
it('valide les horaires locaux et conserve minuit', () => {
  expect(reminderMinute('00:00')).toBe(0);
  expect(reminderMinute('20:15')).toBe(1215);
  expect(reminderMinute('23:59')).toBe(1439);
  for (const value of [null, '', '24:00', '00:60', '1:00', '15:0x'])
    expect(reminderMinute(value)).toBe(-1);
});
it('donne une action utile sans exposer un chemin dans les erreurs connues', () => {
  expect(friendlyError(new Error('ENOSPC /private/path'))).toContain('Espace insuffisant');
  expect(friendlyError(new Error('EACCES /private/path'))).not.toContain('private');
  expect(friendlyError(new Error('Network request failed'))).toContain('réseau');
});
