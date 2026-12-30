import { assertDateIso } from './filename.ts';
import {
  DomainError,
  type ClipMediaMetadata,
  type ClipRecord,
  type DateIso,
  type DeleteConfirmation,
  type SourceType,
} from './models.ts';
import type { Clock, IdGenerator, LocalIndexRepo, StorageAdapter } from './ports.ts';
import { allocateNextClipFilename } from './versioning.ts';

export interface CommitStagedClipInput {
  readonly dateIso: DateIso;
  readonly sourceType: SourceType;
  readonly stagingUri: string;
  readonly expectedSha256?: string | undefined;
  readonly minDurationMs?: number | undefined;
  readonly maxDurationMs?: number | undefined;
}

export interface CommitStagedClipResult {
  readonly clip: ClipRecord;
  readonly metadata: ClipMediaMetadata;
  readonly committedUri: string;
  readonly createdNewVersion: boolean;
}

export interface CommitStagedClipDeps {
  readonly storage: StorageAdapter;
  readonly repo: LocalIndexRepo;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

export function verifyClipMetadata(
  metadata: ClipMediaMetadata,
  expectedSha256: string | undefined,
  minDurationMs: number,
  maxDurationMs: number,
): void {
  if (!metadata.sha256 || metadata.sha256.trim().length === 0) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      'Checksum sha256 manquant après encodage en staging.',
    );
  }
  if (expectedSha256 !== undefined && metadata.sha256 !== expectedSha256) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      'Le checksum sha256 du fichier en staging ne correspond pas au hash attendu.',
    );
  }
  if (!Number.isFinite(metadata.sizeBytes) || metadata.sizeBytes <= 0) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      'Taille du fichier en staging invalide (0 octet).',
    );
  }
  if (
    !Number.isFinite(metadata.durationMs) ||
    metadata.durationMs < minDurationMs ||
    metadata.durationMs > maxDurationMs
  ) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      `Durée du clip hors tolérance (${metadata.durationMs} ms, attendu [${minDurationMs}, ${maxDurationMs}] ms).`,
    );
  }
}

/**
 * Invariant #1 : staging -> vérification d'intégrité -> commit atomique sans écrasement -> nettoyage staging.
 */
export async function commitStagedClip(
  deps: CommitStagedClipDeps,
  input: CommitStagedClipInput,
): Promise<CommitStagedClipResult> {
  assertDateIso(input.dateIso);

  const hasAccess = await deps.storage.hasPersistentRootAccess();
  if (!hasAccess) {
    throw new DomainError(
      'STORAGE_NOT_CONFIGURED',
      "Le dossier local n'est pas accessible ou la permission persistante a été révoquée.",
    );
  }

  const minDurationMs = input.minDurationMs ?? 800;
  const maxDurationMs = input.maxDurationMs ?? 1200;

  try {
    const metadata = await deps.storage.probeFile(input.stagingUri);
    verifyClipMetadata(metadata, input.expectedSha256, minDurationMs, maxDurationMs);

    const [localFiles, existingDateClips, existingDay] = await Promise.all([
      deps.storage.listClipFiles(false),
      deps.repo.getClipsByDate(input.dateIso),
      deps.repo.getDay(input.dateIso),
    ]);

    const allKnownFilenames = [
      ...localFiles.map((file) => file.name),
      ...existingDateClips.map((clip) => clip.filename),
    ];

    const allocation = allocateNextClipFilename(input.dateIso, allKnownFilenames);
    const exists = await deps.storage.existsInRoot(allocation.filename);
    if (exists) {
      throw new DomainError(
        'FILE_ALREADY_EXISTS',
        `Collision détectée sur "${allocation.filename}" : écriture refusée pour éviter tout écrasement.`,
      );
    }

    const committedUri = await deps.storage.commitFileAtomically(
      input.stagingUri,
      allocation.filename,
    );

    const now = deps.clock.now();
    const clip: ClipRecord = {
      id: deps.idGenerator.nextId(),
      dateIso: input.dateIso,
      versionNum: allocation.versionNum,
      filename: allocation.filename,
      sourceType: input.sourceType,
      durationMs: metadata.durationMs,
      sha256: metadata.sha256,
      remoteSha256: null,
      sizeBytes: metadata.sizeBytes,
      remoteSizeBytes: null,
      localUri: committedUri,
      isLocal: true,
      remoteProvider: null,
      remoteFileId: null,
      remotePath: null,
      remoteEtag: null,
      isRemote: false,
      metaConflict: false,
      createdAt: now,
      updatedAt: now,
    };

    const createdNewVersion = existingDateClips.length > 0;
    await deps.repo.applyReconciliation(
      [
        {
          dateIso: input.dateIso,
          selectedClipId: createdNewVersion ? (existingDay?.selectedClipId ?? null) : clip.id,
          needsSelection: createdNewVersion,
          selectionConfirmedAt: createdNewVersion
            ? null
            : (existingDay?.selectionConfirmedAt ?? null),
          updatedAt: now,
        },
      ],
      [clip],
    );

    return {
      clip,
      metadata,
      committedUri,
      createdNewVersion,
    };
  } finally {
    await deps.storage.removeStagingFile(input.stagingUri);
  }
}

/**
 * Garde explicite : interdit toute suppression de fichier utilisateur ou de version `_vN`
 * sans confirmation explicite tracée dans le flux domaine.
 */
export async function deleteClipWithConfirmation(
  deps: Pick<CommitStagedClipDeps, 'storage' | 'repo'>,
  confirmation: DeleteConfirmation,
): Promise<void> {
  if (!confirmation.confirmedByUser) {
    throw new DomainError(
      'DELETE_CONFIRMATION_REQUIRED',
      'Suppression refusée : confirmation utilisateur explicite requise.',
    );
  }

  const clip = await deps.repo.getClipById(confirmation.clipId);
  if (clip === null) {
    throw new DomainError(
      'CLIP_NOT_FOUND',
      `Clip introuvable pour suppression : ${confirmation.clipId}.`,
    );
  }
  if (clip.filename !== confirmation.filename) {
    throw new DomainError(
      'INVALID_FILENAME',
      `Confirmation invalide : attendu "${clip.filename}", reçu "${confirmation.filename}".`,
    );
  }

  if (clip.isLocal) {
    await deps.storage.deleteClipFile(clip.filename, confirmation);
  }
  await deps.repo.deleteClipRecord(clip.id, confirmation);
}
