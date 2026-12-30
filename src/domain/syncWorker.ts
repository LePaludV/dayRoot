import type { CloudProviderId, SyncJobRecord } from './models.ts';
import type { Clock, IdGenerator, LocalIndexRepo } from './ports.ts';
import type { ProcessQueueResult, SyncEngine } from './syncEngine.ts';

export interface SyncWorkerDeps {
  readonly engine: SyncEngine;
  readonly repo: LocalIndexRepo;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
  readonly batchLimit?: number | undefined;
}

const EMPTY_TICK_RESULT: ProcessQueueResult = {
  processed: 0,
  succeeded: 0,
  retried: 0,
  failed: 0,
};

/**
 * Orchestrateur single-flight de la queue de synchronisation (`sync_jobs`).
 * Empêche deux exécutions concurrentes (ex. reprise premier plan + action manuelle).
 */
export class SyncWorker {
  private readonly engine: SyncEngine;
  private readonly repo: LocalIndexRepo;
  private readonly clock: Clock;
  private readonly idGenerator: IdGenerator;
  private readonly batchLimit: number;
  private runningPromise: Promise<ProcessQueueResult> | null = null;
  private stopped = false;

  constructor(deps: SyncWorkerDeps) {
    this.engine = deps.engine;
    this.repo = deps.repo;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
    this.batchLimit = deps.batchLimit ?? 20;
  }

  isRunning(): boolean {
    return this.runningPromise !== null;
  }

  async waitForIdle(): Promise<void> {
    await this.runningPromise;
  }

  stop(): void {
    this.stopped = true;
  }

  resume(): void {
    this.stopped = false;
  }

  async runOnce(): Promise<ProcessQueueResult> {
    if (this.stopped) {
      return EMPTY_TICK_RESULT;
    }
    if (this.runningPromise !== null) {
      return this.runningPromise;
    }

    const execution = this.engine.processDueJobs(this.batchLimit).finally(() => {
      this.runningPromise = null;
    });
    this.runningPromise = execution;
    return execution;
  }

  async drain(onBatch?: (result: ProcessQueueResult) => void): Promise<void> {
    await this.waitForIdle();
    while (!this.stopped) {
      const batch = await this.runOnce();
      if (batch.processed) onBatch?.(batch);
      if (batch.processed < this.batchLimit) break;
    }
  }

  async countUnfinished(type: 'UPLOAD' | 'DOWNLOAD', requested: ReadonlySet<string>) {
    const complete = (await this.repo.listAllClips()).filter(
      (c) =>
        requested.has(c.id) && !c.metaConflict && (type === 'DOWNLOAD' ? c.isLocal : c.isRemote),
    );
    return requested.size - complete.length;
  }

  // Opération manuelle uniquement. On exclut les conflits et les copies déjà présentes.
  async planTransfers(type: 'UPLOAD' | 'DOWNLOAD') {
    const providers = (await this.repo.listProviders())
      .filter((p) => p.enabled && p.status === 'ok')
      .map((p) => p.id);
    const clips = (await this.repo.listAllClips()).filter(
      (c) =>
        !c.metaConflict &&
        (type === 'DOWNLOAD'
          ? !c.isLocal &&
            c.isRemote &&
            c.remoteFileId &&
            c.remoteProvider &&
            providers.includes(c.remoteProvider)
          : providers.length > 0 && c.isLocal && c.localUri && !c.isRemote),
    );
    return {
      clips,
      bytes: clips.reduce(
        (n, c) => n + ((type === 'DOWNLOAD' ? c.remoteSizeBytes : c.sizeBytes) ?? 0),
        0,
      ),
    };
  }

  async queueTransfers(type: 'UPLOAD' | 'DOWNLOAD', approvedIds: ReadonlySet<string>) {
    const { clips } = await this.planTransfers(type);
    for (const clip of clips) {
      if (!approvedIds.has(clip.id) || this.stopped) continue;
      const now = this.clock.now();
      const provider = type === 'DOWNLOAD' ? (clip.remoteProvider ?? 'kdrive') : 'kdrive';
      await this.repo.enqueueJob({
        id: this.idGenerator.nextId(),
        idempotencyKey: `${type.toLowerCase()}:${clip.id}`,
        type,
        clipId: clip.id,
        dateIso: clip.dateIso,
        primaryProvider: provider,
        fallbackProvider: type === 'UPLOAD' ? 'gdrive' : null,
        activeProvider: type === 'DOWNLOAD' ? provider : null,
        status: 'queued',
        attempts: 0,
        nextRunAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  async enqueueRemoteScan(providerId: CloudProviderId, bucketKey: string): Promise<SyncJobRecord> {
    const now = this.clock.now();
    return this.repo.enqueueJob({
      id: this.idGenerator.nextId(),
      idempotencyKey: `scan:${providerId}:${bucketKey}`,
      type: 'SCAN_REMOTE',
      clipId: null,
      dateIso: null,
      primaryProvider: providerId,
      fallbackProvider: providerId === 'kdrive' ? 'gdrive' : null,
      activeProvider: providerId,
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
  }
}
