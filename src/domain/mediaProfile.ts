import { DomainError } from './models.ts';

export type OrientationMode = 'portrait' | 'landscape';

export interface VideoProfile {
  readonly orientation: OrientationMode;
  readonly width: number;
  readonly height: number;
  readonly fps: 30;
  readonly videoCodec: 'h264';
  readonly pixelFormat: 'yuv420p';
  readonly audioCodec: 'aac';
  readonly audioSampleRate: 48000;
  readonly audioChannels: 2;
  readonly clipAudioBitrateKbps: 128;
  readonly compilationAudioBitrateKbps: 192;
  readonly durationMs: 1000;
  readonly photoZoomStart: 1.0;
  readonly photoZoomEnd: 1.12;
  readonly faststart: true;
}

export const PORTRAIT_VIDEO_PROFILE: VideoProfile = {
  orientation: 'portrait',
  width: 1080,
  height: 1920,
  fps: 30,
  videoCodec: 'h264',
  pixelFormat: 'yuv420p',
  audioCodec: 'aac',
  audioSampleRate: 48000,
  audioChannels: 2,
  clipAudioBitrateKbps: 128,
  compilationAudioBitrateKbps: 192,
  durationMs: 1000,
  photoZoomStart: 1.0,
  photoZoomEnd: 1.12,
  faststart: true,
};

export const LANDSCAPE_VIDEO_PROFILE: VideoProfile = {
  orientation: 'landscape',
  width: 1920,
  height: 1080,
  fps: 30,
  videoCodec: 'h264',
  pixelFormat: 'yuv420p',
  audioCodec: 'aac',
  audioSampleRate: 48000,
  audioChannels: 2,
  clipAudioBitrateKbps: 128,
  compilationAudioBitrateKbps: 192,
  durationMs: 1000,
  photoZoomStart: 1.0,
  photoZoomEnd: 1.12,
  faststart: true,
};

export function getVideoProfile(orientation: OrientationMode): VideoProfile {
  return orientation === 'landscape' ? LANDSCAPE_VIDEO_PROFILE : PORTRAIT_VIDEO_PROFILE;
}

export interface AspectCropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Calcule un rectangle de recadrage centré (aspect-fill) sur une source
 * afin d'éviter toute déformation lors du zoom/pan photo (iOS CoreImage & Android Media3).
 */
export function computeCenteredAspectFillCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
): AspectCropRect {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    !Number.isFinite(targetWidth) ||
    !Number.isFinite(targetHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      'Dimensions source/cible invalides pour le calcul aspect-fill.',
    );
  }

  const sourceRatio = sourceWidth / sourceHeight;
  const targetRatio = targetWidth / targetHeight;

  if (sourceRatio > targetRatio) {
    const croppedWidth = Math.round(sourceHeight * targetRatio);
    const x = Math.floor((sourceWidth - croppedWidth) / 2);
    return { x, y: 0, width: croppedWidth, height: Math.round(sourceHeight) };
  }

  const croppedHeight = Math.round(sourceWidth / targetRatio);
  const y = Math.floor((sourceHeight - croppedHeight) / 2);
  return { x: 0, y, width: Math.round(sourceWidth), height: croppedHeight };
}

/**
 * Calcule le facteur de zoom linéaire à une frame donnée (d'après la spec : 1.00 -> 1.12).
 */
export function computePhotoZoomFactor(
  frameIndex: number,
  profile: VideoProfile,
): number {
  const totalFrames = Math.max(1, Math.round((profile.durationMs / 1000) * profile.fps));
  const maxIndex = Math.max(1, totalFrames - 1);
  const clamped = Math.min(maxIndex, Math.max(0, frameIndex));
  const progress = clamped / maxIndex;
  return profile.photoZoomStart + (profile.photoZoomEnd - profile.photoZoomStart) * progress;
}
