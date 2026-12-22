import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryTokenStore } from '../../infra/auth/secureTokenStore.ts';
import { GoogleDriveAdapter } from '../../infra/cloud/googleDriveAdapter.ts';
import { BearerAuthHttpClient, type FileTransferPort } from '../../infra/cloud/httpClient.ts';
import { KDriveAdapter } from '../../infra/cloud/kdriveAdapter.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { assertDateIso } from '../filename.ts';
import { SyncEngine } from '../syncEngine.ts';
import { SyncWorker } from '../syncWorker.ts';

describe('SyncWorker (single-flight & intégration bout-en-bout adapters HTTP)', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let seq = 0;

  beforeEach(async () => {
    seq = 0;
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
  });

  afterEach(() => {
    driver.close();
  });

  it('bascule de KDriveAdapter (401) vers GoogleDriveAdapter (200) via SyncWorker sur SQLite réel', async () => {
    const now = 1_700_000_000_000;
    const dateIso = assertDateIso('2026-12-22');

    const tokens = new InMemoryTokenStore();
    await tokens.saveTokens('kdrive', {
      accessToken: 'revoked-kdrive-token',
      refreshToken: null,
      expiresAt: null,
      scope: 'drive',
    });
    await tokens.saveTokens('gdrive', {
      accessToken: 'valid-gdrive-token',
      refreshToken: null,
      expiresAt: null,
      scope: 'https://www.googleapis.com/auth/drive.file',
    });

    const files: FileTransferPort = {
      async readBytes() {
        return new Uint8Array([1, 2, 3, 4]);
      },
      async writeBytes() {},
    };

    const kdriveHttp = new BearerAuthHttpClient({
      providerId: 'kdrive',
      tokenStore: tokens,
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        text: async () => 'unauthorized',
        json: async () => ({}),
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    });

    const gdriveHttp = new BearerAuthHttpClient({
      providerId: 'gdrive',
      tokenStore: tokens,
      fetchImpl: async (url) => {
        if (url.includes('in+parents')) {
          return {
            ok: true,
            status: 200,
            text: async () => '',
            json: async () => ({ files: [] }),
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => '',
          json: async () => ({
            id: 'gd-file-77',
            name: `${dateIso}.mp4`,
            size: '4',
            sha256Checksum: 'local-sha',
          }),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      },
    });

    const kdrive = new KDriveAdapter(kdriveHttp, files, {
      baseUrl: 'https://api.infomaniak.com/2',
      driveId: '42',
    });
    const gdrive = new GoogleDriveAdapter(gdriveHttp, files);

    await repo.upsertProvider({
      id: 'kdrive',
      priority: 1,
      enabled: true,
      rootFolderId: 'kd-root',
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
      rootFolderId: 'gd-root',
      rootFolderPath: '/1SE-Souverain',
      accountEmail: 'user@example.com',
      connectedAt: now,
      lastSyncAt: null,
      status: 'ok',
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
      sizeBytes: 4,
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
      id: 'job-e2e',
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

    const engine = new SyncEngine({
      repo,
      storage,
      providers: { kdrive, gdrive },
      clock: { now: () => now },
      idGenerator: { nextId: () => `id-${++seq}` },
      random: { unit: () => 0.25 },
      config: { rootFolderName: '1SE-Souverain' },
    });

    const worker = new SyncWorker({
      engine,
      repo,
      clock: { now: () => now },
      idGenerator: { nextId: () => `id-${++seq}` },
    });

    // Appel concurrent : single-flight doit renvoyer la même exécution
    const [r1, r2] = await Promise.all([worker.runOnce(), worker.runOnce()]);
    expect(r1).toEqual(r2);
    expect(r1.succeeded).toBe(1);

    expect((await repo.getProvider('kdrive'))?.status).toBe('auth_required');
    const syncedClip = await repo.getClipById('clip-1');
    expect(syncedClip?.isRemote).toBe(true);
    expect(syncedClip?.remoteProvider).toBe('gdrive');
    expect(syncedClip?.remoteFileId).toBe('gd-file-77');

    // Enfilement idempotent de SCAN_REMOTE
    const scanA = await worker.enqueueRemoteScan('kdrive', '2026-12-22T15');
    const scanB = await worker.enqueueRemoteScan('kdrive', '2026-12-22T15');
    expect(scanB.id).toBe(scanA.id);

    worker.stop();
    expect(await worker.runOnce()).toEqual({ processed: 0, succeeded: 0, retried: 0, failed: 0 });
  });
});
