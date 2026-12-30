import { beforeEach, describe, expect, it } from 'bun:test';

import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { SyncWorker } from '../syncWorker.ts';
import { buildCompilationPreflight, resolveDayState } from '../dayState.ts';
import { assertDateIso } from '../filename.ts';
import {
  CloudApiError,
  type CloudProviderId,
  type RemoteClipFile,
  type SyncJobRecord,
} from '../models.ts';
import type { CloudStorageAdapter } from '../ports.ts';
import { computeBackoffMs, SyncEngine, type SyncEvent } from '../syncEngine.ts';

class MockCloudAdapter implements CloudStorageAdapter {
  readonly id: CloudProviderId;
  readonly files = new Map<string, RemoteClipFile>();
  uploadError: Error | null = null;
  listError: Error | null = null;
  downloadPayloadSize = 1024;
  downloadSha256 = 'cloud-sha';
  uploadCalls = 0;
  private readonly storage: InMemoryStorageAdapter;

  constructor(id: CloudProviderId, storage: InMemoryStorageAdapter) {
    this.id = id;
    this.storage = storage;
  }

  async ensureRootFolder(folderName: string): Promise<string> {
    return `${this.id}-folder-${folderName}`;
  }

  async listClips(_folderId: string): Promise<RemoteClipFile[]> {
    if (this.listError !== null) {
      throw this.listError;
    }
    return [...this.files.values()];
  }

  async uploadClip(
    _folderId: string,
    _localFileUri: string,
    targetName: string,
  ): Promise<RemoteClipFile> {
    this.uploadCalls += 1;
    if (this.uploadError !== null) {
      throw this.uploadError;
    }
    const file: RemoteClipFile = {
      fileId: `${this.id}-file-${this.uploadCalls}`,
      name: targetName,
      dateIso: assertDateIso(targetName.slice(0, 10)),
      versionNum: 1,
      sizeBytes: 1024,
      sha256: 'local-sha',
      etag: `etag-${this.uploadCalls}`,
      modifiedAt: 5000,
    };
    this.files.set(targetName, file);
    return file;
  }

  async downloadClip(_fileId: string, destFileUri: string): Promise<void> {
    this.storage.seedStagingFile(destFileUri, {
      sha256: this.downloadSha256,
      sizeBytes: this.downloadPayloadSize,
      durationMs: 1000,
      width: 1080,
      height: 1920,
      hasAudio: true,
    });
  }
}

