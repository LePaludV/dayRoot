import {
  CloudApiError,
  DomainError,
  type ClipRecord,
  type CloudProviderId,
  type RemoteClipFile,
  type SyncJobRecord,
} from './models.ts';
import type {
  Clock,
  CloudStorageAdapter,
  IdGenerator,
  LocalIndexRepo,
  RandomSource,
  StorageAdapter,
} from './ports.ts';
import { verifyClipMetadata } from './stagingCommit.ts';
import { reconcileStorageIndex } from './reconciliation.ts';

export const MAX_BACKOFF_MS = 3_600_000;
export const BASE_BACKOFF_MS = 5_000;
export const MAX_JITTER_MS = 5_000;

/**
 * Backoff exponentiel + jitter selon la spec :
 * `min(3600s, 2^attempts * 5s + jitter)`.
 */
export function computeBackoffMs(attempts: number, randomUnit: number): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const clampedUnit = Math.min(1, Math.max(0, randomUnit));
  const exponentialMs = BASE_BACKOFF_MS * 2 ** Math.min(safeAttempts, 16);
  const jitterMs = Math.floor(clampedUnit * MAX_JITTER_MS);
  return Math.min(MAX_BACKOFF_MS, exponentialMs + jitterMs);
}

export type SyncEvent =
  | { readonly type: 'auth_required'; readonly provider: CloudProviderId; readonly jobId: string }
  | {
      readonly type: 'fallback_triggered';
      readonly from: CloudProviderId;
      readonly to: CloudProviderId;
      readonly jobId: string;
      readonly reason: 'auth_required' | 'provider_unavailable' | 'retry_threshold';
    }
  | { readonly type: 'job_done'; readonly jobId: string; readonly provider: CloudProviderId }
  | {
      readonly type: 'job_retry';
      readonly jobId: string;
      readonly provider: CloudProviderId;
      readonly attempts: number;
      readonly nextRunAt: number;
    }
  | { readonly type: 'job_failed'; readonly jobId: string; readonly reason: string }
  | {
      readonly type: 'meta_conflict';
      readonly clipId: string;
      readonly filename: string;
      readonly provider: CloudProviderId;
    };

export interface SyncEngineConfig {
  readonly rootFolderName: string;
  readonly fallbackAfterAttempts?: number | undefined;
  readonly maxAttempts?: number | undefined;
  readonly fallbackOnAuthError?: boolean | undefined;
  readonly onEvent?: ((event: SyncEvent) => void) | undefined;
}

export interface SyncEngineDeps {
  readonly repo: LocalIndexRepo;
  readonly storage: StorageAdapter;
  readonly providers: Readonly<Partial<Record<CloudProviderId, CloudStorageAdapter>>>;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
  readonly random: RandomSource;
  readonly config: SyncEngineConfig;
}

export interface ProcessQueueResult {
  readonly processed: number;
  readonly succeeded: number;
  readonly retried: number;
  readonly failed: number;
}

function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.slice(0, 300);
  }
  return String(error).slice(0, 300);
}

function remoteMatchesLocal(clip: ClipRecord, remote: RemoteClipFile): boolean {
  if (clip.sha256 !== null && remote.sha256 !== undefined) {
    return clip.sha256 === remote.sha256;
  }
  if (clip.sizeBytes !== null) {
    return clip.sizeBytes === remote.sizeBytes;
  }
  return false;
}

type Inventories = Map<string, Map<string, RemoteClipFile>>;
export class SyncEngine {
  private readonly repo: LocalIndexRepo;
  private readonly storage: StorageAdapter;
  private readonly providers: Readonly<Partial<Record<CloudProviderId, CloudStorageAdapter>>>;
  private readonly clock: Clock;
  private readonly idGenerator: IdGenerator;
  private readonly random: RandomSource;
  private readonly rootFolderName: string;
  private readonly fallbackAfterAttempts: number;
  private readonly maxAttempts: number;
  private readonly fallbackOnAuthError: boolean;
  private readonly onEvent: ((event: SyncEvent) => void) | undefined;

  constructor(deps: SyncEngineDeps) {
    this.repo = deps.repo;
    this.storage = deps.storage;
    this.providers = deps.providers;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
    this.random = deps.random;
    this.rootFolderName = deps.config.rootFolderName;
    this.fallbackAfterAttempts = deps.config.fallbackAfterAttempts ?? 3;
    this.maxAttempts = deps.config.maxAttempts ?? 8;
    this.fallbackOnAuthError = deps.config.fallbackOnAuthError ?? true;
    this.onEvent = deps.config.onEvent;
  }

  private emit(event: SyncEvent): void {
    this.onEvent?.(event);
  }

