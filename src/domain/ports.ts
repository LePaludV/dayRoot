import type { OrientationMode, VideoProfile } from './mediaProfile.ts';
import type {
  ClipMediaMetadata,
  ClipRecord,
  CloudProviderId,
  CloudProviderRecord,
  DateIso,
  DayRecord,
  DeleteConfirmation,
  JournalSettingsRecord,
  LocalClipFileEntry,
  ProviderStatus,
  RemoteClipFile,
  SyncJobRecord,
  SyncJobStatus,
} from './models.ts';

export interface Clock {
  now(): number;
}

export interface IdGenerator {
  nextId(): string;
}

export interface RandomSource {
  /** Retourne un nombre dans [0, 1). */
  unit(): number;
}

/**
 * Stockage des tokens OAuth PKCE :
 * DOIT être implémenté uniquement via Keychain (iOS) / Keystore (Android).
 * Ne jamais stocker ni journaliser ces tokens dans SQLite.
 */
export interface TokenBundle {
  readonly driveId?: string;
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAt: number | null;
  readonly scope: string | null;
}

export interface TokenStore {
  getTokens(providerId: CloudProviderId): Promise<TokenBundle | null>;
  saveTokens(providerId: CloudProviderId, tokens: TokenBundle): Promise<void>;
  clearTokens(providerId: CloudProviderId): Promise<void>;
}

/**
 * Adaptateur du dossier local utilisateur (Android SAF / iOS security-scoped bookmark).
 * Tout encodage ou téléchargement passe par `getStagingDir()` puis `commitFileAtomically()`.
 */
export interface StorageAdapter {
  readonly kind: 'android-saf' | 'ios-bookmark' | 'in-memory';
  hasPersistentRootAccess(): Promise<boolean>;
  getStagingDir(): Promise<string>;
  listClipFiles(includeChecksums?: boolean): Promise<readonly LocalClipFileEntry[]>;
  existsInRoot(filename: string): Promise<boolean>;
  probeFile(fileUri: string): Promise<ClipMediaMetadata>;
  /**
   * Copie atomiquement un fichier de staging vers `<root>/<targetFilename>`.
   * Doit échouer avec `FILE_ALREADY_EXISTS` si la cible existe déjà (jamais d'écrasement silencieux).
   */
  commitFileAtomically(stagingUri: string, targetFilename: string): Promise<string>;
  removeStagingFile(stagingUri: string): Promise<void>;
  /**
   * Suppression définitive d'un clip utilisateur : exige une confirmation explicite.
   */
  deleteClipFile(filename: string, confirmation: DeleteConfirmation): Promise<void>;
}

export interface CloudStorageAdapter {
  readonly id: CloudProviderId;
  ensureRootFolder(folderName: string): Promise<string>;
  listClips(folderId: string): Promise<RemoteClipFile[]>;
  uploadClip(
    folderId: string,
    localFileUri: string,
    targetName: string,
  ): Promise<RemoteClipFile>;
  downloadClip(fileId: string, destFileUri: string): Promise<void>;
}

/**
 * Contrat du pipeline média natif (AVFoundation iOS / Media3 Android).
 */
export interface MediaPipeline {
  readonly backend: 'avfoundation' | 'media3' | 'mock';
  trimVideo1s(
    inputUri: string,
    startSec: number,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata>;
  photoToClip1s(
    inputUri: string,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata>;
  compileClips(
    localClipUris: readonly string[],
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata>;
}

export interface LocalIndexRepo {
  getSettings(): Promise<JournalSettingsRecord | null>;
  saveSettings(settings: JournalSettingsRecord): Promise<void>;
  updateOrientation?(mode: OrientationMode, updatedAt: number): Promise<JournalSettingsRecord>;

  upsertProvider(provider: CloudProviderRecord): Promise<void>;
  getProvider(id: CloudProviderId): Promise<CloudProviderRecord | null>;
  listProviders(): Promise<readonly CloudProviderRecord[]>;
  updateProviderStatus(id: CloudProviderId, status: ProviderStatus, lastSyncAt?: number): Promise<void>;

  upsertDay(day: DayRecord): Promise<void>;
  getDay(dateIso: DateIso): Promise<DayRecord | null>;
  listDays(range?: readonly [DateIso, DateIso]): Promise<readonly DayRecord[]>;
  selectActiveClip(dateIso: DateIso, clipId: string, confirmedAt: number): Promise<void>;

  upsertClip(clip: ClipRecord): Promise<void>;
  getClipById(id: string): Promise<ClipRecord | null>;
  getClipsByDate(dateIso: DateIso): Promise<readonly ClipRecord[]>;
  filledDates?():Promise<readonly DateIso[]>;
  listAllClips(range?: readonly [DateIso, DateIso]): Promise<readonly ClipRecord[]>;
  deleteClipRecord(clipId: string, confirmation: DeleteConfirmation): Promise<void>;

  applyReconciliation(days: readonly DayRecord[], clips: readonly ClipRecord[]): Promise<void>;

  enqueueJob(job: SyncJobRecord): Promise<SyncJobRecord>;
  getJobById(id: string): Promise<SyncJobRecord | null>;
  listDueJobs(now: number, limit: number): Promise<readonly SyncJobRecord[]>;
  countJobs?(): Promise<Partial<Record<SyncJobStatus, number>>>;
  listJobsByStatus(status: SyncJobStatus): Promise<readonly SyncJobRecord[]>;
  updateJob(job: SyncJobRecord): Promise<void>;
}