describe('SyncEngine (kDrive -> Google Drive fallback & SQLite queue)', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let kdrive: MockCloudAdapter;
  let gdrive: MockCloudAdapter;
  let events: SyncEvent[];
  let now: number;
  let seq: number;

  const createEngine = (fallbackAfterAttempts = 3) =>
    new SyncEngine({
      repo,
      storage,
      providers: { kdrive, gdrive },
      clock: { now: () => now },
      idGenerator: { nextId: () => `gen-${++seq}` },
      random: { unit: () => 0.5 },
      config: {
        rootFolderName: '1SE-Souverain',
        fallbackAfterAttempts,
        onEvent: (event) => events.push(event),
      },
    });

  beforeEach(async () => {
    now = 1_700_000_000_000;
    seq = 0;
    events = [];
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
    kdrive = new MockCloudAdapter('kdrive', storage);
    gdrive = new MockCloudAdapter('gdrive', storage);

    await repo.upsertProvider({
      id: 'kdrive',
      priority: 1,
      enabled: true,
      rootFolderId: 'kdrive-root',
      rootFolderPath: '/1SE-Souverain',
      accountEmail: 'user@example.ch',
      connectedAt: now,
      lastSyncAt: null,
      status: 'ok',
    });
    await repo.upsertProvider({
      id: 'gdrive',
      priority: 2,
      enabled: true,
      rootFolderId: 'gdrive-root',
      rootFolderPath: '/1SE-Souverain',
      accountEmail: 'user@example.com',
      connectedAt: now,
      lastSyncAt: null,
      status: 'ok',
    });
  });

  const worker = () =>
    new SyncWorker({
      repo,
      engine: createEngine(),
      clock: { now: () => now },
      idGenerator: { nextId: () => `job-${++seq}` },
    });
  function seedCloud(days: number) {
    for (let i = 0; i < days; i++) {
      const dateIso = assertDateIso(new Date(Date.UTC(2016, 0, 1 + i)).toISOString().slice(0, 10));
      const name = `${dateIso}.mp4`;
      kdrive.files.set(name, {
        name,
        dateIso,
        fileId: String(i),
        versionNum: 1,
        sizeBytes: 1024,
        modifiedAt: now,
      });
    }
  }

  it('indexe dix ans de journal sans téléchargement et prépare une année bissextile', async () => {
    seedCloud(3653);
    const w = worker();
    await w.enqueueRemoteScan('kdrive', 'initial');
    await w.drain();
    const range = [assertDateIso('2020-01-01'), assertDateIso('2020-12-31')] as const;
    const preflight = buildCompilationPreflight(
      ...range,
      await repo.listDays(range),
      await repo.listAllClips(range),
    );
    expect(preflight.cloudOnlyDates).toHaveLength(366);
    expect(await repo.filledDates()).toHaveLength(3653);
    expect(preflight.readyLocalClips).toHaveLength(0);
    expect((await w.planTransfers('DOWNLOAD')).clips).toHaveLength(3653);
    expect(await repo.countJobs()).toEqual({ done: 1 });
  });

  it('restaure les seuls clips demandés sur plusieurs lots et peut recommencer après une perte locale', async () => {
    seedCloud(44);
    const w = worker();
    await w.enqueueRemoteScan('kdrive', 'initial');
    await w.drain();
    const plan = await w.planTransfers('DOWNLOAD');
    expect(plan.bytes).toBe(44 * 1024);
    const ids = new Set(plan.clips.slice(0, 43).map((c) => c.id));
    await w.queueTransfers('DOWNLOAD', ids);
    await w.queueTransfers('DOWNLOAD', ids);
    const batches: number[] = [];
    await w.drain((b) => batches.push(b.succeeded));
    expect(batches).toEqual([20, 20, 3]);
    expect((await w.planTransfers('DOWNLOAD')).clips).toHaveLength(1);
    expect((await w.planTransfers('UPLOAD')).clips).toHaveLength(0);
    const first = plan.clips[0];
    if (!first) throw Error('clip absent');
    await storage.deleteClipFile(first.filename, {
      clipId: first.id,
      filename: first.filename,
      confirmedAt: now,
      confirmedByUser: true,
    });
    await w.enqueueRemoteScan('kdrive', 'rescan');
    await w.drain();
    await w.queueTransfers('DOWNLOAD', ids);
    await w.drain();
    expect(storage.getRootFile(first.filename)).not.toBeNull();
    expect((await w.planTransfers('DOWNLOAD')).clips).toHaveLength(1);
  });

  it('sauvegarde un dossier réindexé sans envoyer la version en conflit ni les clips non sélectionnés', async () => {
    seedCloud(1);
    for (const date of ['01', '02', '03']) {
      storage.seedRootFile(`2016-01-${date}.mp4`, {
        sha256: 'local-sha',
        sizeBytes: date === '01' ? 2048 : 1024,
        durationMs: 1000,
        width: 1080,
        height: 1920,
        hasAudio: true,
      });
    }
    const w = worker();
    await w.enqueueRemoteScan('kdrive', 'scan');
    await w.drain();
    const { clips } = await w.planTransfers('UPLOAD');
    expect(clips.map((c) => c.dateIso)).toEqual([
      assertDateIso('2016-01-02'),
      assertDateIso('2016-01-03'),
    ]);
    const ids = new Set(clips.slice(0, 1).map((c) => c.id));
    await w.queueTransfers('UPLOAD', ids);
    expect(await w.countUnfinished('UPLOAD', ids)).toBe(1);
    await w.drain();
    expect(await w.countUnfinished('UPLOAD', ids)).toBe(0);
    expect(kdrive.uploadCalls).toBe(1);
    expect(kdrive.files.get('2016-01-01.mp4')?.sizeBytes).toBe(1024);
    expect(kdrive.files.has('2016-01-03.mp4')).toBe(false);
  });

  it('rejette un téléchargement tronqué même sans empreinte distante puis permet une relance', async () => {
    seedCloud(1);
    const w = worker();
    await w.enqueueRemoteScan('kdrive', 'initial');
    await w.drain();
    const ids = new Set((await w.planTransfers('DOWNLOAD')).clips.map((c) => c.id));
    kdrive.downloadPayloadSize = 512;
    await w.queueTransfers('DOWNLOAD', ids);
    await w.drain();
    expect(storage.getRootFile('2016-01-01.mp4')).toBeNull();
    expect(await repo.countJobs()).toEqual({ done: 1, retry: 1 });
    kdrive.downloadPayloadSize = 1024;
    await w.queueTransfers('DOWNLOAD', ids);
    await w.drain();
    expect(await repo.countJobs()).toEqual({ done: 2 });
  });

  it('calcule un backoff exponentiel avec jitter borné à 3600s', () => {
    expect(computeBackoffMs(1, 0)).toBe(10_000);
    expect(computeBackoffMs(1, 0.5)).toBe(12_500);
    expect(computeBackoffMs(2, 0)).toBe(20_000);
    expect(computeBackoffMs(20, 0.99)).toBe(3_600_000);
  });

  it('uploade vers kDrive en priorité (succès)', async () => {
    const dateIso = assertDateIso('2026-12-22');
    storage.seedRootFile(`${dateIso}.mp4`, {
      sha256: 'local-sha',
      sizeBytes: 1024,
      durationMs: 1000,
      width: 1080,
      height: 1920,
      hasAudio: true,
    });
    await repo.upsertDay({
      dateIso,
      selectedClipId: 'clip-1',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: now,
    });
    await repo.upsertClip({
      id: 'clip-1',
      dateIso,
      versionNum: 1,
      filename: `${dateIso}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'local-sha',
      remoteSha256: null,
      sizeBytes: 1024,
      remoteSizeBytes: null,
      localUri: `memory://root/${dateIso}.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: now,
      updatedAt: now,
    });

    const job: SyncJobRecord = await repo.enqueueJob({
      id: 'job-1',
      idempotencyKey: 'upload:clip-1',
      type: 'UPLOAD',
      clipId: 'clip-1',
      dateIso,
      primaryProvider: 'kdrive',
      fallbackProvider: 'gdrive',
      activeProvider: null,
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    const result = await createEngine().processDueJobs();
    expect(result).toEqual({ processed: 1, succeeded: 1, retried: 0, failed: 0 });
    expect(kdrive.uploadCalls).toBe(1);
    expect(gdrive.uploadCalls).toBe(0);

    const updatedClip = await repo.getClipById('clip-1');
    expect(updatedClip?.isRemote).toBe(true);
    expect(updatedClip?.remoteProvider).toBe('kdrive');

    const updatedJob = await repo.getJobById(job.id);
    expect(updatedJob?.status).toBe('done');
  });

  it('bascule kDrive en auth_required sur 401 et fallback vers Google Drive', async () => {
    const dateIso = assertDateIso('2026-12-22');
    kdrive.uploadError = new CloudApiError('kdrive', 'auth_required', 'Token expiré', 401);

    await repo.upsertDay({
      dateIso,
      selectedClipId: 'clip-1',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: now,
    });
    await repo.upsertClip({
      id: 'clip-1',
      dateIso,
      versionNum: 1,
      filename: `${dateIso}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'local-sha',
      remoteSha256: null,
      sizeBytes: 1024,
      remoteSizeBytes: null,
      localUri: `memory://root/${dateIso}.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: now,
      updatedAt: now,
    });

    await repo.enqueueJob({
      id: 'job-auth',
      idempotencyKey: 'upload:clip-1',
      type: 'UPLOAD',
      clipId: 'clip-1',
      dateIso,
      primaryProvider: 'kdrive',
      fallbackProvider: 'gdrive',
      activeProvider: null,
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    const result = await createEngine().processDueJobs();
    expect(result.succeeded).toBe(1);
    expect((await repo.getProvider('kdrive'))?.status).toBe('auth_required');
    expect((await repo.getClipById('clip-1'))?.remoteProvider).toBe('gdrive');
    expect(events.some((e) => e.type === 'auth_required' && e.provider === 'kdrive')).toBe(true);
    expect(
      events.some(
        (e) => e.type === 'fallback_triggered' && e.from === 'kdrive' && e.to === 'gdrive',
      ),
    ).toBe(true);
  });

  it('planifie des retries avec backoff sur timeout réseau puis bascule vers Google Drive au seuil', async () => {
    const dateIso = assertDateIso('2026-12-22');
    kdrive.uploadError = new CloudApiError('kdrive', 'transient', 'Timeout réseau', 504);

    await repo.upsertDay({
      dateIso,
      selectedClipId: 'clip-1',
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: now,
    });
    await repo.upsertClip({
      id: 'clip-1',
      dateIso,
      versionNum: 1,
      filename: `${dateIso}.mp4`,
      sourceType: 'video',
      durationMs: 1000,
      sha256: 'local-sha',
      remoteSha256: null,
      sizeBytes: 1024,
      remoteSizeBytes: null,
      localUri: `memory://root/${dateIso}.mp4`,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: now,
      updatedAt: now,
    });

    await repo.enqueueJob({
      id: 'job-retry',
      idempotencyKey: 'upload:retry',
      type: 'UPLOAD',
      clipId: 'clip-1',
      dateIso,
      primaryProvider: 'kdrive',
      fallbackProvider: 'gdrive',
      activeProvider: null,
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    const engine = createEngine(2);

    const firstTry = await engine.processDueJobs();
    expect(firstTry.retried).toBe(1);
    let job = await repo.getJobById('job-retry');
    expect(job?.attempts).toBe(1);
    expect(job?.status).toBe('retry');
    expect(job?.nextRunAt).toBe(now + 12_500);

    // Avant nextRunAt, rien n'est exécuté
    expect((await engine.processDueJobs()).processed).toBe(0);

    now += 13_000;
    const secondTry = await engine.processDueJobs();
    expect(secondTry.retried).toBe(1);
    job = await repo.getJobById('job-retry');
    expect(job?.attempts).toBe(2);

    now += 25_000;
    const thirdTry = await engine.processDueJobs();
    expect(thirdTry.succeeded).toBe(1);
    expect((await repo.getClipById('clip-1'))?.remoteProvider).toBe('gdrive');
    expect(gdrive.uploadCalls).toBe(1);
  });

  it('scanne un clip CLOUD_ONLY puis le télécharge uniquement à la demande via DOWNLOAD', async () => {
    const dateIso = assertDateIso('2026-12-21');
    kdrive.files.set(`${dateIso}.mp4`, {
      fileId: 'cloud-only-42',
      name: `${dateIso}.mp4`,
      dateIso,
      versionNum: 1,
      sizeBytes: 1024,
      sha256: 'cloud-sha',
      modifiedAt: now,
    });

    await repo.enqueueJob({
      id: 'job-scan',
      idempotencyKey: 'scan:kdrive:1',
      type: 'SCAN_REMOTE',
      clipId: null,
      dateIso: null,
      primaryProvider: 'kdrive',
      fallbackProvider: null,
      activeProvider: 'kdrive',
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    const engine = createEngine();
    expect((await engine.processDueJobs()).succeeded).toBe(1);

    const clipsAfterScan = await repo.getClipsByDate(dateIso);
    expect(clipsAfterScan).toHaveLength(1);
    const cloudClip = clipsAfterScan[0];
    expect(cloudClip?.isLocal).toBe(false);
    expect(cloudClip?.isRemote).toBe(true);
    expect(resolveDayState(dateIso, await repo.getDay(dateIso), clipsAfterScan).state).toBe(
      'CLOUD_ONLY',
    );
    expect(storage.getRootFile(`${dateIso}.mp4`)).toBeNull();

    // Téléchargement explicite à la demande
    await repo.enqueueJob({
      id: 'job-dl',
      idempotencyKey: `download:${cloudClip?.id ?? ''}`,
      type: 'DOWNLOAD',
      clipId: cloudClip?.id ?? null,
      dateIso,
      primaryProvider: 'kdrive',
      fallbackProvider: null,
      activeProvider: 'kdrive',
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    expect((await engine.processDueJobs()).succeeded).toBe(1);
    const clipsAfterDl = await repo.getClipsByDate(dateIso);
    expect(storage.getRootFile(`${dateIso}.mp4`)).not.toBeNull();
    expect(resolveDayState(dateIso, await repo.getDay(dateIso), clipsAfterDl).state).toBe('SYNCED');
    await repo.disconnect('kdrive');
    expect((await repo.getProvider('kdrive'))?.status).toBe('disconnected');
    expect((await repo.getClipsByDate(dateIso))[0]).toMatchObject({
      isRemote: false,
      isLocal: true,
      remoteFileId: null,
    });
  });
});
