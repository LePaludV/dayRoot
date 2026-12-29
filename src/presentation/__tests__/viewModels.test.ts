import { changeFilmDate } from '../compilationViewModel.ts';
import { describe, expect, it } from 'bun:test';

import { assertDateIso } from '../../domain/filename.ts';
import type { ClipRecord, DayRecord } from '../../domain/models.ts';
import { buildMonthCalendarViewModel, shiftYearMonth } from '../calendarViewModel.ts';
import { buildDayDetailViewModel } from '../dayDetailViewModel.ts';

function makeClip(overrides: Partial<ClipRecord> = {}): ClipRecord {
  const dateIso = overrides.dateIso ?? assertDateIso('2026-12-22');
  return {
    id: overrides.id ?? 'c1',
    dateIso,
    versionNum: overrides.versionNum ?? 1,
    filename: overrides.filename ?? `${dateIso}.mp4`,
    sourceType: overrides.sourceType ?? 'video',
    durationMs: 1000,
    sha256: 'sha256' in overrides ? (overrides.sha256 ?? null) : 'h1',
    remoteSha256: 'remoteSha256' in overrides ? (overrides.remoteSha256 ?? null) : null,
    sizeBytes: 'sizeBytes' in overrides ? (overrides.sizeBytes ?? null) : 1024,
    remoteSizeBytes: 'remoteSizeBytes' in overrides ? (overrides.remoteSizeBytes ?? null) : null,
    localUri:
      'localUri' in overrides ? (overrides.localUri ?? null) : `memory://root/${dateIso}.mp4`,
    isLocal: overrides.isLocal ?? true,
    remoteProvider: 'remoteProvider' in overrides ? (overrides.remoteProvider ?? null) : null,
    remoteFileId: 'remoteFileId' in overrides ? (overrides.remoteFileId ?? null) : null,
    remotePath: null,
    remoteEtag: null,
    isRemote: overrides.isRemote ?? false,
    metaConflict: overrides.metaConflict ?? false,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('calendarViewModel & dayDetailViewModel', () => {
  it('construit la grille mensuelle de décembre 2026 avec les 6 états de badges et stats', () => {
    const dSync = assertDateIso('2026-12-01');
    const dLocal = assertDateIso('2026-12-02');
    const dCloud = assertDateIso('2026-12-03');
    const dMulti = assertDateIso('2026-12-04');
    const dConflict = assertDateIso('2026-12-05');

    const days: DayRecord[] = [
      {
        dateIso: dMulti,
        selectedClipId: null,
        needsSelection: true,
        selectionConfirmedAt: null,
        updatedAt: 1000,
      },
    ];

    const clips: ClipRecord[] = [
      makeClip({
        id: 'sync',
        dateIso: dSync,
        isLocal: true,
        isRemote: true,
        sha256: 'same',
        remoteSha256: 'same',
        remoteSizeBytes: 1024,
      }),
      makeClip({ id: 'local', dateIso: dLocal, isLocal: true, isRemote: false }),
      makeClip({
        id: 'cloud',
        dateIso: dCloud,
        isLocal: false,
        localUri: null,
        sha256: null,
        sizeBytes: null,
        isRemote: true,
        remoteProvider: 'kdrive',
        remoteFileId: 'rf-3',
        remoteSizeBytes: 1024,
      }),
      makeClip({ id: 'mv1', dateIso: dMulti, versionNum: 1, filename: `${dMulti}.mp4` }),
      makeClip({ id: 'mv2', dateIso: dMulti, versionNum: 2, filename: `${dMulti}_v2.mp4` }),
      makeClip({
        id: 'conf',
        dateIso: dConflict,
        isLocal: true,
        isRemote: true,
        sha256: 'local-h',
        remoteSha256: 'remote-h',
      }),
    ];

    const model = buildMonthCalendarViewModel(2026, 12, assertDateIso('2026-12-22'), days, clips);
    expect(model.monthLabel).toBe('Décembre 2026');
    expect(model.cells.length % 7).toBe(0);
    expect(model.stats).toEqual({
      filledDays: 5,
      syncedDays: 1,
      localOnlyDays: 1,
      cloudOnlyDays: 1,
      multiVersionDays: 1,
      unresolvedDays: 1,
      conflictDays: 1,
    });

    const cloudCell = model.cells.find((c) => c.dateIso === dCloud);
    expect(cloudCell?.previewUri).toBeNull();
    expect(model.cells.find((c) => c.dateIso === dMulti)?.previewUri).toBeNull();
    expect(cloudCell?.badgeState).toBe('CLOUD_ONLY');
    expect(cloudCell?.canDownloadFromCloud).toBe(true);
    expect(cloudCell?.ctaLabel).toBe('Télécharger');

    const todayCell = model.cells.find((c) => c.dateIso === '2026-12-22');
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.badgeState).toBe('EMPTY');

    expect(shiftYearMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftYearMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('affiche uniquement la version active locale dans la mosaïque', () => {
    const dateIso = assertDateIso('2026-12-22');
    const clips = [
      makeClip({ id: 'v1', dateIso, localUri: 'file:///1.mp4' }),
      makeClip({ id: 'v2', dateIso, versionNum: 2, localUri: 'file:///2.mp4' }),
      makeClip({ id: 'v3', dateIso, versionNum: 3, isLocal: false, isRemote: true }),
    ];
    const preview = (selectedClipId: string) => {
      const day = {
        dateIso,
        selectedClipId,
        needsSelection: false,
        selectionConfirmedAt: 1,
        updatedAt: 1,
      };
      return buildMonthCalendarViewModel(2026, 12, dateIso, [day], clips).cells.find(
        (c) => c.isToday,
      )?.previewUri;
    };
    expect(preview('v2')).toBe('file:///2.mp4');
    expect(preview('v3')).toBeNull();
  });

  it('construit le détail d’une journée multi-versions trié par version', () => {
    const d = assertDateIso('2026-12-22');
    const detail = buildDayDetailViewModel(
      d,
      {
        dateIso: d,
        selectedClipId: 'v2',
        needsSelection: false,
        selectionConfirmedAt: 2000,
        updatedAt: 2000,
      },
      [
        makeClip({
          id: 'v2',
          dateIso: d,
          versionNum: 2,
          filename: `${d}_v2.mp4`,
          sourceType: 'photo',
        }),
        makeClip({
          id: 'v1',
          dateIso: d,
          versionNum: 1,
          filename: `${d}.mp4`,
          isLocal: false,
          localUri: null,
          sha256: null,
          sizeBytes: null,
          isRemote: true,
          remoteProvider: 'kdrive',
          remoteSizeBytes: 512,
        }),
      ],
    );

    expect(detail.badgeState).toBe('MULTI_VERSION');
    expect(detail.needsSelection).toBe(false);
    expect(detail.versions.map((v) => v.versionNum)).toEqual([1, 2]);
    expect(detail.versions[0]?.canDownloadFromCloud).toBe(true);
    expect(detail.versions[0]?.canSelectAsActive).toBe(true);
    expect(detail.versions[1]?.isActive).toBe(true);
    expect(detail.versions[1]?.canSelectAsActive).toBe(false);
  });
});

it('conserve une période valide quand les dates du film se croisent', () => {
  const a = assertDateIso('2026-12-31');
  const b = assertDateIso('2027-01-01');
  expect(changeFilmDate([a, a], 0, b)).toEqual([b, b]);
  expect(changeFilmDate([b, b], 1, a)).toEqual([a, a]);
  expect(changeFilmDate([a, a], 1, b)).toEqual([a, b]);
});
