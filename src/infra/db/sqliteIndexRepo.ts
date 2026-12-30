import { getVideoProfile, type OrientationMode } from '../../domain/mediaProfile.ts';
import {
  DomainError,
  type ClipRecord,
  type CloudProviderId,
  type CloudProviderRecord,
  type DateIso,
  type DayRecord,
  type DeleteConfirmation,
  type JournalSettingsRecord,
  type ProviderStatus,
  type SourceType,
  type SyncJobRecord,
  type SyncJobStatus,
  type SyncJobType,
} from '../../domain/models.ts';
import type { LocalIndexRepo } from '../../domain/ports.ts';
import type { SqlDriver } from './sqlDriver.ts';

type SettingsRow = {
  id: number;
  orientation_mode: string;
  target_width: number;
  target_height: number;
  fps: number;
  audio_sample_rate: number;
  audio_channels: number;
  root_folder_label: string | null;
  updated_at: number;
};

type ProviderRow = {
  id: string;
  priority: number;
  enabled: number;
  root_folder_id: string | null;
  root_folder_path: string | null;
  account_email: string | null;
  connected_at: number | null;
  last_sync_at: number | null;
  status: string;
};

type DayRow = {
  date_iso: string;
  selected_clip_id: string | null;
  needs_selection: number;
  selection_confirmed_at: number | null;
  updated_at: number;
};

type ClipRow = {
  id: string;
  date_iso: string;
  version_num: number;
  filename: string;
  source_type: string;
  duration_ms: number;
  sha256: string | null;
  remote_sha256: string | null;
  size_bytes: number | null;
  remote_size_bytes: number | null;
  local_uri: string | null;
  is_local: number;
  remote_provider: string | null;
  remote_file_id: string | null;
  remote_path: string | null;
  remote_etag: string | null;
  is_remote: number;
  meta_conflict: number;
  created_at: number;
  updated_at: number;
};

type SyncJobRow = {
  id: string;
  idempotency_key: string | null;
  type: string;
  clip_id: string | null;
  date_iso: string | null;
  primary_provider: string;
  fallback_provider: string | null;
  active_provider: string | null;
  status: string;
  attempts: number;
  next_run_at: number;
  last_error: string | null;
  created_at: number;
  updated_at: number;
};

function mapProvider(row: ProviderRow): CloudProviderRecord {
  return {
    id: row.id as CloudProviderId,
    priority: row.priority,
    enabled: row.enabled === 1,
    rootFolderId: row.root_folder_id,
    rootFolderPath: row.root_folder_path,
    accountEmail: row.account_email,
    connectedAt: row.connected_at,
    lastSyncAt: row.last_sync_at,
    status: row.status as ProviderStatus,
  };
}

function mapDay(row: DayRow): DayRecord {
  return {
    dateIso: row.date_iso as DateIso,
    selectedClipId: row.selected_clip_id,
    needsSelection: row.needs_selection === 1,
    selectionConfirmedAt: row.selection_confirmed_at,
    updatedAt: row.updated_at,
  };
}

