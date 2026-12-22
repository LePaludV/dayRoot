import { describe, expect, it } from 'bun:test';

import {
  computeCenteredAspectFillCrop,
  computePhotoZoomFactor,
  getVideoProfile,
} from '../mediaProfile.ts';

describe('mediaProfile (orientation paramétrable & aspect-fill)', () => {
  it('retourne les profils normalisés portrait et paysage', () => {
    const portrait = getVideoProfile('portrait');
    expect(portrait).toMatchObject({
      orientation: 'portrait',
      width: 1080,
      height: 1920,
      fps: 30,
      videoCodec: 'h264',
      pixelFormat: 'yuv420p',
      audioCodec: 'aac',
      audioSampleRate: 48000,
      audioChannels: 2,
      faststart: true,
    });

    const landscape = getVideoProfile('landscape');
    expect(landscape).toMatchObject({
      orientation: 'landscape',
      width: 1920,
      height: 1080,
      fps: 30,
    });
  });

  it('calcule un recadrage aspect-fill centré sans déformation', () => {
    // Photo paysage 4000×3000 vers cible portrait 1080×1920
    const cropToPortrait = computeCenteredAspectFillCrop(4000, 3000, 1080, 1920);
    expect(cropToPortrait.height).toBe(3000);
    expect(cropToPortrait.width).toBe(1688);
    expect(cropToPortrait.x).toBe(1156);
    expect(cropToPortrait.y).toBe(0);

    // Photo portrait 3000×4000 vers cible paysage 1920×1080
    const cropToLandscape = computeCenteredAspectFillCrop(3000, 4000, 1920, 1080);
    expect(cropToLandscape.width).toBe(3000);
    expect(cropToLandscape.height).toBe(1688);
    expect(cropToLandscape.x).toBe(0);
    expect(cropToLandscape.y).toBe(1156);
  });

  it('rejette des dimensions invalides', () => {
    expect(() => computeCenteredAspectFillCrop(0, 100, 1080, 1920)).toThrow();
    expect(() => computeCenteredAspectFillCrop(100, -10, 1080, 1920)).toThrow();
  });

  it('calcule le zoom linéaire photo de 1.00 à 1.12 sur 30 frames', () => {
    const profile = getVideoProfile('portrait');
    expect(computePhotoZoomFactor(0, profile)).toBeCloseTo(1.0, 5);
    expect(computePhotoZoomFactor(29, profile)).toBeCloseTo(1.12, 5);
    expect(computePhotoZoomFactor(14, profile)).toBeGreaterThan(1.05);
    expect(computePhotoZoomFactor(14, profile)).toBeLessThan(1.07);
    expect(computePhotoZoomFactor(999, profile)).toBeCloseTo(1.12, 5);
  });
});