  async processDueJobs(limit = 20): Promise<ProcessQueueResult> {
    const dueJobs = await this.repo.listDueJobs(this.clock.now(), limit);
    let succeeded = 0;
    let retried = 0;
    let failed = 0;

    // Un inventaire par lot et par dossier, mis à jour après chaque envoi.
    const inventories: Inventories = new Map();
    for (const job of dueJobs) {
      const outcome = await this.processJob(job, inventories);
      if (outcome === 'done') {
        succeeded += 1;
      } else if (outcome === 'retry') {
        retried += 1;
      } else {
        failed += 1;
      }
    }

    return {
      processed: dueJobs.length,
      succeeded,
      retried,
      failed,
    };
  }

  async processJob(
    job: SyncJobRecord,
    inventories: Inventories = new Map(),
  ): Promise<'done' | 'retry' | 'failed'> {
    const startedAt = this.clock.now();
    await this.repo.updateJob({
      ...job,
      status: 'running',
      updatedAt: startedAt,
    });

    if (job.type === 'UPLOAD') {
      return this.executeUpload(job, inventories);
    }
    if (job.type === 'DOWNLOAD') {
      return this.executeDownload(job);
    }
    return this.executeScanRemote(job);
  }

  private async isProviderUsable(providerId: CloudProviderId): Promise<boolean> {
    const adapter = this.providers[providerId];
    if (adapter === undefined) {
      return false;
    }
    const record = await this.repo.getProvider(providerId);
    if (record === null) {
      return false;
    }
    return record.enabled && record.status !== 'disconnected' && record.status !== 'auth_required';
  }

  private async resolveRootFolderId(
    providerId: CloudProviderId,
    adapter: CloudStorageAdapter,
  ): Promise<string> {
    const record = await this.repo.getProvider(providerId);
    if (record?.rootFolderId !== null && record?.rootFolderId !== undefined) {
      return record.rootFolderId;
    }
    const folderId = await adapter.ensureRootFolder(this.rootFolderName);
    if (record !== null) {
      await this.repo.upsertProvider({
        ...record,
        rootFolderId: folderId,
      });
    }
    return folderId;
  }

  private async executeUpload(
    job: SyncJobRecord,
    inventories: Inventories,
  ): Promise<'done' | 'retry' | 'failed'> {
    if (job.clipId === null) {
      return this.failJob(job, 'UPLOAD job sans clipId.');
    }

    const clip = await this.repo.getClipById(job.clipId);
    if (clip === null || !clip.isLocal || clip.localUri === null) {
      return this.failJob(job, `Clip local introuvable pour upload : ${job.clipId}.`);
    }

    if (clip.metaConflict) return this.failJob(job, 'Conflit entre les copies locale et distante.');
    // Idempotence : si déjà distant sur l'un des fournisseurs sans conflit, terminer.
    if (clip.isRemote && !clip.metaConflict) {
      await this.markJobDone(job, clip.remoteProvider ?? job.primaryProvider);
      return 'done';
    }

    const primaryUsable = await this.isProviderUsable(job.primaryProvider);
    let candidateProvider: CloudProviderId | null = null;
    let fallbackAlreadySelected = false;

    if (primaryUsable && job.attempts < this.fallbackAfterAttempts) {
      candidateProvider = job.primaryProvider;
    } else if (
      job.fallbackProvider !== null &&
      (await this.isProviderUsable(job.fallbackProvider))
    ) {
      candidateProvider = job.fallbackProvider;
      fallbackAlreadySelected = true;
      this.emit({
        type: 'fallback_triggered',
        from: job.primaryProvider,
        to: job.fallbackProvider,
        jobId: job.id,
        reason: primaryUsable ? 'retry_threshold' : 'provider_unavailable',
      });
    } else if (primaryUsable) {
      candidateProvider = job.primaryProvider;
    }

    if (candidateProvider === null) {
      return this.scheduleRetry(job, job.primaryProvider, 'Aucun fournisseur cloud disponible.');
    }

    try {
      await this.uploadViaProvider(candidateProvider, clip, inventories);
      await this.markJobDone(job, candidateProvider);
      return 'done';
    } catch (error) {
      const isAuth = CloudApiError.isAuthError(error);
      if (isAuth) {
        await this.repo.updateProviderStatus(candidateProvider, 'auth_required');
        this.emit({
          type: 'auth_required',
          provider: candidateProvider,
          jobId: job.id,
        });

        if (
          this.fallbackOnAuthError &&
          !fallbackAlreadySelected &&
          job.fallbackProvider !== null &&
          job.fallbackProvider !== candidateProvider &&
          (await this.isProviderUsable(job.fallbackProvider))
        ) {
          this.emit({
            type: 'fallback_triggered',
            from: candidateProvider,
            to: job.fallbackProvider,
            jobId: job.id,
            reason: 'auth_required',
          });
          try {
            await this.uploadViaProvider(job.fallbackProvider, clip, inventories);
            await this.markJobDone(job, job.fallbackProvider);
            return 'done';
          } catch (fallbackError) {
            if (CloudApiError.isAuthError(fallbackError)) {
              await this.repo.updateProviderStatus(job.fallbackProvider, 'auth_required');
              this.emit({
                type: 'auth_required',
                provider: job.fallbackProvider,
                jobId: job.id,
              });
            }
            return this.scheduleRetry(
              job,
              job.fallbackProvider,
              sanitizeErrorMessage(fallbackError),
            );
          }
        }
      }

      if (error instanceof CloudApiError && error.kind === 'permanent') {
        return this.failJob(job, sanitizeErrorMessage(error));
      }

      return this.scheduleRetry(job, candidateProvider, sanitizeErrorMessage(error));
    }
  }

