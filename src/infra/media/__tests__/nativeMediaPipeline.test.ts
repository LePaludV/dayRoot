import { describe, expect, it } from 'bun:test';

import { getVideoProfile } from '../../../domain/mediaProfile.ts';
import type { ClipMediaMetadata } from '../../../domain/models.ts';
import {
  NativeMediaPipeline,
  type CompileClipsNativeRequest,
  type DayRootMediaNativeModule,
  type PhotoToClipNativeRequest,
  type TrimVideoNativeRequest,
} from '../nativeMediaBridge.ts';

function makeMockNativeModule(backend: 'avfoundation' | 'media3') {
  const calls: {
    trim?: TrimVideoNativeRequest;
    photo?: PhotoToClipNativeRequest;
    compile?: CompileClipsNativeRequest;
  } = {};

  const okMeta: ClipMediaMetadata = {
    sha256: 'native-sha',
    sizeBytes: 512_000,
    durationMs: 1000,
    width: 1080,
    height: 1920,
    hasAudio: true,
  };

  const module: DayRootMediaNativeModule = {
    backend,
    async trimVideo1s(request) {
      calls.trim = request;
      return okMeta;
    },
    async photoToClip1s(request) {
      calls.photo = request;
      return okMeta;
    },
    async compileClips(request) {
      calls.compile = request;
      return { ...okMeta, durationMs: request.localClipUris.length * 1000 };
    },
  };

  return { module, calls };
}

describe('NativeMediaPipeline (AVFoundation / Media3)', () => {
  it('transmet les invariants audio et aspect-fill vers AVFoundation', async () => {
    const { module, calls } = makeMockNativeModule('avfoundation');
    const pipeline = new NativeMediaPipeline(module);
    const portrait = getVideoProfile('portrait');

    expect(pipeline.backend).toBe('avfoundation');

    await pipeline.trimVideo1s('file:///in.mov', 2.0, 'file:///staging/out.mp4', portrait);
    expect(calls.trim?.ensureAudioTrack).toBe(true);
    expect(calls.trim?.startSec).toBe(2.0);

    await pipeline.photoToClip1s('file:///photo.jpg', 'file:///staging/photo.mp4', portrait);
    expect(calls.photo?.aspectMode).toBe('fill_crop_center');
    expect(calls.photo?.ensureSilentAudioTrack).toBe(true);
  });

  it('demande à Media3 une seconde à 48 kHz au point choisi', async () => {
    const { module, calls } = makeMockNativeModule('media3');
    await new NativeMediaPipeline(module).trimVideo1s(
      'file:///camera.3gp',
      1.5,
      'file:///staging/clip.mp4',
      getVideoProfile('portrait'),
    );
    expect(calls.trim).toMatchObject({
      startSec: 1.5,
      ensureAudioTrack: true,
      profile: { durationMs: 1000, audioSampleRate: 48000 },
    });
  });

  it('rejette les entrées invalides avant d’appeler Media3', async () => {
    const { module } = makeMockNativeModule('media3');
    const pipeline = new NativeMediaPipeline(module);
    const landscape = getVideoProfile('landscape');

    await expect(
      pipeline.trimVideo1s('file:///in.mp4', -1, 'file:///staging/out.mp4', landscape),
    ).rejects.toThrow();

    await expect(pipeline.compileClips([], 'file:///staging/out.mp4', landscape)).rejects.toThrow();
  });
});
