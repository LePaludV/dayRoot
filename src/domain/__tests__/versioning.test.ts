import { describe, expect, it } from 'bun:test';

import { assertDateIso } from '../filename.ts';
import { allocateNextClipFilename, computeNextVersion } from '../versioning.ts';

describe('versioning (lossless monotonic)', () => {
  it('retourne 1 quand aucun clip existe', () => {
    expect(computeNextVersion([])).toBe(1);
  });

  it('incrémente au-dessus du max existant sans réutiliser les trous', () => {
    expect(computeNextVersion([1])).toBe(2);
    expect(computeNextVersion([1, 2])).toBe(3);
    expect(computeNextVersion([2, 10, 4])).toBe(11);
    expect(computeNextVersion([3])).toBe(4);
  });

  it('rejette une version existante invalide', () => {
    expect(() => computeNextVersion([0])).toThrow();
    expect(() => computeNextVersion([-2])).toThrow();
    expect(() => computeNextVersion([1.5])).toThrow();
  });

  it('alloue le nom suivant en ignorant les autres dates et en prenant en compte _vN non canoniques', () => {
    const date = assertDateIso('2026-12-22');

    expect(allocateNextClipFilename(date, [])).toEqual({
      versionNum: 1,
      filename: '2026-12-22.mp4',
    });

    expect(
      allocateNextClipFilename(date, [
        '2026-12-21.mp4',
        '2026-12-21_v9.mp4',
        '2026-12-22.mp4',
        '2026-12-22_v2.mp4',
        '2026-12-22_v03.mp4',
        'noise.txt',
      ]),
    ).toEqual({
      versionNum: 4,
      filename: '2026-12-22_v4.mp4',
    });
  });
});
