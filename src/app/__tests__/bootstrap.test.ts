import { describe, expect, it } from 'bun:test';

import { assertDateIso } from '../../domain/filename.ts';
import type { SecureKeyValueStoreLike } from '../../infra/auth/secureTokenStore.ts';
import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import type { ExpoSqliteLikeDatabase } from '../../infra/db/expoSqlDriver.ts';
import type { SqlParam } from '../../infra/db/sqlDriver.ts';
import type { DayRootMediaNativeModule } from '../../infra/media/nativeMediaBridge.ts';
import type { DayRootStorageNativeModule } from '../../infra/storage/nativeBridge.ts';
import { bootstrapApp } from '../bootstrap.ts';

function createExpoDbMock() {
  const backing = new BunSqlDriver(':memory:');
  const database: ExpoSqliteLikeDatabase = {
    execAsync: (sql) => backing.exec(sql),
    runAsync: (sql, params) => backing.run(sql, params),
    getFirstAsync: <T extends Record<string, SqlParam>>(sql: string, params: readonly SqlParam[]) =>
      backing.get<T>(sql, params),
    getAllAsync: async <T extends Record<string, SqlParam>>(
      sql: string,
      params: readonly SqlParam[],
    ) => [...(await backing.all<T>(sql, params))],
    withExclusiveTransactionAsync: async (task) => backing.withTransaction(() => task(database)),
  };
  return { database, close: () => backing.close() };
}

describe('bootstrapApp', () => {
  it('initialise SQLite v1+v2, les deux providers déconnectés, le worker et le controller', async () => {
    const dbMock = createExpoDbMock();
    try {
      const secureMap = new Map<string, string>();
      const secureStore: SecureKeyValueStoreLike = {
        getItemAsync: async (k) => secureMap.get(k) ?? null,
        setItemAsync: async (k, v) => {
          secureMap.set(k, v);
        },
        deleteItemAsync: async (k) => {
          secureMap.delete(k);
        },
      };

      const storageModule: DayRootStorageNativeModule = {
        getStagingDir: async () => '/caches/staging',
        hasPersistentAccess: async () => true,
        beginScopedAccess: async () => 'tok',
        endScopedAccess: async () => {},
        listClipFiles: async () => [
          {
            name: '2026-12-21.mp4',
            uri: '/root/2026-12-21.mp4',
            sizeBytes: 1024,
            durationMs: 1000,
            modifiedAt: 200,
            sha256: 'existing',
          },
        ],
        existsInRoot: async () => false,
        probeFile: async () => ({
          sha256: 'abc',
          sizeBytes: 1000,
          durationMs: 1000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        }),
        commitFileAtomically: async (_root, _staging, target) => `/root/${target}`,
        removeStagingFile: async () => {},
        deleteClipFile: async () => {},
      };

      const mediaModule: DayRootMediaNativeModule = {
        backend: 'avfoundation',
        trimVideo1s: async () => ({
          sha256: 'abc',
          sizeBytes: 1000,
          durationMs: 1000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        }),
        photoToClip1s: async () => ({
          sha256: 'abc',
          sizeBytes: 1000,
          durationMs: 1000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        }),
        compileClips: async () => ({
          sha256: 'comp',
          sizeBytes: 2000,
          durationMs: 2000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        }),
      };

      const start = () =>
        bootstrapApp(
          {
            rootFolderName: '1SE-Souverain',
            rootRef: 'bookmark-b64',
            platform: 'ios',
            kdriveClientId: 'kd-client',
            kdriveApi: { baseUrl: 'https://api.infomaniak.com/2', driveId: '42' },
            gdriveClientId: 'gd-client',
          },
          {
            database: dbMock.database,
            secureStore,
            storageModule,
            mediaModule,
            fileTransfer: {
              readBytes: async () => new Uint8Array([1, 2, 3]),
              writeBytes: async () => {},
            },
            fetchImpl: async () => ({
              ok: true,
              status: 200,
              text: async () => '',
              json: async () => ({}),
              arrayBuffer: async () => new ArrayBuffer(0),
            }),
          },
        );

      const app = await start();
      expect(await app.repo.listAllClips()).toMatchObject([
        { filename: '2026-12-21.mp4', isLocal: true, isRemote: false },
      ]);
      const providers = await app.repo.listProviders();
      expect(providers.map((p) => `${p.id}:${p.priority}:${p.status}`)).toEqual([
        'kdrive:1:disconnected',
        'gdrive:2:disconnected',
      ]);

      const settings = await app.controller.setOrientation('landscape');
      expect(settings.orientationMode).toBe('landscape');

      const created = await app.controller.createClip({
        dateIso: assertDateIso('2026-12-22'),
        sourceType: 'video',
        sourceUri: 'file:///raw.mov',
      });
      expect(created.clip.filename).toBe('2026-12-22.mp4');
      expect(created.uploadJob?.primaryProvider).toBe('kdrive');
      expect(created.uploadJob?.fallbackProvider).toBe('gdrive');
      expect((await app.controller.getSyncStatusSummary()).queuedCount).toBe(1);

      await app.tokenStore.saveTokens('gdrive', {
        accessToken: 'example',
        refreshToken: null,
        expiresAt: null,
        scope: null,
      });
      if (!created.uploadJob) throw Error('job absent');
      await app.repo.updateJob({ ...created.uploadJob, status: 'running' });
      const restarted = await start();
      expect((await restarted.repo.getJobById(created.uploadJob.id))?.status).toBe('queued');
      expect((await restarted.repo.getProvider('gdrive'))?.status).toBe('ok');
      expect(
        (await restarted.repo.listJobsByStatus('queued')).filter(
          (job) => job.type === 'SCAN_REMOTE',
        ),
      ).toMatchObject([{ primaryProvider: 'gdrive' }]);
      expect((await restarted.repo.getClipById(created.clip.id))?.isLocal).toBe(false);
      expect((await restarted.controller.openDay(created.clip.dateIso)).versions).toHaveLength(0);
    } finally {
      dbMock.close();
    }
  });
});
