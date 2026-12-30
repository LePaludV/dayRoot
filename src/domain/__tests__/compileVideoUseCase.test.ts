import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { compileDateRange } from '../compileVideoUseCase.ts';
import { assertDateIso } from '../filename.ts';
import type { VideoProfile } from '../mediaProfile.ts';
import type { ClipMediaMetadata } from '../models.ts';
import type { MediaPipeline } from '../ports.ts';

class SpyCompileMediaPipeline implements MediaPipeline {
  readonly backend = 'mock' as const;
  receivedUris: readonly string[] = [];
  receivedProfile: VideoProfile | null = null;

  async trimVideo1s(): Promise<ClipMediaMetadata> {
    throw new Error('non utilisé');
  }

  async photoToClip1s(): Promise<ClipMediaMetadata> {
    throw new Error('non utilisé');
  }

  async compileClips(
    localClipUris: readonly string[],
    _outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    this.receivedUris = localClipUris;
    this.receivedProfile = profile;
    return {
      sha256: 'compiled-sha',
      sizeBytes: 3_000_000,
      durationMs: localClipUris.length * 1000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
  }
}

describe('compileDateRange', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let media: SpyCompileMediaPipeline;

  beforeEach(async () => {
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
    media = new SpyCompileMediaPipeline();
  });

  afterEach(() => {
    driver.close();
  });

  it('bloque en mode strict si des clips CLOUD_ONLY existent, et compile en exclude_cloud_only', async () => {
    const d1 = assertDateIso('2026-12-20');
    const d2 = assertDateIso('2026-12-21');
    const d3 = assertDateIso('2026-12-22');

    await repo.updateOrientation('landscape', 500);
    await repo.upsertDay({
      dateIso: d1,
      selectedClipId: 'c1',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });
    await repo.upsertDay({
      dateIso: d2,
      selectedClipId: 'c2',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });
    await repo.upsertDay({
      dateIso: d3,
      selectedClipId: 'c3',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });

    await repo.upsertClip({
      id: 'c1',
      dateIso: d1,
      versionNum: 1,
      filename: `${d1}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'h1',
      remoteSha256: null,
      sizeBytes: 1000,
      remoteSizeBytes: null,
      localUri: `memory://root/${d1}.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: 1000,
      updatedAt: 1000,
    });
    await repo.upsertClip({
      id: 'c2',
      dateIso: d2,
      versionNum: 1,
      filename: `${d2}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: null,
      remoteSha256: 'h2',
      sizeBytes: null,
      remoteSizeBytes: 1000,
      localUri: null,
      isLocal: false,
      remoteProvider: 'kdrive',
      remoteFileId: 'rf-2',
      remotePath: null,
      remoteEtag: null,
      isRemote: true,
      metaConflict: false,
      createdAt: 1000,
      updatedAt: 1000,
    });
    await repo.upsertClip({
      id: 'c3',
      dateIso: d3,
      versionNum: 1,
      filename: `${d3}.mp4`,
      sourceType: 'photo',
      durationMs: 1000,
      sha256: 'h3',
      remoteSha256: null,
      sizeBytes: 1000,
      remoteSizeBytes: null,
      localUri: `memory://root/${d3}.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: 1000,
      updatedAt: 1000,
    });

    await expect(
      compileDateRange({ repo, storage, media }, { startDate: d1, endDate: d3 }),
    ).rejects.toThrow();

    const result = await compileDateRange(
      { repo, storage, media },
      { startDate: d1, endDate: d3, policy: 'exclude_cloud_only' },
    );

    expect(result.outputFilename).toBe('compilation_2026-12-20_to_2026-12-22.mp4');
    expect(result.includedClipIds).toEqual(['c1', 'c3']);
    expect(result.preflight.cloudOnlyDates).toEqual([d2]);
    expect(media.receivedUris).toEqual([`memory://root/${d1}.mp4`, `memory://root/${d3}.mp4`]);
    expect(media.receivedProfile?.orientation).toBe('landscape');

    const single = await compileDateRange({ repo, storage, media }, { startDate: d3, endDate: d3 });
    expect(single.includedClipIds).toEqual(['c3']);
    media.compileClips = async () => {
      throw new Error('Annulé');
    };
    await expect(
      compileDateRange({ repo, storage, media }, { startDate: d3, endDate: d3 }),
    ).rejects.toThrow('Annulé');
    expect(storage.removedStagingUris).toEqual([single.outputStagingUri]);
    expect(single.preflight.cloudOnlyDates).toEqual([]);
    expect((await repo.listDays([d3, d3])).map((day) => day.dateIso)).toEqual([d3]);
    expect((await repo.listAllClips([d1, d2])).map((clip) => clip.dateIso).sort()).toEqual([
      d1,
      d2,
    ]);
  });
});