  private async uploadViaProvider(
    providerId: CloudProviderId,
    clip: ClipRecord,
    inventories: Inventories,
  ): Promise<void> {
    const adapter = this.providers[providerId];
    if (adapter === undefined) {
      throw new CloudApiError(providerId, 'transient', `Adapter absent pour ${providerId}.`);
    }
    if (clip.localUri === null) {
      throw new DomainError('CLIP_NOT_FOUND', `URI locale manquante pour ${clip.filename}.`);
    }

    const folderId = await this.resolveRootFolderId(providerId, adapter);
    const key = `${providerId}:${folderId}`;
    let inventory = inventories.get(key);
    if (!inventory) {
      inventory = new Map((await adapter.listClips(folderId)).map((file) => [file.name, file]));
      inventories.set(key, inventory);
    }
    const sameNameRemote = inventory.get(clip.filename);

    let remoteFile: RemoteClipFile;
    if (sameNameRemote !== undefined) {
      if (!remoteMatchesLocal(clip, sameNameRemote)) {
        // Ne jamais écraser un fichier distant divergent silencieusement.
        const now = this.clock.now();
        await this.repo.upsertClip({
          ...clip,
          remoteProvider: providerId,
          remoteFileId: sameNameRemote.fileId,
          remotePath: sameNameRemote.path ?? clip.remotePath,
          remoteEtag: sameNameRemote.etag ?? clip.remoteEtag,
          remoteSha256: sameNameRemote.sha256 ?? clip.remoteSha256,
          remoteSizeBytes: sameNameRemote.sizeBytes,
          isRemote: true,
          metaConflict: true,
          updatedAt: now,
        });
        this.emit({
          type: 'meta_conflict',
          clipId: clip.id,
          filename: clip.filename,
          provider: providerId,
        });
        throw new CloudApiError(
          providerId,
          'permanent',
          `Conflit de métadonnées distant pour ${clip.filename}.`,
        );
      }
      remoteFile = sameNameRemote;
    } else {
      try {
        remoteFile = await adapter.uploadClip(folderId, clip.localUri, clip.filename);
        inventory.set(remoteFile.name, remoteFile);
      } catch (error) {
        inventories.delete(key);
        throw error;
      }
    }

    const now = this.clock.now();
    await this.repo.upsertClip({
      ...clip,
      remoteProvider: providerId,
      remoteFileId: remoteFile.fileId,
      remotePath: remoteFile.path ?? clip.remotePath,
      remoteEtag: remoteFile.etag ?? clip.remoteEtag,
      remoteSha256: remoteFile.sha256 ?? clip.sha256,
      remoteSizeBytes: remoteFile.sizeBytes,
      isRemote: true,
      metaConflict: false,
      updatedAt: now,
    });
    await this.repo.updateProviderStatus(providerId, 'ok', now);
  }

