import { reconcileStorageIndex } from '../domain/reconciliation.ts';
import type { CloudProviderId } from '../domain/models.ts';
import type {
  Clock,
  CloudStorageAdapter,
  IdGenerator,
  MediaPipeline,
  RandomSource,
  StorageAdapter,
  TokenStore,
} from '../domain/ports.ts';
import { SyncEngine, type SyncEvent } from '../domain/syncEngine.ts';
import { SyncWorker } from '../domain/syncWorker.ts';
import {
  createGoogleDriveOAuthConfig,
  createKDriveOAuthConfig,
  OAuthTokenClient,
} from '../infra/auth/oauthClient.ts';
import {
  KeychainTokenStore,
  type SecureKeyValueStoreLike,
} from '../infra/auth/secureTokenStore.ts';
import { GoogleDriveAdapter } from '../infra/cloud/googleDriveAdapter.ts';
import {
  BearerAuthHttpClient,
  type FileTransferPort,
  type HttpFetchLike,
} from '../infra/cloud/httpClient.ts';
import { KDriveAdapter, type KDriveApiConfig } from '../infra/cloud/kdriveAdapter.ts';
import { ExpoSqlDriver, type ExpoSqliteLikeDatabase } from '../infra/db/expoSqlDriver.ts';
import { runMigrations } from '../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../infra/db/sqliteIndexRepo.ts';
import {
  NativeMediaPipeline,
  type DayRootMediaNativeModule,
} from '../infra/media/nativeMediaBridge.ts';
import {
  NativeScopedStorageAdapter,
  type DayRootStorageNativeModule,
} from '../infra/storage/nativeBridge.ts';
import { JournalController } from '../presentation/journalController.ts';

export interface AppRuntimeConfig {
  readonly rootFolderName: string;
  readonly rootRef: string;
  readonly platform: 'ios' | 'android';
  readonly kdriveClientId: string;
  readonly kdriveApi: KDriveApiConfig;
  readonly gdriveClientId: string;
  readonly oauthRedirectUri?: string | undefined;
  readonly onSyncEvent?: ((event: SyncEvent) => void) | undefined;
}

export interface AppPlatformAdapters {
  readonly refreshGoogle?: import('../infra/cloud/httpClient.ts').RefreshTokenFn;
  readonly database: ExpoSqliteLikeDatabase;
  readonly secureStore: SecureKeyValueStoreLike;
  readonly storageModule: DayRootStorageNativeModule;
  readonly mediaModule: DayRootMediaNativeModule;
  readonly fileTransfer: FileTransferPort;
  readonly fetchImpl: HttpFetchLike;
  readonly clock?: Clock | undefined;
  readonly idGenerator?: IdGenerator | undefined;
  readonly random?: RandomSource | undefined;
}

export interface BootstrappedApp {
  readonly repo: SqliteIndexRepo;
  readonly tokenStore: TokenStore;
  readonly storage: StorageAdapter;
  readonly media: MediaPipeline;
  readonly providers: Record<CloudProviderId, CloudStorageAdapter> & { kdrive: KDriveAdapter };
  readonly syncEngine: SyncEngine;
  readonly syncWorker: SyncWorker;
  readonly controller: JournalController;
  readonly oauthClients: Readonly<Record<CloudProviderId, OAuthTokenClient>>;
}

function defaultIdGenerator(): IdGenerator {
  return {
    nextId(): string {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
      return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    },
  };
}

/**
 * Assemble l'ensemble de l'application mobile (couche Domain + Infra + Controller)
 * à partir des adaptateurs natifs Expo injectés.
 */
