import { describe, expect, it } from 'bun:test';

import {
  assertDateIso,
  formatClipFilename,
  formatCompilationFilename,
  isValidDateIso,
  parseClipFilename,
} from '../filename.ts';
import type { DateIso } from '../models.ts';

describe('filename parser & formatter', () => {
  it('valide les dates calendaires réelles (années bissextiles incluses)', () => {
    expect(isValidDateIso('2026-12-22')).toBe(true);
    expect(isValidDateIso('2024-02-29')).toBe(true);
    expect(isValidDateIso('2026-02-29')).toBe(false);
    expect(isValidDateIso('2026-02-30')).toBe(false);
    expect(isValidDateIso('2026-13-01')).toBe(false);
    expect(isValidDateIso('2026-00-10')).toBe(false);
    expect(isValidDateIso('26-12-22')).toBe(false);
  });

  it('parse le format canonique YYYY-MM-DD.mp4 et les versions _v2 / _v10', () => {
    expect(parseClipFilename('2026-12-22.mp4')).toEqual({
      dateIso: '2026-12-22' as DateIso,
      versionNum: 1,
      rawFilename: '2026-12-22.mp4',
      canonicalFilename: '2026-12-22.mp4',
      isCanonical: true,
      isLegacyExplicitV1: false,
      hasLeadingZeroVersion: false,
    });

    expect(parseClipFilename('2026-12-22_v2.mp4')).toEqual({
      dateIso: '2026-12-22' as DateIso,
      versionNum: 2,
      rawFilename: '2026-12-22_v2.mp4',
      canonicalFilename: '2026-12-22_v2.mp4',
      isCanonical: true,
      isLegacyExplicitV1: false,
      hasLeadingZeroVersion: false,
    });

    expect(parseClipFilename('2026-12-22_v10.mp4')?.versionNum).toBe(10);
  });

  it('rejette les noms invalides, dates impossibles, _v0 et path traversal', () => {
    expect(parseClipFilename('2026-02-30.mp4')).toBeNull();
    expect(parseClipFilename('2026-12-22_v0.mp4')).toBeNull();
    expect(parseClipFilename('2026-12-22_v1.mp4')).toBeNull();
    expect(parseClipFilename('2026-12-22_v02.mp4')).toBeNull();
    expect(parseClipFilename('2026-12-22.mov')).toBeNull();
    expect(parseClipFilename('2026-12-22.MP4')).toBeNull();
    expect(parseClipFilename('../2026-12-22.mp4')).toBeNull();
    expect(parseClipFilename('subdir/2026-12-22.mp4')).toBeNull();
    expect(parseClipFilename('compilation_2026-01-01_to_2026-12-31.mp4')).toBeNull();
  });

  it('peut tolérer _v1 ou _v02 uniquement en mode scan non canonique', () => {
    const legacyV1 = parseClipFilename('2026-12-22_v1.mp4', {
      allowNonCanonicalVersion: true,
    });
    expect(legacyV1).toEqual({
      dateIso: '2026-12-22' as DateIso,
      versionNum: 1,
      rawFilename: '2026-12-22_v1.mp4',
      canonicalFilename: '2026-12-22.mp4',
      isCanonical: false,
      isLegacyExplicitV1: true,
      hasLeadingZeroVersion: false,
    });

    const leadingZero = parseClipFilename('2026-12-22_v02.mp4', {
      allowNonCanonicalVersion: true,
    });
    expect(leadingZero?.isCanonical).toBe(false);
    expect(leadingZero?.hasLeadingZeroVersion).toBe(true);
    expect(leadingZero?.canonicalFilename).toBe('2026-12-22_v2.mp4');
  });

  it('formate les noms de clips et compilations et lève sur entrées invalides', () => {
    expect(formatClipFilename(assertDateIso('2026-12-22'), 1)).toBe('2026-12-22.mp4');
    expect(formatClipFilename(assertDateIso('2026-12-22'), 3)).toBe('2026-12-22_v3.mp4');
    expect(() => formatClipFilename(assertDateIso('2026-12-22'), 0)).toThrow();
    expect(() => assertDateIso('2026-02-30')).toThrow();

    expect(
      formatCompilationFilename(assertDateIso('2026-12-01'), assertDateIso('2026-12-31')),
    ).toBe('compilation_2026-12-01_to_2026-12-31.mp4');
    expect(() =>
      formatCompilationFilename(assertDateIso('2026-12-31'), assertDateIso('2026-12-01')),
    ).toThrow();
  });
});
