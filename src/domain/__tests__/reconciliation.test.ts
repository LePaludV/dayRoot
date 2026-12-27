import { describe, expect, it } from 'bun:test';

import { resolveDayState } from '../dayState.ts';
import { assertDateIso } from '../filename.ts';
import { reconcileStorageIndex } from '../reconciliation.ts';

function makeIdGen(prefix = 'rec') {
  let seq = 0;
  return { nextId: () => `${prefix}-${++seq}` };
}

describe('reconcileStorageIndex', () => {
  it('détecte les clips CLOUD_ONLY sans les marquer locaux, et détecte CONFLICT_META', () => {
    const d1 = assertDateIso('2026-12-20');
    const d2 = assertDateIso('2026-12-21');
    const d3 = assertDateIso('2026-12-22');

    const result = reconcileStorageIndex({
      existingDays: [],
      existingClips: [],
      localFiles: [
        {
          uri: `memory://root/${d1}.mp4`,
          name: `${d1}.mp4`,
          sizeBytes: 1000,
          sha256: 'hash-same',
          durationMs: 1000,
          modifiedAt: 100,
        },
        {
          uri: `memory://root/${d3}.mp4`,
          name: `${d3}.mp4`,
          sizeBytes: 1000,
          sha256: 'hash-local',
          durationMs: 1000,
          modifiedAt: 100,
        },
        {
          uri: 'memory://root/notes.txt',
          name: 'notes.txt',
          sizeBytes: 12,
          sha256: null,
          durationMs: 0,
          modifiedAt: 100,
        },
      ],
      remoteFiles: [
        {
          fileId: 'rf-1',
          name: `${d1}.mp4`,
          dateIso: d1,
          versionNum: 1,
          sizeBytes: 1000,
          sha256: 'hash-same',
          modifiedAt: 200,
        },
        {
          fileId: 'rf-2',
          name: `${d2}.mp4`,
          dateIso: d2,
          versionNum: 1,
          sizeBytes: 2000,
          sha256: 'hash-cloud',
          modifiedAt: 200,
        },
        {
          fileId: 'rf-3',
          name: `${d3}.mp4`,
          dateIso: d3,
          versionNum: 1,
          sizeBytes: 1000,
          sha256: 'hash-remote-diff',
          modifiedAt: 200,
        },
      ],
      remoteProvider: 'kdrive',
      now: 5000,
      idGenerator: makeIdGen(),
    });

    expect(result.ignoredLocalFilenames).toEqual(['notes.txt']);
    expect(result.clips).toHaveLength(3);
    const offline = reconcileStorageIndex({
      existingDays: result.days, existingClips: result.clips, localFiles: [],
      remoteProvider: null, remoteFiles: [], now: 6000, idGenerator: makeIdGen(),
    });
    expect(offline.clips.filter(clip => clip.isRemote)).toHaveLength(3);
    expect(offline.clips.some(clip => clip.isLocal)).toBe(false);

    const day1 = result.days.find((day) => day.dateIso === d1) ?? null;
    const day2 = result.days.find((day) => day.dateIso === d2) ?? null;
    const day3 = result.days.find((day) => day.dateIso === d3) ?? null;

    expect(resolveDayState(d1, day1, result.clips).state).toBe('SYNCED');
    expect(resolveDayState(d2, day2, result.clips)).toMatchObject({
      state: 'CLOUD_ONLY',
      canDownloadFromCloud: true,
    });
    expect(resolveDayState(d3, day3, result.clips).state).toBe('CONFLICT_META');
  });

  it('repasse needsSelection à true si une nouvelle version arrive depuis le cloud', () => {
    const d1 = assertDateIso('2026-12-22');

    const firstPass = reconcileStorageIndex({
      existingDays: [],
      existingClips: [],
      localFiles: [
        {
          uri: `memory://root/${d1}.mp4`,
          name: `${d1}.mp4`,
          sizeBytes: 1000,
          sha256: 'h1',
          durationMs: 1000,
          modifiedAt: 100,
        },
      ],
      remoteFiles: [],
      remoteProvider: 'kdrive',
      now: 1000,
      idGenerator: makeIdGen('first'),
    });

    const firstDay = firstPass.days[0];
    expect(firstDay?.needsSelection).toBe(false);

    const secondPass = reconcileStorageIndex({
      existingDays: firstPass.days.map((day) => ({
        ...day,
        selectionConfirmedAt: 1500,
      })),
      existingClips: firstPass.clips,
      localFiles: [
        {
          uri: `memory://root/${d1}.mp4`,
          name: `${d1}.mp4`,
          sizeBytes: 1000,
          sha256: 'h1',
          durationMs: 1000,
          modifiedAt: 100,
        },
      ],
      remoteFiles: [
        {
          fileId: 'rf-v2',
          name: `${d1}_v2.mp4`,
          dateIso: d1,
          versionNum: 2,
          sizeBytes: 1500,
          sha256: 'h2',
          modifiedAt: 2000,
        },
      ],
      remoteProvider: 'kdrive',
      now: 2500,
      idGenerator: makeIdGen('second'),
    });

    expect(secondPass.clips).toHaveLength(2);
    expect(secondPass.days[0]?.needsSelection).toBe(true);
    expect(resolveDayState(d1, secondPass.days[0] ?? null, secondPass.clips)).toMatchObject({
      state: 'MULTI_VERSION',
      needsSelection: true,
    });
  });
});
