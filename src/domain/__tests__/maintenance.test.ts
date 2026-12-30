import { expect, it } from 'bun:test';
import { canClearStaging, formatSize } from '../maintenance.ts';
it('protège les vidéos originales, les versions et les travaux récents', () => {
  const now = 200000000;
  for (const file of ['2026-12-01.mp4', '2026-12-01_v2.mp4', 'notes.txt', '../2026-12-22_old.mp4'])
    expect(canClearStaging(file, 1, now)).toBe(false);
  expect(canClearStaging('compilation_2026-12-01_to_2026-12-22.mp4', now, now)).toBe(true);
  expect(canClearStaging('2026-12-22_id-abc-123.mp4', now, now)).toBe(false);
  expect(canClearStaging('2026-12-22_id-abc-123.mp4', 1, now)).toBe(true);
  expect(formatSize(1048576)).toBe('1 Mo');
});