export async function bootstrapApp(
  config: AppRuntimeConfig,
  adapters: AppPlatformAdapters,
): Promise<BootstrappedApp> {
  const clock: Clock = adapters.clock ?? { now: () => Date.now() };
  const idGenerator: IdGenerator = adapters.idGenerator ?? defaultIdGenerator();
  const random: RandomSource = adapters.random ?? { unit: () => Math.random() };

  const driver = new ExpoSqlDriver(adapters.database);
  await runMigrations(driver);
  const repo = new SqliteIndexRepo(driver);
  // Aucun worker actif pendant le démarrage ou le changement de dossier.
  await driver.run(
    "UPDATE sync_jobs SET status = 'queued', next_run_at = ? WHERE status = 'running'",
    [clock.now()],
  );

  // Garantit l'existence des lignes cloud_providers par défaut sans jamais y stocker de secret.
  if ((await repo.getProvider('kdrive')) === null) {
    await repo.upsertProvider({
      id: 'kdrive',
      priority: 1,
      enabled: true,
      rootFolderId: null,
      rootFolderPath: `/${config.rootFolderName}`,
      accountEmail: null,
      connectedAt: null,
      lastSyncAt: null,
      status: 'disconnected',
    });
  }
  if ((await repo.getProvider('gdrive')) === null) {
    await repo.upsertProvider({
      id: 'gdrive',
      priority: 2,
      enabled: true,
      rootFolderId: null,
      rootFolderPath: `/${config.rootFolderName}`,
      accountEmail: null,
      connectedAt: null,
      lastSyncAt: null,
      status: 'disconnected',
    });
  }

  const tokenStore = new KeychainTokenStore(adapters.secureStore);
  const storage = new NativeScopedStorageAdapter(
    config.platform === 'ios' ? 'ios-bookmark' : 'android-saf',
    config.rootRef,
    adapters.storageModule,
  );
  const media = new NativeMediaPipeline(adapters.mediaModule);

  if (!(await storage.hasPersistentRootAccess())) {
    throw new Error('Accès au dossier perdu. Sélectionne à nouveau ton dossier.');
  }
  const [existingDays, existingClips, localFiles] = await Promise.all([
    repo.listDays(),
    repo.listAllClips(),
    storage.listClipFiles(),
  ]);
  const local = reconcileStorageIndex({
    existingDays,
    existingClips,
    localFiles,
    remoteProvider: null,
    remoteFiles: [],
    idGenerator,
    now: clock.now(),
  });
  await repo.applyReconciliation(local.days, local.clips);

  const redirectUri = config.oauthRedirectUri ?? 'dayroot://oauth';
  const kdriveOAuth = new OAuthTokenClient(
    createKDriveOAuthConfig(config.kdriveClientId, redirectUri),
    tokenStore,
    adapters.fetchImpl,
    () => clock.now(),
  );
  const gdriveOAuth = new OAuthTokenClient(
    createGoogleDriveOAuthConfig(config.gdriveClientId, redirectUri),
    tokenStore,
    adapters.fetchImpl,
    () => clock.now(),
  );

  const kdriveHttp = new BearerAuthHttpClient({
    providerId: 'kdrive',
    tokenStore,
    fetchImpl: adapters.fetchImpl,
    refreshTokens: (_providerId, tokens) => kdriveOAuth.refreshTokens(tokens),
  });
  const gdriveHttp = new BearerAuthHttpClient({
    providerId: 'gdrive',
    tokenStore,
    fetchImpl: adapters.fetchImpl,
    refreshTokens:
      adapters.refreshGoogle ?? ((_providerId, tokens) => gdriveOAuth.refreshTokens(tokens)),
  });

  const providers = {
    kdrive: new KDriveAdapter(kdriveHttp, adapters.fileTransfer, config.kdriveApi),
    gdrive: new GoogleDriveAdapter(gdriveHttp, adapters.fileTransfer),
  };

  const personalDrive = (await tokenStore.getTokens('kdrive'))?.driveId;
  if (personalDrive) providers.kdrive.setPersonalDrive(personalDrive);
  const syncEngine = new SyncEngine({
    repo,
    storage,
    providers,
    clock,
    idGenerator,
    random,
    config: {
      rootFolderName: config.rootFolderName,
      onEvent: config.onSyncEvent,
    },
  });

  const syncWorker = new SyncWorker({
    engine: syncEngine,
    repo,
    clock,
    idGenerator,
  });

  for (const provider of await repo.listProviders()) {
    if (!provider.enabled) continue;
    const tokens = await tokenStore.getTokens(provider.id);
    if (!tokens) {
      if (provider.status === 'ok') await repo.updateProviderStatus(provider.id, 'auth_required');
      continue;
    }
    if (provider.status === 'auth_required') continue;
    if (provider.status === 'disconnected') {
      await repo.upsertProvider({ ...provider, status: 'ok', connectedAt: clock.now() });
    }
    await syncWorker.enqueueRemoteScan(provider.id, String(Math.floor(clock.now() / 3600000)));
  }

  const controller = new JournalController({
    repo,
    storage,
    media,
    clock,
    idGenerator,
  });

  return {
    repo,
    tokenStore,
    storage,
    media,
    providers,
    syncEngine,
    syncWorker,
    controller,
    oauthClients: {
      kdrive: kdriveOAuth,
      gdrive: gdriveOAuth,
    },
  };
}
