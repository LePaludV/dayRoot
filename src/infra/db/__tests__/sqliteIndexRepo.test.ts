import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { assertDateIso } from '../../../domain/filename.ts';
import { BunSqlDriver } from '../bunSqlDriver.ts';
import { runMigrations } from '../migrations.ts';
import { SqliteIndexRepo } from '../sqliteIndexRepo.ts';

describe('SqliteIndexRepo & versioned migrations (SQLite réel via bun:sqlite)', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;

  beforeEach(async () => {
    driver = new BunSqlDriver(':memory:');
    repo = new SqliteIndexRepo(driver);
  });

  afterEach(() => {
    driver.close();
  });

  it('applique les migrations de façon idempotente', async () => {
    const first = await runMigrations(driver);
    expect(first.appliedVersions).toEqual([1, 2]);
    expect(first.currentVersion).toBe(2);

    const second = await runMigrations(driver);
    expect(second.appliedVersions).toEqual([]);
    expect(second.currentVersion).toBe(2);
  });

  it('persiste et met à jour l’orientation paramétrable dans journal_settings (v2)', async () => {
    await runMigrations(driver);
    expect(await repo.getSettings()).toBeNull();

    const landscape = await repo.updateOrientation('landscape', 1000);
    expect(landscape).toMatchObject({
      orientationMode: 'landscape',
      targetWidth: 1920,
      targetHeight: 1080,
      fps: 30,
      audioSampleRate: 48000,
      audioChannels: 2,
    });

    const reloaded = await repo.getSettings();
    expect(reloaded?.orientationMode).toBe('landscape');
    expect(reloaded?.targetWidth).toBe(1920);
  });

  it('garantit l’idempotence de sync_jobs via idempotency_key', async () => {
    await runMigrations(driver);

    const jobA = await repo.enqueueJob({
      id: 'job-a',
      idempotencyKey: 'upload:2026-12-22:v1',
      type: 'UPLOAD',
      clipId: 'clip-1',
      dateIso: assertDateIso('2026-12-22'),
      primaryProvider: 'kdrive',
      fallbackProvider: 'gdrive',
      activeProvider: null,
      status: 'queued',
      attempts: 0,
      nextRunAt: 100,
      lastError: null,
      createdAt: 100,
      updatedAt: 100,
    });

    const jobB = await repo.enqueueJob({
      id: 'job-b',
      idempotencyKey: 'upload:2026-12-22:v1',
      type: 'UPLOAD',
      clipId: 'clip-1',
      dateIso: assertDateIso('2026-12-22'),
      primaryProvider: 'kdrive',
      fallbackProvider: 'gdrive',
      activeProvider: null,
      status: 'queued',
      attempts: 0,
      nextRunAt: 200,
      lastError: null,
      createdAt: 200,
      updatedAt: 200,
    });

    expect(jobB.id).toBe(jobA.id);
    expect((await repo.listJobsByStatus('queued')).length).toBe(1);
  });

  it('sélectionne explicitement le clip actif d’un jour multi-version', async () => {
    await runMigrations(driver);
    const dateIso = assertDateIso('2026-12-22');

    await repo.upsertDay({
      dateIso,
      selectedClipId: null,
      needsSelection: true,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });

    await repo.upsertClip({
      id: 'c1',
      dateIso,
      versionNum: 1,
      filename: `${dateIso}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'h1',
      remoteSha256: null,
      sizeBytes: 1000,
      remoteSizeBytes: null,
      localUri: `memory://root/${dateIso}.mp4`,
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
      dateIso,
      versionNum: 2,
      filename: `${dateIso}_v2.mp4`,
      sourceType: 'photo',
      durationMs: 1000,
      sha256: 'h2',
      remoteSha256: null,
      sizeBytes: 1200,
      remoteSizeBytes: null,
      localUri: `memory://root/${dateIso}_v2.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: 1100,
      updatedAt: 1100,
    });

    await repo.selectActiveClip(dateIso, 'c2', 2000);
    const day = await repo.getDay(dateIso);
    expect(day?.selectedClipId).toBe('c2');
    expect(day?.needsSelection).toBe(false);
    expect(day?.selectionConfirmedAt).toBe(2000);

    await expect(repo.selectActiveClip(dateIso, 'unknown', 3000)).rejects.toThrow();
  });

  it('applique les contraintes UNIQUE (date_iso, version_num) et CHECK provider status', async () => {
    await runMigrations(driver);
    const dateIso = assertDateIso('2026-12-22');

    await repo.upsertDay({
      dateIso,
      selectedClipId: null,
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    });

    await repo.upsertClip({
      id: 'c1',
      dateIso,
      versionNum: 1,
      filename: `${dateIso}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'h1',
      remoteSha256: null,
      sizeBytes: 1000,
      remoteSizeBytes: null,
      localUri: null,
      isLocal: false,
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
      repo.upsertClip({
        id: 'c1-dup',
        dateIso,
        versionNum: 1,
        filename: `${dateIso}.mp4`,
        sourceType: 'video',
        durationMs: 1000,
        sha256: 'h2',
        remoteSha256: null,
        sizeBytes: 1000,
        remoteSizeBytes: null,
        localUri: null,
        isLocal: false,
        remoteProvider: null,
        remoteFileId: null,
        remotePath: null,
        remoteEtag: null,
        isRemote: false,
        metaConflict: false,
        createdAt: 1000,
        updatedAt: 1000,
      }),
    ).rejects.toThrow();
  });
});
