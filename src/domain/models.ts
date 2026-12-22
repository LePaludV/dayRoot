export type DateIso = string & { readonly __brand: 'DateIso' };

export type CloudProviderId = 'kdrive' | 'gdrive';

export type ProviderStatus = 'disconnected' | 'ok' | 'error' | 'auth_required';

export type SourceType = 'video' | 'photo';

export type DayBadgeState =
  | 'EMPTY'
  | 'LOCAL_ONLY'
  | 'CLOUD_ONLY'
  | 'SYNCED'
  | 'MULTI_VERSION'
  | 'CONFLICT_META';

export type SyncJobType = 'UPLOAD' | 'DOWNLOAD' | 'SCAN_REMOTE';

export type SyncJobStatus = 'queued' | 'running' | 'retry' | 'done' | 'failed';

export interface CloudProviderRecord {
  readonly id: CloudProviderId;
  readonly priority: number;
  readonly enabled: boolean;
  readonly rootFolderId: string | null;
  readonly rootFolderPath: string | null;
  readonly accountEmail: string | null;
  readonly connectedAt: number | null;
  readonly lastSyncAt: number | null;
  readonly status: ProviderStatus;
}

export interface DayRecord {
  readonly dateIso: DateIso;
  readonly selectedClipId: string | null;
  readonly needsSelection: boolean;
  readonly selectionConfirmedAt: number | null;
  readonly updatedAt: number;
}

export interface ClipRecord {
  readonly id: string;
  readonly dateIso: DateIso;
  readonly versionNum: number;
  readonly filename: string;
  readonly sourceType: SourceType;
  readonly durationMs: number;
  readonly sha256: string | null;
  readonly remoteSha256: string | null;
  readonly sizeBytes: number | null;
  readonly remoteSizeBytes: number | null;
  readonly localUri: string | null;
  readonly isLocal: boolean;
  readonly remoteProvider: CloudProviderId | null;
  readonly remoteFileId: string | null;
  readonly remotePath: string | null;
  readonly remoteEtag: string | null;
  readonly isRemote: boolean;
  readonly metaConflict: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface SyncJobRecord {
  readonly id: string;
  readonly idempotencyKey: string | null;
  readonly type: SyncJobType;
  readonly clipId: string | null;
  readonly dateIso: DateIso | null;
  readonly primaryProvider: CloudProviderId;
  readonly fallbackProvider: CloudProviderId | null;
  readonly activeProvider: CloudProviderId | null;
  readonly status: SyncJobStatus;
  readonly attempts: number;
  readonly nextRunAt: number;
  readonly lastError: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface RemoteClipFile {
  readonly fileId: string;
  readonly name: string;
  readonly dateIso: DateIso;
  readonly versionNum: number;
  readonly sizeBytes: number;
  readonly sha256?: string | undefined;
  readonly etag?: string | undefined;
  readonly path?: string | undefined;
  readonly modifiedAt: number;
}

export interface LocalClipFileEntry {
  readonly uri: string;
  readonly name: string;
  readonly sizeBytes: number;
  readonly sha256: string | null;
  readonly durationMs: number;
  readonly modifiedAt: number;
}

export interface ClipMediaMetadata {
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly hasAudio: boolean;
}

export interface DeleteConfirmation {
  readonly clipId: string;
  readonly filename: string;
  readonly confirmedByUser: true;
  readonly confirmedAt: number;
}

export interface JournalSettingsRecord {
  readonly orientationMode: 'portrait' | 'landscape';
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly fps: number;
  readonly audioSampleRate: number;
  readonly audioChannels: number;
  readonly rootFolderLabel: string | null;
  readonly updatedAt: number;
}

export type DomainErrorCode =
  | 'INVALID_DATE_ISO'
  | 'INVALID_VERSION'
  | 'INVALID_FILENAME'
  | 'INVALID_DATE_RANGE'
  | 'STAGING_VERIFICATION_FAILED'
  | 'FILE_ALREADY_EXISTS'
  | 'CLIP_NOT_FOUND'
  | 'DELETE_CONFIRMATION_REQUIRED'
  | 'STORAGE_NOT_CONFIGURED'
  | 'NOT_IMPLEMENTED';

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export type CloudErrorKind = 'auth_required' | 'transient' | 'permanent';

export class CloudApiError extends Error {
  readonly kind: CloudErrorKind;
  readonly provider: CloudProviderId;
  readonly statusCode: number | null;

  constructor(
    provider: CloudProviderId,
    kind: CloudErrorKind,
    message: string,
    statusCode: number | null = null,
  ) {
    super(message);
    this.name = 'CloudApiError';
    this.provider = provider;
    this.kind = kind;
    this.statusCode = statusCode;
  }

  static isAuthError(error: unknown): boolean {
    if (error instanceof CloudApiError) {
      return (
        error.kind === 'auth_required' ||
        error.statusCode === 401 ||
        error.statusCode === 403
      );
    }
    return false;
  }
}