  private async executeDownload(job: SyncJobRecord): Promise<'done' | 'retry' | 'failed'> {
    if (job.clipId === null) {
      return this.failJob(job, 'DOWNLOAD job sans clipId.');
    }

    const clip = await this.repo.getClipById(job.clipId);
    if (clip === null || !clip.isRemote || clip.remoteFileId === null) {
      return this.failJob(job, `Clip distant introuvable pour download : ${job.clipId}.`);
    }

    if (clip.isLocal) {
      await this.markJobDone(job, clip.remoteProvider ?? job.primaryProvider);
      return 'done';
    }

    const providerId = clip.remoteProvider ?? job.primaryProvider;
    const adapter = this.providers[providerId];
    if (adapter === undefined) {
      return this.scheduleRetry(job, providerId, `Adapter absent pour ${providerId}.`);
    }

    const stagingDir = await this.storage.getStagingDir();
    const stagingUri = `${stagingDir}/${job.id}_${clip.filename}`;

    try {
      await adapter.downloadClip(clip.remoteFileId, stagingUri);
      const metadata = await this.storage.probeFile(stagingUri);

      verifyClipMetadata(metadata, clip.remoteSha256 ?? undefined, 800, 1200);
      if (clip.remoteSizeBytes && clip.remoteSizeBytes !== metadata.sizeBytes) {
        throw new DomainError('STAGING_VERIFICATION_FAILED', 'Téléchargement incomplet.');
      }

      const committedUri = await this.storage.commitFileAtomically(stagingUri, clip.filename);
      const now = this.clock.now();
      await this.repo.upsertClip({
        ...clip,
        localUri: committedUri,
        isLocal: true,
        sha256: metadata.sha256,
        sizeBytes: metadata.sizeBytes,
        durationMs: metadata.durationMs,
        metaConflict: false,
        updatedAt: now,
      });
      await this.repo.updateProviderStatus(providerId, 'ok', now);
      await this.markJobDone(job, providerId);
      return 'done';
    } catch (error) {
      if (CloudApiError.isAuthError(error)) {
        await this.repo.updateProviderStatus(providerId, 'auth_required');
        this.emit({ type: 'auth_required', provider: providerId, jobId: job.id });
      }
      return this.scheduleRetry(job, providerId, sanitizeErrorMessage(error));
    } finally {
      await this.storage.removeStagingFile(stagingUri);
    }
  }

  private async executeScanRemote(job: SyncJobRecord): Promise<'done' | 'retry' | 'failed'> {
    const providerId = job.activeProvider ?? job.primaryProvider;
    const usable = await this.isProviderUsable(providerId);
    if (!usable) {
      return this.scheduleRetry(job, providerId, `Provider ${providerId} indisponible pour scan.`);
    }

    const adapter = this.providers[providerId];
    if (adapter === undefined) {
      return this.scheduleRetry(job, providerId, `Adapter absent pour ${providerId}.`);
    }

    try {
      const folderId = await this.resolveRootFolderId(providerId, adapter);
      const [localFiles, remoteFiles, existingDays, existingClips] = await Promise.all([
        this.storage.listClipFiles(),
        adapter.listClips(folderId),
        this.repo.listDays(),
        this.repo.listAllClips(),
      ]);

      const now = this.clock.now();
      const merged = reconcileStorageIndex({
        existingDays,
        existingClips,
        localFiles,
        remoteFiles,
        remoteProvider: providerId,
        now,
        idGenerator: this.idGenerator,
      });

      await this.repo.applyReconciliation(merged.days, merged.clips);
      await this.repo.updateProviderStatus(providerId, 'ok', now);
      await this.markJobDone(job, providerId);
      return 'done';
    } catch (error) {
      if (CloudApiError.isAuthError(error)) {
        await this.repo.updateProviderStatus(providerId, 'auth_required');
        this.emit({ type: 'auth_required', provider: providerId, jobId: job.id });
      }
      return this.scheduleRetry(job, providerId, sanitizeErrorMessage(error));
    }
  }

  private async markJobDone(job: SyncJobRecord, provider: CloudProviderId): Promise<void> {
    const now = this.clock.now();
    await this.repo.updateJob({
      ...job,
      activeProvider: provider,
      status: 'done',
      lastError: null,
      updatedAt: now,
    });
    this.emit({ type: 'job_done', jobId: job.id, provider });
  }

  private async scheduleRetry(
    job: SyncJobRecord,
    provider: CloudProviderId,
    errorMessage: string,
  ): Promise<'retry' | 'failed'> {
    const nextAttempts = job.attempts + 1;
    if (nextAttempts >= this.maxAttempts) {
      return this.failJob(
        { ...job, attempts: nextAttempts, activeProvider: provider },
        errorMessage,
      );
    }

    const now = this.clock.now();
    const delayMs = computeBackoffMs(nextAttempts, this.random.unit());
    const nextRunAt = now + delayMs;
    await this.repo.updateJob({
      ...job,
      activeProvider: provider,
      status: 'retry',
      attempts: nextAttempts,
      nextRunAt,
      lastError: errorMessage,
      updatedAt: now,
    });
    this.emit({
      type: 'job_retry',
      jobId: job.id,
      provider,
      attempts: nextAttempts,
      nextRunAt,
    });
    return 'retry';
  }

  private async failJob(job: SyncJobRecord, reason: string): Promise<'failed'> {
    const now = this.clock.now();
    await this.repo.updateJob({
      ...job,
      status: 'failed',
      lastError: reason,
      updatedAt: now,
    });
    this.emit({ type: 'job_failed', jobId: job.id, reason });
    return 'failed';
  }
}
