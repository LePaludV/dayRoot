import {
  compileDateRange,
  type CompileDateRangeResult,
  type CompilationPolicy,
} from '../domain/compileVideoUseCase.ts';
import {
  createClipFromMedia,
  type CreateClipInput,
  type CreateClipResult,
} from '../domain/createClipUseCase.ts';
import { assertDateIso } from '../domain/filename.ts';
import { buildCompilationPreflight } from '../domain/dayState.ts';
import type { OrientationMode } from '../domain/mediaProfile.ts';
import {
  DomainError,
  type CloudProviderId,
  type DateIso,
  type DeleteConfirmation,
  type SyncJobRecord,
} from '../domain/models.ts';
import type {
  Clock,
  IdGenerator,
  LocalIndexRepo,
  MediaPipeline,
  StorageAdapter,
} from '../domain/ports.ts';
import { deleteClipWithConfirmation } from '../domain/stagingCommit.ts';
import { buildMonthCalendarViewModel, type MonthCalendarViewModel } from './calendarViewModel.ts';
import {
  buildCompilationPreflightViewModel,
  type CompilationPreflightViewModel,
} from './compilationViewModel.ts';
import { buildDayDetailViewModel, type DayDetailViewModel } from './dayDetailViewModel.ts';
import { buildSettingsViewModel, type SettingsViewModel } from './settingsViewModel.ts';

export interface SyncStatusSummary {
  readonly queuedCount: number;
  readonly retryCount: number;
  readonly failedCount: number;
  readonly doneCount: number;
  readonly authRequiredProviders: readonly CloudProviderId[];
}

export interface JournalControllerDeps {
  readonly repo: LocalIndexRepo;
  readonly storage: StorageAdapter;
  readonly media: MediaPipeline;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

/**
 * Façade unique consommée par la couche UI (`src/ui/*`).
 * Garantit l'invariant d'architecture :
 * UI -> JournalController -> Domain / Use Cases -> Ports/Infra.
 * Aucune logique FFmpeg/média ni appel HTTP cloud ne remonte dans les composants UI.
 */
export class JournalController {
  private readonly repo: LocalIndexRepo;
  private readonly storage: StorageAdapter;
  private readonly media: MediaPipeline;
  private readonly clock: Clock;
  private readonly idGenerator: IdGenerator;

  constructor(deps: JournalControllerDeps) {
    this.repo = deps.repo;
    this.storage = deps.storage;
    this.media = deps.media;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
  }

  async filledDates() {
    if (this.repo.filledDates) return this.repo.filledDates();
    return [
      ...new Set(
        (await this.repo.listAllClips())
          .filter((c) => c.isLocal || c.isRemote)
          .map((c) => c.dateIso),
      ),
    ];
  }
  async loadMonth(year: number, month: number, todayIso: DateIso): Promise<MonthCalendarViewModel> {
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const first = assertDateIso(`${monthKey}-01`);
    const last = assertDateIso(`${monthKey}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`);
    const [days, clips] = await Promise.all([
      this.repo.listDays([first, last]),
      this.repo.listAllClips([first, last]),
    ]);
    return buildMonthCalendarViewModel(year, month, todayIso, days, clips);
  }

  async openDay(dateIso: DateIso): Promise<DayDetailViewModel> {
    const [day, clips] = await Promise.all([
      this.repo.getDay(dateIso),
      this.repo.getClipsByDate(dateIso),
    ]);
    return buildDayDetailViewModel(dateIso, day, clips);
  }

  async selectActiveClip(dateIso: DateIso, clipId: string): Promise<DayDetailViewModel> {
    await this.repo.selectActiveClip(dateIso, clipId, this.clock.now());
    return this.openDay(dateIso);
  }

  async createClip(input: CreateClipInput): Promise<CreateClipResult> {
    return createClipFromMedia(
      {
        storage: this.storage,
        media: this.media,
        repo: this.repo,
        clock: this.clock,
        idGenerator: this.idGenerator,
      },
      input,
    );
  }

