import type { VideoProfile } from '../../domain/mediaProfile.ts';
import { DomainError, type ClipMediaMetadata } from '../../domain/models.ts';
import type { MediaPipeline } from '../../domain/ports.ts';

export type NativeMediaBackend = 'avfoundation' | 'media3';

export interface TrimVideoNativeRequest {
  readonly inputUri: string;
  readonly startSec: number;
  readonly outputStagingUri: string;
  readonly profile: VideoProfile;
  /** Conserver l'audio ambiant ; générer un silence stéréo 48 kHz si la source est muette. */
  readonly ensureAudioTrack: true;
}

export interface PhotoToClipNativeRequest {
  readonly inputUri: string;
  readonly outputStagingUri: string;
  readonly profile: VideoProfile;
  /** Recadrage centré aspect-fill (aucune déformation) + zoom linéaire zoomStart -> zoomEnd. */
  readonly aspectMode: 'fill_crop_center';
  readonly ensureSilentAudioTrack: true;
}

export interface CompileClipsNativeRequest {
  readonly localClipUris: readonly string[];
  readonly outputStagingUri: string;
  readonly profile: VideoProfile;
}

/**
 * Contrat JS <-> module natif Expo `DayRootMedia` :
 * - iOS : `AVFoundation` (`DayRootMediaModule.swift`)
 * - Android : `Media3 Transformer` (`DayRootMediaModule.kt`)
 */
export interface DayRootMediaNativeModule {
  readonly backend: NativeMediaBackend;
  trimVideo1s(request: TrimVideoNativeRequest): Promise<ClipMediaMetadata>;
  photoToClip1s(request: PhotoToClipNativeRequest): Promise<ClipMediaMetadata>;
  compileClips(request: CompileClipsNativeRequest): Promise<ClipMediaMetadata>;
}

export class NativeMediaPipeline implements MediaPipeline {
  readonly backend: NativeMediaBackend;
  private readonly nativeModule: DayRootMediaNativeModule;

  constructor(nativeModule: DayRootMediaNativeModule) {
    this.backend = nativeModule.backend;
    this.nativeModule = nativeModule;
  }

  async trimVideo1s(
    inputUri: string,
    startSec: number,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    if (!Number.isFinite(startSec) || startSec < 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        `Position de découpe invalide : ${String(startSec)} s (attendu >= 0).`,
      );
    }
    if (inputUri.trim().length === 0 || outputStagingUri.trim().length === 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        'URI source ou destination staging manquante pour trimVideo1s.',
      );
    }

    return this.nativeModule.trimVideo1s({
      inputUri,
      startSec,
      outputStagingUri,
      profile,
      ensureAudioTrack: true,
    });
  }

  async photoToClip1s(
    inputUri: string,
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    if (inputUri.trim().length === 0 || outputStagingUri.trim().length === 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        'URI photo ou destination staging manquante pour photoToClip1s.',
      );
    }

    return this.nativeModule.photoToClip1s({
      inputUri,
      outputStagingUri,
      profile,
      aspectMode: 'fill_crop_center',
      ensureSilentAudioTrack: true,
    });
  }

  async compileClips(
    localClipUris: readonly string[],
    outputStagingUri: string,
    profile: VideoProfile,
  ): Promise<ClipMediaMetadata> {
    if (localClipUris.length === 0) {
      throw new DomainError(
        'CLIP_NOT_FOUND',
        'Aucun clip local fourni pour la compilation.',
      );
    }
    if (outputStagingUri.trim().length === 0) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        'Destination staging manquante pour compileClips.',
      );
    }

    return this.nativeModule.compileClips({
      localClipUris,
      outputStagingUri,
      profile,
    });
  }
}
