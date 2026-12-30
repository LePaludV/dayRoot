import { buildCompilationPreflight, type CompilationPreflightResult } from './dayState.ts';
import { formatCompilationFilename } from './filename.ts';
import { getVideoProfile, type OrientationMode } from './mediaProfile.ts';
import { DomainError, type ClipMediaMetadata, type DateIso } from './models.ts';
import type { LocalIndexRepo, MediaPipeline, StorageAdapter } from './ports.ts';

export type CompilationPolicy = 'strict' | 'exclude_cloud_only' | 'include_resolved_local';

export interface CompileDateRangeInput {
  readonly startDate: DateIso;
  readonly endDate: DateIso;
  readonly policy?: CompilationPolicy | undefined;
  readonly orientationOverride?: OrientationMode | undefined;
}

export interface CompileDateRangeDeps {
  readonly repo: LocalIndexRepo;
  readonly storage: StorageAdapter;
  readonly media: MediaPipeline;
}

export interface CompileDateRangeResult {
  readonly outputStagingUri: string;
  readonly outputFilename: string;
  readonly metadata: ClipMediaMetadata;
  readonly preflight: CompilationPreflightResult;
  readonly includedClipIds: readonly string[];
}

/**
 * Use case domaine : exécute le pré-flight check (jours manquants, CLOUD_ONLY, MULTI_VERSION,
 * CONFLICT_META), applique la politique choisie, puis délègue la concaténation au pipeline média natif.
 * Ne modifie et ne supprime jamais les clips sources.
 */
export async function compileDateRange(
  deps: CompileDateRangeDeps,
  input: CompileDateRangeInput,
): Promise<CompileDateRangeResult> {
  const outputFilename = formatCompilationFilename(input.startDate, input.endDate);
  const policy = input.policy ?? 'strict';

  const [days, clips, settings] = await Promise.all([
    deps.repo.listDays([input.startDate, input.endDate]),
    deps.repo.listAllClips([input.startDate, input.endDate]),
    deps.repo.getSettings(),
  ]);

  const preflight = buildCompilationPreflight(input.startDate, input.endDate, days, clips);

  if (policy === 'strict' && !preflight.canExportWithoutIntervention) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      `Compilation bloquée (pré-flight) : ${preflight.cloudOnlyDates.length} cloud-only, ${preflight.unresolvedMultiVersionDates.length} multi-version(s) non résolue(s), ${preflight.conflictDates.length} conflit(s).`,
    );
  }

  if (policy === 'exclude_cloud_only') {
    if (preflight.unresolvedMultiVersionDates.length > 0 || preflight.conflictDates.length > 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        `Compilation bloquée : ${preflight.unresolvedMultiVersionDates.length} multi-version(s) non résolue(s), ${preflight.conflictDates.length} conflit(s).`,
      );
    }
  }

  const localUris = preflight.readyLocalClips
    .map((clip) => clip.localUri)
    .filter((uri): uri is string => uri !== null && uri.length > 0);

  if (localUris.length === 0) {
    throw new DomainError(
      'CLIP_NOT_FOUND',
      `Aucun clip local prêt à compiler entre ${input.startDate} et ${input.endDate}.`,
    );
  }

  const orientation = input.orientationOverride ?? settings?.orientationMode ?? 'portrait';
  const profile = getVideoProfile(orientation);
  const stagingDir = await deps.storage.getStagingDir();
  const outputStagingUri = `${stagingDir}/${outputFilename}`;

  try {
    const metadata = await deps.media.compileClips(localUris, outputStagingUri, profile);
    if (metadata.sizeBytes <= 0 || metadata.durationMs <= 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        'La compilation générée est vide ou invalide.',
      );
    }

    return {
      outputStagingUri,
      outputFilename,
      metadata,
      preflight,
      includedClipIds: preflight.readyLocalClips.map((clip) => clip.id),
    };
  } catch (error) {
    await deps.storage.removeStagingFile(outputStagingUri).catch(() => {});
    throw error;
  }
}