  /**
   * Déclenche un téléchargement à la demande pour un clip `CLOUD_ONLY`
   * en enfilant un job `DOWNLOAD` idempotent dans SQLite (jamais de rapatriement massif automatique).
   */
  async requestCloudDownload(clipId: string): Promise<SyncJobRecord> {
    const clip = await this.repo.getClipById(clipId);
    if (clip === null || !clip.isRemote) {
      throw new DomainError(
        'CLIP_NOT_FOUND',
        `Clip distant introuvable pour téléchargement : ${clipId}.`,
      );
    }

    const now = this.clock.now();
    const provider = clip.remoteProvider ?? 'kdrive';
    return this.repo.enqueueJob({
      id: this.idGenerator.nextId(),
      idempotencyKey: `download:${clip.id}`,
      type: 'DOWNLOAD',
      clipId: clip.id,
      dateIso: clip.dateIso,
      primaryProvider: provider,
      fallbackProvider: null,
      activeProvider: provider,
      status: 'queued',
      attempts: 0,
      nextRunAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /**
   * Suppression d'un clip ou d'une version `_vN` : exige une confirmation explicite utilisateur.
   */
  async deleteClip(confirmation: DeleteConfirmation): Promise<void> {
    await deleteClipWithConfirmation(
      {
        storage: this.storage,
        repo: this.repo,
      },
      confirmation,
    );
  }

  async loadSettings(): Promise<SettingsViewModel> {
    const [settings, providers, hasAccess] = await Promise.all([
      this.repo.getSettings(),
      this.repo.listProviders(),
      this.storage.hasPersistentRootAccess(),
    ]);
    return buildSettingsViewModel(settings, providers, hasAccess);
  }

  async setOrientation(mode: OrientationMode): Promise<SettingsViewModel> {
    if (this.repo.updateOrientation !== undefined) {
      await this.repo.updateOrientation(mode, this.clock.now());
    }
    return this.loadSettings();
  }

  async runCompilationPreflight(
    startDate: DateIso,
    endDate: DateIso,
  ): Promise<CompilationPreflightViewModel> {
    const [days, clips] = await Promise.all([
      this.repo.listDays([startDate, endDate]),
      this.repo.listAllClips([startDate, endDate]),
    ]);
    const preflight = buildCompilationPreflight(startDate, endDate, days, clips);
    return buildCompilationPreflightViewModel(preflight);
  }

  async runCompilation(
    startDate: DateIso,
    endDate: DateIso,
    policy: CompilationPolicy,
  ): Promise<CompileDateRangeResult> {
    return compileDateRange(
      {
        repo: this.repo,
        storage: this.storage,
        media: this.media,
      },
      {
        startDate,
        endDate,
        policy,
      },
    );
  }

  async getSyncStatusSummary(): Promise<SyncStatusSummary> {
    if (this.repo.countJobs) {
      const [counts, providers] = await Promise.all([
        this.repo.countJobs(),
        this.repo.listProviders(),
      ]);
      return {
        queuedCount: (counts.queued ?? 0) + (counts.running ?? 0),
        retryCount: counts.retry ?? 0,
        failedCount: counts.failed ?? 0,
        doneCount: counts.done ?? 0,
        authRequiredProviders: providers
          .filter((p) => p.status === 'auth_required')
          .map((p) => p.id),
      };
    }
    const [queued, retry, failed, done, providers] = await Promise.all([
      this.repo.listJobsByStatus('queued'),
      this.repo.listJobsByStatus('retry'),
      this.repo.listJobsByStatus('failed'),
      this.repo.listJobsByStatus('done'),
      this.repo.listProviders(),
    ]);

    return {
      queuedCount: queued.length,
      retryCount: retry.length,
      failedCount: failed.length,
      doneCount: done.length,
      authRequiredProviders: providers
        .filter((provider) => provider.status === 'auth_required')
        .map((provider) => provider.id),
    };
  }
}
