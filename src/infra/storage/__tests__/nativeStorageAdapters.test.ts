import { describe, expect, it } from 'bun:test';

import {
  NativeScopedStorageAdapter,
  type DayRootStorageNativeModule,
} from '../nativeBridge.ts';

describe('NativeScopedStorageAdapter (iOS bookmark / Android SAF)', () => {
  it('ouvre et ferme systématiquement le security-scoped resource même en cas d’erreur', async () => {
    const events: string[] = [];
    const nativeModule: DayRootStorageNativeModule = {
      async getStagingDir() {
        return '/caches/staging';
      },
      async hasPersistentAccess() {
        return true;
      },
      async beginScopedAccess() {
        events.push('begin');
        return 'tok-1';
      },
      async endScopedAccess(token) {
        events.push(`end:${token}`);
      },
      async listClipFiles() {
        throw new Error('boom');
      },
      async existsInRoot() {
        return false;
      },
      async probeFile() {
        return {
          sha256: 'sha',
          sizeBytes: 100,
          durationMs: 1000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        };
      },
      async commitFileAtomically() {
        return '/root/2026-12-22.mp4';
      },
      async removeStagingFile() {},
      async deleteClipFile() {},
    };

    const adapter = new NativeScopedStorageAdapter('ios-bookmark', 'b64-bookmark', nativeModule);
    await expect(adapter.listClipFiles()).rejects.toThrow('boom');
    expect(events).toEqual(['begin', 'end:tok-1']);
  });

  it('refuse un commit atomique si la cible existe déjà et exige content:// pour Android SAF', async () => {
    const nativeModule: DayRootStorageNativeModule = {
      async getStagingDir() {
        return '/cache/staging';
      },
      async hasPersistentAccess() {
        return true;
      },
      async beginScopedAccess() {
        return 'saf-tok';
      },
      async endScopedAccess() {},
      async listClipFiles() {
        return [];
      },
      async existsInRoot() {
        return true;
      },
      async probeFile() {
        return {
          sha256: 'sha',
          sizeBytes: 100,
          durationMs: 1000,
          width: 1080,
          height: 1920,
          hasAudio: true,
        };
      },
      async commitFileAtomically() {
        throw new Error('ne doit pas être appelé');
      },
      async removeStagingFile() {},
      async deleteClipFile() {},
    };

    const invalidSaf = new NativeScopedStorageAdapter('android-saf', '/not-saf', nativeModule);
    expect(await invalidSaf.hasPersistentRootAccess()).toBe(false);

    const validSaf = new NativeScopedStorageAdapter(
      'android-saf',
      'content://com.android.externalstorage.documents/tree/primary%3A1SE',
      nativeModule,
    );
    expect(await validSaf.hasPersistentRootAccess()).toBe(true);
    await expect(
      validSaf.commitFileAtomically('/cache/staging/a.mp4', '2026-12-22.mp4'),
    ).rejects.toThrow();
  });
});
