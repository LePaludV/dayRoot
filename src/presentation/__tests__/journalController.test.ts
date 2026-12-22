import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { assertDateIso } from '../../domain/filename.ts';
import type { VideoProfile } from '../../domain/mediaProfile.ts';
import type { ClipMediaMetadata } from '../../domain/models.ts';
import type { MediaPipeline } from '../../domain/ports.ts';
import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { JournalController } from '../journalController.ts';

class MockControllerMedia implements MediaPipeline {
  readonly backend = 'mock' as const;
  private readonly storage: InMemoryStorageAdapter;
  private seq = 0;

  constructor(storage: InMemoryStorageAdapter) {
    this.storage = storage;
  }

  async trimVideo1s(
    _inputUri: string,
    _startSec: number,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    const meta: ClipMediaMetadata = {
      sha256: `sha-${++this.seq}`,
      sizeBytes: 500_000,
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
    const meta: ClipMediaMetadata = {
      sha256: `sha-${++this.seq}`,
      sizeBytes: 400_000,
      durationMs: 1000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
    this.storage.seedStagingFile(outputStagingUri, meta);
    return meta;
  }

  async compileClips(
    localClipUris: readonly string[],
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    const meta: ClipMediaMetadata = {
      sha256: `compile-sha-${++this.seq}`,
      sizeBytes: 1_000_000,
      durationMs: localClipUris.length * 1000,
      width: profile.width,
      height: profile.height,
      hasAudio: true,
    };
    this.storage.seedStagingFile(outputStagingUri, meta);
    return meta;
  }
}

describe('JournalController (intégration UI -> Domain -> SQLite réel)', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let controller: JournalController;
  let seq = 0;

  beforeEach(async () => {
    seq = 0;
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
    controller = new JournalController({
      repo,
      storage,
      media: new MockControllerMedia(storage),
      clock: { now: () => 1_700_000_000_000 + seq * 1000 },
      idGenerator: { nextId: () => `id-${++seq}` },
    });
  });

  afterEach(() => {
    driver.close();
  });

  it('orchestre création multi-version, sélection du clip actif, réglages orientation et suppression confirmée', async () => {
    const dateIso = assertDateIso('2026-12-22');

    const initialSettings = await controller.setOrientation('landscape');
    expect(initialSettings.orientationMode).toBe('landscape');
    expect(initialSettings.resolutionLabel).toBe('1920×1080');

    const first = await controller.createClip({
      dateIso,
      sourceType: 'video',
      sourceUri: 'file:///raw1.mov',
    });
    const second = await controller.createClip({
      dateIso,
      sourceType: 'photo',
      sourceUri: 'file:///photo.jpg',
    });

    const calendarBefore = await controller.loadMonth(2026, 12, dateIso);
    expect(calendarBefore.stats.multiVersionDays).toBe(1);
    expect(calendarBefore.stats.unresolvedDays).toBe(1);

    const resolved = await controller.selectActiveClip(dateIso, second.clip.id);
    expect(resolved.needsSelection).toBe(false);
    expect(resolved.versions.find((v) => v.id === second.clip.id)?.isActive).toBe(true);

    const preflight = await controller.runCompilationPreflight(
      assertDateIso('2026-12-20'),
      assertDateIso('2026-12-22'),
    );
    expect(preflight.canExportDirectly).toBe(true);
    expect(preflight.readyLocalCount).toBe(1);

    const compiled = await controller.runCompilation(
      assertDateIso('2026-12-20'),
      assertDateIso('2026-12-22'),
      'strict',
    );
    expect(compiled.includedClipIds).toEqual([second.clip.id]);

    await controller.deleteClip({
      clipId: first.clip.id,
      filename: first.clip.filename,
      confirmedByUser: true,
      confirmedAt: 9999,
    });
    const afterDelete = await controller.openDay(dateIso);
    expect(afterDelete.versions).toHaveLength(1);
  });

  it('enfile un téléchargement cloud idempotent et remonte les alertes auth_required', async () => {
    const dCloud = assertDateIso('2026-12-21');
    await repo.upsertProvider({
      id: 'kdrive',
      priority: 1,
      enabled: true,
      rootFolderId: 'k-root',
      rootFolderPath: '/1SE',
      accountEmail: 'user@example.ch',
      connectedAt: 1000,
      lastSyncAt: null,
      status: 'auth_required',
    });
    await repo.upsertDay({
      dateIso: dCloud,
      selectedClipId: 'cloud-clip',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });
    await repo.upsertClip({
      id: 'cloud-clip',
      dateIso: dCloud,
      versionNum: 1,
      filename: `${dCloud}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: null,
      remoteSha256: 'remote-h',
      sizeBytes: null,
      remoteSizeBytes: 1024,
      localUri: null,
      isLocal: false,
      remoteProvider: 'kdrive',
      remoteFileId: 'rf-1',
      remotePath: null,
      remoteEtag: null,
      isRemote: true,
      metaConflict: false,
      createdAt: 1000,
      updatedAt: 1000,
    });

    const jobA = await controller.requestCloudDownload('cloud-clip');
    const jobB = await controller.requestCloudDownload('cloud-clip');
    expect(jobB.id).toBe(jobA.id);

    const summary = await controller.getSyncStatusSummary();
    expect(summary.queuedCount).toBe(1);
    expect(summary.authRequiredProviders).toEqual(['kdrive']);

    const settings = await controller.loadSettings();
    expect(settings.hasAuthAlert).toBe(true);
    expect(settings.providers[0]?.needsReconnect).toBe(true);
  });
});
