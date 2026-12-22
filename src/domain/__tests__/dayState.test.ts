import { describe, expect, it } from 'bun:test';

import { buildCompilationPreflight, resolveDayState } from '../dayState.ts';
import { assertDateIso } from '../filename.ts';
import type { ClipRecord, DayRecord } from '../models.ts';

function makeClip(overrides: Partial<ClipRecord> = {}): ClipRecord {
  const dateIso = overrides.dateIso ?? assertDateIso('2026-12-22');
  return {
    id: overrides.id ?? 'clip-1',
    dateIso,
    versionNum: overrides.versionNum ?? 1,
    filename: overrides.filename ?? `${dateIso}.mp4`,
    sourceType: overrides.sourceType ?? 'video',
    durationMs: overrides.durationMs ?? 1000,
    sha256: 'sha256' in overrides ? (overrides.sha256 ?? null) : 'aaa',
    remoteSha256: 'remoteSha256' in overrides ? (overrides.remoteSha256 ?? null) : null,
    sizeBytes: 'sizeBytes' in overrides ? (overrides.sizeBytes ?? null) : 1024,
    remoteSizeBytes: 'remoteSizeBytes' in overrides ? (overrides.remoteSizeBytes ?? null) : null,
    localUri: 'localUri' in overrides ? (overrides.localUri ?? null) : `memory://root/${dateIso}.mp4`,
    isLocal: overrides.isLocal ?? true,
    remoteProvider: 'remoteProvider' in overrides ? (overrides.remoteProvider ?? null) : null,
    remoteFileId: 'remoteFileId' in overrides ? (overrides.remoteFileId ?? null) : null,
    remotePath: 'remotePath' in overrides ? (overrides.remotePath ?? null) : null,
    remoteEtag: 'remoteEtag' in overrides ? (overrides.remoteEtag ?? null) : null,
    isRemote: overrides.isRemote ?? false,
    metaConflict: overrides.metaConflict ?? false,
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
  };
}

describe('day state machine & compilation preflight', () => {
  const d1 = assertDateIso('2026-12-20');
  const d2 = assertDateIso('2026-12-21');
  const d3 = assertDateIso('2026-12-22');
  const d4 = assertDateIso('2026-12-23');
  const d5 = assertDateIso('2026-12-24');

  it('couvre les 6 états du domaine : EMPTY, LOCAL_ONLY, CLOUD_ONLY, SYNCED, MULTI_VERSION, CONFLICT_META', () => {
    expect(resolveDayState(d1, null, [])).toMatchObject({
      state: 'EMPTY',
      needsSelection: false,
      canDownloadFromCloud: false,
    });

    expect(resolveDayState(d1, null, [makeClip({ dateIso: d1, isLocal: true, isRemote: false })])).toMatchObject({
      state: 'LOCAL_ONLY',
      badgeLabel: 'Local',
      needsSelection: false,
    });

    expect(
      resolveDayState(d1, null, [
        makeClip({
          dateIso: d1,
          isLocal: false,
          localUri: null,
          sha256: null,
          sizeBytes: null,
          isRemote: true,
          remoteProvider: 'kdrive',
          remoteFileId: 'rf-1',
          remoteSizeBytes: 1024,
        }),
      ]),
    ).toMatchObject({
      state: 'CLOUD_ONLY',
      badgeLabel: 'Cloud',
      canDownloadFromCloud: true,
    });

    expect(
      resolveDayState(d1, null, [
        makeClip({
          dateIso: d1,
          isLocal: true,
          isRemote: true,
          sha256: 'same-hash',
          remoteSha256: 'same-hash',
          remoteSizeBytes: 1024,
        }),
      ]),
    ).toMatchObject({
      state: 'SYNCED',
      badgeLabel: 'OK',
      hasMetaConflict: false,
    });

    const multiClips = [
      makeClip({ id: 'c1', dateIso: d1, versionNum: 1, filename: `${d1}.mp4` }),
      makeClip({ id: 'c2', dateIso: d1, versionNum: 2, filename: `${d1}_v2.mp4` }),
    ];
    expect(resolveDayState(d1, null, multiClips)).toMatchObject({
      state: 'MULTI_VERSION',
      badgeLabel: '2 versions',
      needsSelection: true,
      activeClipId: null,
    });

    const resolvedDay: DayRecord = {
      dateIso: d1,
      selectedClipId: 'c2',
      needsSelection: false,
      selectionConfirmedAt: 2000,
      updatedAt: 2000,
    };
    expect(resolveDayState(d1, resolvedDay, multiClips)).toMatchObject({
      state: 'MULTI_VERSION',
      needsSelection: false,
      activeClipId: 'c2',
    });

    expect(
      resolveDayState(d1, null, [
        makeClip({
          dateIso: d1,
          isLocal: true,
          isRemote: true,
          sha256: 'hash-local',
          remoteSha256: 'hash-remote',
        }),
      ]),
    ).toMatchObject({
      state: 'CONFLICT_META',
      badgeLabel: 'Conflit',
      hasMetaConflict: true,
    });
  });

  it('construit le pré-flight check de compilation', () => {
    const days: DayRecord[] = [
      {
        dateIso: d4,
        selectedClipId: null,
        needsSelection: true,
        selectionConfirmedAt: null,
        updatedAt: 1000,
      },
    ];

    const clips: ClipRecord[] = [
      makeClip({ id: 'sync', dateIso: d1, isLocal: true, isRemote: true, sha256: 'h1', remoteSha256: 'h1', remoteSizeBytes: 1024 }),
      // d2 manquant
      makeClip({
        id: 'cloud',
        dateIso: d3,
        isLocal: false,
        localUri: null,
        sha256: null,
        sizeBytes: null,
        isRemote: true,
        remoteProvider: 'kdrive',
        remoteFileId: 'rf-3',
        remoteSizeBytes: 2048,
      }),
      makeClip({ id: 'mv1', dateIso: d4, versionNum: 1, filename: `${d4}.mp4` }),
      makeClip({ id: 'mv2', dateIso: d4, versionNum: 2, filename: `${d4}_v2.mp4` }),
      makeClip({
        id: 'conflict',
        dateIso: d5,
        isLocal: true,
        isRemote: true,
        sha256: 'local-h',
        remoteSha256: 'remote-h',
      }),
    ];

    const preflight = buildCompilationPreflight(d1, d5, days, clips);
    expect(preflight.readyLocalClips.map((c) => c.id)).toEqual(['sync']);
    expect(preflight.missingDates).toEqual([d2]);
    expect(preflight.cloudOnlyDates).toEqual([d3]);
    expect(preflight.unresolvedMultiVersionDates).toEqual([d4]);
    expect(preflight.conflictDates).toEqual([d5]);
    expect(preflight.canExportWithoutIntervention).toBe(false);
  });
});
