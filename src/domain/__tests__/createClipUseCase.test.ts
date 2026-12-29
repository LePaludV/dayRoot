import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { createClipFromMedia } from '../createClipUseCase.ts';
import { assertDateIso } from '../filename.ts';
import type { VideoProfile } from '../mediaProfile.ts';
import type { ClipMediaMetadata } from '../models.ts';
import type { MediaPipeline } from '../ports.ts';

class MockMediaPipeline implements MediaPipeline {
  readonly backend = 'mock' as const;
  lastProfile: VideoProfile | null = null;
  lastStartSec: number | null = null;
  lastOperation: 'trim' | 'photo' | 'compile' | null = null;
  private readonly storage: InMemoryStorageAdapter;
  private shaSeq = 0;

  constructor(storage: InMemoryStorageAdapter) {
    this.storage = storage;
  }

  async trimVideo1s(
    _inputUri: string,
    startSec: number,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    this.lastOperation = 'trim';
    this.lastStartSec = startSec;
    this.lastProfile = profile;
    const meta: ClipMediaMetadata = {
      sha256: `sha-${++this.shaSeq}`,
      sizeBytes: 640_000,
      durationMs: 1000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
    this.storage.seedStagingFile(outputStagingUri, meta);
    return meta;
  }

  async photoToClip1s(
    _inputUri: string,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    this.lastOperation = 'photo';
    this.lastProfile = profile;
    const meta: ClipMediaMetadata = {
      sha256: `sha-${++this.shaSeq}`,
      sizeBytes: 420_000,
      durationMs: 1000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
    this.storage.seedStagingFile(outputStagingUri, meta);
    return meta;
  }

  async compileClips(
    _localClipUris: readonly string[],
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    this.lastOperation = 'compile';
    this.lastProfile = profile;
    const meta: ClipMediaMetadata = {
      sha256: `sha-compile-${++this.shaSeq}`,
      sizeBytes: 1_500_000,
      durationMs: 2000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
    this.storage.seedStagingFile(outputStagingUri, meta);
    return meta;
  }
}

describe('createClipFromMedia', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let media: MockMediaPipeline;
  let seq = 0;

  beforeEach(async () => {
    seq = 0;
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
    media = new MockMediaPipeline(storage);
  });

  afterEach(() => {
    driver.close();
  });

  it('utilise l’orientation paramétrée dans journal_settings, commit atomiquement et enfile un upload kDrive -> gDrive', async () => {
    await repo.updateOrientation('landscape', 1000);
    const dateIso = assertDateIso('2026-12-22');

    const result = await createClipFromMedia(
      {
        storage,
        media,
        repo,
        clock: { now: () => 2000 },
        idGenerator: { nextId: () => `id-${++seq}` },
      },
      {
        dateIso,
        sourceType: 'video',
        sourceUri: 'file:///camera/raw.mov',
        startSec: 3.5,
      },
    );

    expect(media.lastOperation).toBe('trim');
    expect(media.lastStartSec).toBe(3.5);
    expect(media.lastProfile?.orientation).toBe('landscape');
    expect(media.lastProfile?.width).toBe(1920);
    expect(media.lastProfile?.height).toBe(1080);
    expect(result.clip.filename).toBe('2026-12-22.mp4');
    expect(result.uploadJob?.primaryProvider).toBe('kdrive');
    expect(result.uploadJob?.fallbackProvider).toBe('gdrive');
    expect(storage.removedStagingUris.length).toBe(1);
  });

  it('crée une version _v2 pour une photo sur une date existante et marque needs_selection', async () => {
    const dateIso = assertDateIso('2026-12-22');
    const deps = {
      storage,
      media,
      repo,
      clock: { now: () => 3000 },
      idGenerator: { nextId: () => `id-${++seq}` },
    };

    await createClipFromMedia(deps, {
      dateIso,
      sourceType: 'video',
      sourceUri: 'file:///camera/raw1.mov',
    });

    const second = await createClipFromMedia(deps, {
      dateIso,
      sourceType: 'photo',
      sourceUri: 'file:///camera/photo.jpg',
      orientationOverride: 'portrait',
    });

    expect(media.lastOperation).toBe('photo');
    expect(media.lastProfile?.orientation).toBe('portrait');
    expect(second.clip.filename).toBe('2026-12-22_v2.mp4');
    expect(second.createdNewVersion).toBe(true);
    expect((await repo.getDay(dateIso))?.needsSelection).toBe(true);
  });

  it('borne le cadrage et permet une photo fixe sans modifier le profil suivant', async () => {
    const deps = {
      storage,
      media,
      repo,
      clock: { now: () => 3000 },
      idGenerator: { nextId: () => `id-${++seq}` },
    };
    const photo = {
      dateIso: assertDateIso('2026-12-22'),
      sourceType: 'photo' as const,
      sourceUri: 'file:///camera/photo.jpg',
    };
    const edit = { zoom: 2, x: 2, y: -2, muted: true, animate: false };
    await createClipFromMedia(deps, { ...photo, edit });
    expect(media.lastProfile?.edit).toEqual({ ...edit, x: 0.5, y: -0.5 });
    expect(media.lastProfile?.photoZoomEnd).toBe(1);
    await createClipFromMedia(deps, photo);
    expect(media.lastProfile?.edit).toBeUndefined();
    expect(media.lastProfile?.photoZoomEnd).toBe(1.12);
  });
});