function mapClip(row: ClipRow): ClipRecord {
  return {
    id: row.id,
    dateIso: row.date_iso as DateIso,
    versionNum: row.version_num,
    filename: row.filename,
    sourceType: row.source_type as SourceType,
    durationMs: row.duration_ms,
    sha256: row.sha256,
    remoteSha256: row.remote_sha256,
    sizeBytes: row.size_bytes,
    remoteSizeBytes: row.remote_size_bytes,
    localUri: row.local_uri,
    isLocal: row.is_local === 1,
    remoteProvider: row.remote_provider as CloudProviderId | null,
    remoteFileId: row.remote_file_id,
    remotePath: row.remote_path,
    remoteEtag: row.remote_etag,
    isRemote: row.is_remote === 1,
    metaConflict: row.meta_conflict === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJob(row: SyncJobRow): SyncJobRecord {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    type: row.type as SyncJobType,
    clipId: row.clip_id,
    dateIso: row.date_iso as DateIso | null,
    primaryProvider: row.primary_provider as CloudProviderId,
    fallbackProvider: row.fallback_provider as CloudProviderId | null,
    activeProvider: row.active_provider as CloudProviderId | null,
    status: row.status as SyncJobStatus,
    attempts: row.attempts,
    nextRunAt: row.next_run_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSettings(row: SettingsRow): JournalSettingsRecord {
  return {
    orientationMode: row.orientation_mode as OrientationMode,
    targetWidth: row.target_width,
    targetHeight: row.target_height,
    fps: row.fps,
    audioSampleRate: row.audio_sample_rate,
    audioChannels: row.audio_channels,
    rootFolderLabel: row.root_folder_label,
    updatedAt: row.updated_at,
  };
}

export class SqliteIndexRepo implements LocalIndexRepo {
  private readonly driver: SqlDriver;

  constructor(driver: SqlDriver) {
    this.driver = driver;
  }

  async getSettings(): Promise<JournalSettingsRecord | null> {
    const row = await this.driver.get<SettingsRow>('SELECT * FROM journal_settings WHERE id = 1');
    return row === null ? null : mapSettings(row);
  }

  async saveSettings(settings: JournalSettingsRecord): Promise<void> {
    await this.driver.run(
      `INSERT INTO journal_settings (
        id, orientation_mode, target_width, target_height,
        fps, audio_sample_rate, audio_channels, root_folder_label, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        orientation_mode = excluded.orientation_mode,
        target_width = excluded.target_width,
        target_height = excluded.target_height,
        fps = excluded.fps,
        audio_sample_rate = excluded.audio_sample_rate,
        audio_channels = excluded.audio_channels,
        root_folder_label = excluded.root_folder_label,
        updated_at = excluded.updated_at`,
      [
        settings.orientationMode,
        settings.targetWidth,
        settings.targetHeight,
        settings.fps,
        settings.audioSampleRate,
        settings.audioChannels,
        settings.rootFolderLabel,
        settings.updatedAt,
      ],
    );
  }

  async updateOrientation(
    mode: OrientationMode,
    updatedAt: number,
  ): Promise<JournalSettingsRecord> {
    const profile = getVideoProfile(mode);
    const current = await this.getSettings();
    const next: JournalSettingsRecord = {
      orientationMode: profile.orientation,
      targetWidth: profile.width,
      targetHeight: profile.height,
      fps: profile.fps,
      audioSampleRate: profile.audioSampleRate,
      audioChannels: profile.audioChannels,
      rootFolderLabel: current?.rootFolderLabel ?? null,
      updatedAt,
    };
    await this.saveSettings(next);
    return next;
  }

  async disconnect(id: CloudProviderId) {
    await this.driver.withTransaction(async (tx) => {
      await tx.run(
        "UPDATE cloud_providers SET enabled=0,status='disconnected',connected_at=NULL,account_email=NULL,last_sync_at=NULL,root_folder_id=NULL WHERE id=?",
        [id],
      );
      await tx.run(
        "DELETE FROM sync_jobs WHERE primary_provider=? AND type IN ('SCAN_REMOTE','DOWNLOAD')",
        [id],
      );
      await tx.run(
        'UPDATE clips SET is_remote=0,remote_provider=NULL,remote_file_id=NULL,remote_sha256=NULL,remote_size_bytes=NULL,remote_etag=NULL,remote_path=NULL,meta_conflict=0 WHERE remote_provider=?',
        [id],
      );
    });
  }

  async upsertProvider(provider: CloudProviderRecord): Promise<void> {
    await this.driver.run(
      `INSERT INTO cloud_providers (
        id, priority, enabled, root_folder_id, root_folder_path,
        account_email, connected_at, last_sync_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        priority = excluded.priority,
        enabled = excluded.enabled,
        root_folder_id = excluded.root_folder_id,
        root_folder_path = excluded.root_folder_path,
        account_email = excluded.account_email,
        connected_at = excluded.connected_at,
        last_sync_at = excluded.last_sync_at,
        status = excluded.status`,
      [
        provider.id,
        provider.priority,
        provider.enabled ? 1 : 0,
        provider.rootFolderId,
        provider.rootFolderPath,
        provider.accountEmail,
        provider.connectedAt,
        provider.lastSyncAt,
        provider.status,
      ],
    );
  }

  async getProvider(id: CloudProviderId): Promise<CloudProviderRecord | null> {
    const row = await this.driver.get<ProviderRow>('SELECT * FROM cloud_providers WHERE id = ?', [
      id,
    ]);
    return row === null ? null : mapProvider(row);
  }

  async listProviders(): Promise<readonly CloudProviderRecord[]> {
    const rows = await this.driver.all<ProviderRow>(
      'SELECT * FROM cloud_providers ORDER BY priority ASC',
    );
    return rows.map(mapProvider);
  }

  async updateProviderStatus(
    id: CloudProviderId,
    status: ProviderStatus,
    lastSyncAt?: number,
  ): Promise<void> {
    if (lastSyncAt !== undefined) {
      await this.driver.run(
        'UPDATE cloud_providers SET status = ?, last_sync_at = ? WHERE id = ?',
        [status, lastSyncAt, id],
      );
    } else {
      await this.driver.run('UPDATE cloud_providers SET status = ? WHERE id = ?', [status, id]);
    }
  }

  async upsertDay(day: DayRecord): Promise<void> {
    await this.driver.run(
      `INSERT INTO days (
        date_iso, selected_clip_id, needs_selection, selection_confirmed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(date_iso) DO UPDATE SET
        selected_clip_id = excluded.selected_clip_id,
        needs_selection = excluded.needs_selection,
        selection_confirmed_at = excluded.selection_confirmed_at,
        updated_at = excluded.updated_at`,
      [
        day.dateIso,
        day.selectedClipId,
        day.needsSelection ? 1 : 0,
        day.selectionConfirmedAt,
        day.updatedAt,
      ],
    );
  }

  async getDay(dateIso: DateIso): Promise<DayRecord | null> {
    const row = await this.driver.get<DayRow>('SELECT * FROM days WHERE date_iso = ?', [dateIso]);
    return row === null ? null : mapDay(row);
  }

  async listDays(range?: readonly [DateIso, DateIso]): Promise<readonly DayRecord[]> {
    const rows = await this.driver.all<DayRow>(
      `SELECT * FROM days ${range ? 'WHERE date_iso BETWEEN ? AND ?' : ''} ORDER BY date_iso ASC`,
      range ?? [],
    );
    return rows.map(mapDay);
  }

  async selectActiveClip(dateIso: DateIso, clipId: string, confirmedAt: number): Promise<void> {
    await this.driver.withTransaction(async (tx) => {
      const clip = await tx.get<ClipRow>('SELECT * FROM clips WHERE id = ? AND date_iso = ?', [
        clipId,
        dateIso,
      ]);
      if (clip === null) {
        throw new DomainError(
          'CLIP_NOT_FOUND',
          `Le clip ${clipId} n'appartient pas à la date ${dateIso}.`,
        );
      }

      await tx.run(
        `UPDATE days
         SET selected_clip_id = ?, needs_selection = 0, selection_confirmed_at = ?, updated_at = ?
         WHERE date_iso = ?`,
        [clipId, confirmedAt, confirmedAt, dateIso],
      );
    });
  }

  async upsertClip(clip: ClipRecord): Promise<void> {
    await this.driver.run(
      `INSERT INTO clips (
        id, date_iso, version_num, filename, source_type, duration_ms,
        sha256, remote_sha256, size_bytes, remote_size_bytes,
        local_uri, is_local, remote_provider, remote_file_id, remote_path,
        remote_etag, is_remote, meta_conflict, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        date_iso = excluded.date_iso,
        version_num = excluded.version_num,
        filename = excluded.filename,
        source_type = excluded.source_type,
        duration_ms = excluded.duration_ms,
        sha256 = excluded.sha256,
        remote_sha256 = excluded.remote_sha256,
        size_bytes = excluded.size_bytes,
        remote_size_bytes = excluded.remote_size_bytes,
        local_uri = excluded.local_uri,
        is_local = excluded.is_local,
        remote_provider = excluded.remote_provider,
        remote_file_id = excluded.remote_file_id,
        remote_path = excluded.remote_path,
        remote_etag = excluded.remote_etag,
        is_remote = excluded.is_remote,
        meta_conflict = excluded.meta_conflict,
        updated_at = excluded.updated_at`,
      [
        clip.id,
        clip.dateIso,
        clip.versionNum,
        clip.filename,
        clip.sourceType,
        clip.durationMs,
        clip.sha256,
        clip.remoteSha256,
        clip.sizeBytes,
        clip.remoteSizeBytes,
        clip.localUri,
        clip.isLocal ? 1 : 0,
        clip.remoteProvider,
        clip.remoteFileId,
        clip.remotePath,
        clip.remoteEtag,
        clip.isRemote ? 1 : 0,
        clip.metaConflict ? 1 : 0,
        clip.createdAt,
        clip.updatedAt,
      ],
    );
  }

  async getClipById(id: string): Promise<ClipRecord | null> {
    const row = await this.driver.get<ClipRow>('SELECT * FROM clips WHERE id = ?', [id]);
    return row === null ? null : mapClip(row);
  }

  async getClipsByDate(dateIso: DateIso): Promise<readonly ClipRecord[]> {
    const rows = await this.driver.all<ClipRow>(
      'SELECT * FROM clips WHERE date_iso = ? ORDER BY version_num ASC',
      [dateIso],
    );
    return rows.map(mapClip);
  }

  async filledDates() {
    const rows = await this.driver.all<{ date_iso: DateIso }>(
      'SELECT DISTINCT date_iso FROM clips WHERE is_local=1 OR is_remote=1 ORDER BY date_iso',
    );
    return rows.map((row) => row.date_iso);
  }
  async listAllClips(range?: readonly [DateIso, DateIso]): Promise<readonly ClipRecord[]> {
    const rows = await this.driver.all<ClipRow>(
      `SELECT * FROM clips ${range ? 'WHERE date_iso BETWEEN ? AND ?' : ''} ORDER BY date_iso ASC, version_num ASC`,
      range ?? [],
    );
    return rows.map(mapClip);
  }

  async deleteClipRecord(clipId: string, confirmation: DeleteConfirmation): Promise<void> {
    if (!confirmation.confirmedByUser || confirmation.clipId !== clipId) {
      throw new DomainError(
        'DELETE_CONFIRMATION_REQUIRED',
        'Suppression SQLite refusée sans confirmation utilisateur correspondante.',
      );
    }

    await this.driver.withTransaction(async (tx) => {
      const existing = await tx.get<ClipRow>('SELECT * FROM clips WHERE id = ?', [clipId]);
      if (existing === null) {
        return;
      }

      await tx.run('DELETE FROM clips WHERE id = ?', [clipId]);
      const remaining = await tx.all<ClipRow>(
        'SELECT * FROM clips WHERE date_iso = ? ORDER BY version_num ASC',
        [existing.date_iso],
      );

      if (remaining.length === 0) {
        await tx.run('DELETE FROM days WHERE date_iso = ?', [existing.date_iso]);
      } else if (remaining.length === 1) {
        await tx.run(
          `UPDATE days
           SET selected_clip_id = ?, needs_selection = 0, selection_confirmed_at = NULL, updated_at = ?
           WHERE date_iso = ?`,
          [remaining[0]?.id ?? null, confirmation.confirmedAt, existing.date_iso],
        );
      } else {
        const day = await tx.get<DayRow>('SELECT * FROM days WHERE date_iso = ?', [
          existing.date_iso,
        ]);
        const selectedStillPresent = remaining.some((row) => row.id === day?.selected_clip_id);
        if (!selectedStillPresent) {
          await tx.run(
            `UPDATE days
             SET selected_clip_id = NULL, needs_selection = 1, selection_confirmed_at = NULL, updated_at = ?
             WHERE date_iso = ?`,
            [confirmation.confirmedAt, existing.date_iso],
          );
        }
      }
    });
  }

  async applyReconciliation(
    days: readonly DayRecord[],
    clips: readonly ClipRecord[],
  ): Promise<void> {
    await this.driver.withTransaction(async (tx) => {
      const repo = new SqliteIndexRepo(tx);
      for (const day of days) {
        await repo.upsertDay(day);
      }
      for (const clip of clips) {
        await repo.upsertClip(clip);
      }
    });
  }

  async enqueueJob(job: SyncJobRecord): Promise<SyncJobRecord> {
    if (job.idempotencyKey !== null) {
      const existing = await this.driver.get<SyncJobRow>(
        'SELECT * FROM sync_jobs WHERE idempotency_key = ?',
        [job.idempotencyKey],
      );
      if (existing !== null) {
        // Un même clip peut devoir être restauré plusieurs fois, même après un succès.
        if (job.type !== 'SCAN_REMOTE' && ['failed', 'done', 'retry'].includes(existing.status)) {
          await this.driver.run(
            "UPDATE sync_jobs SET status='queued', attempts=0, last_error=NULL, next_run_at=?, updated_at=? WHERE id=? AND status IN ('failed','done','retry')",
            [job.nextRunAt, job.updatedAt, existing.id],
          );
          return (await this.getJobById(existing.id)) ?? mapJob(existing);
        }
        return mapJob(existing);
      }
    }

    await this.driver.run(
      `INSERT INTO sync_jobs (
        id, idempotency_key, type, clip_id, date_iso,
        primary_provider, fallback_provider, active_provider,
        status, attempts, next_run_at, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        job.id,
        job.idempotencyKey,
        job.type,
        job.clipId,
        job.dateIso,
        job.primaryProvider,
        job.fallbackProvider,
        job.activeProvider,
        job.status,
        job.attempts,
        job.nextRunAt,
        job.lastError,
        job.createdAt,
        job.updatedAt,
      ],
    );
    return job;
  }

  async getJobById(id: string): Promise<SyncJobRecord | null> {
    const row = await this.driver.get<SyncJobRow>('SELECT * FROM sync_jobs WHERE id = ?', [id]);
    return row === null ? null : mapJob(row);
  }

  async listDueJobs(now: number, limit: number): Promise<readonly SyncJobRecord[]> {
    const rows = await this.driver.all<SyncJobRow>(
      `SELECT * FROM sync_jobs
       WHERE status IN ('queued', 'retry') AND next_run_at <= ?
       ORDER BY CASE WHEN type='SCAN_REMOTE' THEN 0 ELSE 1 END, next_run_at ASC, created_at ASC
       LIMIT ?`,
      [now, limit],
    );
    return rows.map(mapJob);
  }

  async countJobs(): Promise<Partial<Record<SyncJobStatus, number>>> {
    const rows = await this.driver.all<{ status: SyncJobStatus; n: number }>(
      'SELECT status, COUNT(*) AS n FROM sync_jobs GROUP BY status',
    );
    return Object.fromEntries(rows.map((row) => [row.status, row.n]));
  }

  async listJobsByStatus(status: SyncJobStatus): Promise<readonly SyncJobRecord[]> {
    const rows = await this.driver.all<SyncJobRow>(
      'SELECT * FROM sync_jobs WHERE status = ? ORDER BY created_at ASC',
      [status],
    );
    return rows.map(mapJob);
  }

  async updateJob(job: SyncJobRecord): Promise<void> {
    await this.driver.run(
      `UPDATE sync_jobs SET
        active_provider = ?,
        status = ?,
        attempts = ?,
        next_run_at = ?,
        last_error = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        job.activeProvider,
        job.status,
        job.attempts,
        job.nextRunAt,
        job.lastError,
        job.updatedAt,
        job.id,
      ],
    );
  }
}
