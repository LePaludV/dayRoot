import { expect, it } from 'bun:test';
import { dayBounds } from '../dayMedia.ts';

for (const day of ['2026-03-29', '2026-10-25', '2026-12-31']) {
  it(`sélectionne du premier au dernier instant local du ${day}`, () => {
    const { createdAfter, createdBefore } = dayBounds(day);
    expect(createdAfter + 1).toBe(Date.parse(`${day}T00:00:00`));
    expect(createdBefore - 1).toBe(Date.parse(`${day}T23:59:59.999`));
  });
}
