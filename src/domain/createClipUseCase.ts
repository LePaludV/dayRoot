import { assertDateIso } from './filename.ts';
import { getVideoProfile, clampEdit, type ClipEdit, type OrientationMode } from './mediaProfile.ts';
import type {
  ClipMediaMetadata,
  ClipRecord,
  DateIso,
  SourceType,
  SyncJobRecord,
} from './models.ts';
import type { Clock, IdGenerator, LocalIndexRepo, MediaPipeline, StorageAdapter } from './ports.ts';
import { commitStagedClip } from './stagingCommit.ts';

export interface CreateClipInput {
  readonly edit?: ClipEdit;
  readonly dateIso: DateIso;
  readonly sourceType: SourceType;
  readonly sourceUri: string;
  /** Position de départ en secondes (ignorée pour une photo). */
  readonly startSec?: number | undefined;
  /** Surcharge optionnelle ; sinon utilise `journal_settings.orientation_mode` (défaut portrait). */
  readonly orientationOverride?: OrientationMode | undefined;
  /** Si `false`, n'enfile pas de job d'upload cloud. Défaut : `true`. */
  readonly enqueueUpload?: boolean | undefined;
}

export interface CreateClipDeps {
  readonly storage: StorageAdapter;
  readonly media: MediaPipeline;
  readonly repo: LocalIndexRepo;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

export interface CreateClipResult {
  readonly clip: ClipRecord;
  readonly metadata: ClipMediaMetadata;
  readonly committedUri: string;
  readonly createdNewVersion: boolean;
  readonly uploadJob: SyncJobRecord | null;
}

/**
 * Use case domaine : encode un clip 1 s (vidéo trim avec audio ambiant ou photo zoom/pan + silence)
 * dans `staging`, vérifie l'intégrité, commit atomiquement sans écrasement, puis enfile la sync cloud.
 */
export async function createClipFromMedia(
  deps: CreateClipDeps,
  input: CreateClipInput,
): Promise<CreateClipResult> {
  assertDateIso(input.dateIso);

  const settings = await deps.repo.getSettings();
  const orientation = input.orientationOverride ?? settings?.orientationMode ?? 'portrait';
  const base = getVideoProfile(orientation);
  const profile = input.edit
    ? {
        ...base,
        edit: clampEdit(input.edit),
        photoZoomEnd: input.edit.animate ? base.photoZoomEnd : 1,
      }
    : base;

  const stagingDir = await deps.storage.getStagingDir();
  const jobToken = deps.idGenerator.nextId();
  const stagingUri = `${stagingDir}/${input.dateIso}_${jobToken}.mp4`;

  let encodedMeta: ClipMediaMetadata;
  try {
    if (input.sourceType === 'video') {
      encodedMeta = await deps.media.trimVideo1s(
        input.sourceUri,
        input.startSec ?? 0,
        stagingUri,
        profile,
      );
    } else {
      encodedMeta = await deps.media.photoToClip1s(input.sourceUri, stagingUri, profile);
    }
  } catch (error) {
    await deps.storage.removeStagingFile(stagingUri).catch(() => {});
    throw error;
  }
  const commitResult = await commitStagedClip(
    {
      storage: deps.storage,
      repo: deps.repo,
      clock: deps.clock,
      idGenerator: deps.idGenerator,
    },
    {
      dateIso: input.dateIso,
      sourceType: input.sourceType,
      stagingUri,
      expectedSha256: encodedMeta.sha256,
    },
  );

  let uploadJob: SyncJobRecord | null = null;
  if (input.enqueueUpload !== false) {
    const now = deps.clock.now();
    uploadJob = await deps.repo.enqueueJob({
      id: deps.idGenerator.nextId(),
      idempotencyKey: `upload:${commitResult.clip.id}`,
      type: 'UPLOAD',
      clipId: commitResult.clip.id,
      dateIso: input.dateIso,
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
  }

  return {
    clip: commitResult.clip,
    metadata: commitResult.metadata,
    committedUri: commitResult.committedUri,
    createdNewVersion: commitResult.createdNewVersion,
    uploadJob,
  };
}
