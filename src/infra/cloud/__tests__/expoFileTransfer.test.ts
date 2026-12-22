import { describe, expect, it } from 'bun:test';

import {
  ExpoFileTransferAdapter,
  type ExpoFileSystemLike,
} from '../expoFileTransfer.ts';

describe('ExpoFileTransferAdapter', () => {
  it('convertit proprement bytes <-> base64 sans perte', async () => {
    const files = new Map<string, string>();
    const fs: ExpoFileSystemLike = {
      async readAsBase64Async(uri) {
        return files.get(uri) ?? '';
      },
      async writeAsBase64Async(uri, base64) {
        files.set(uri, base64);
      },
    };

    const adapter = new ExpoFileTransferAdapter(fs);
    const payload = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    await adapter.writeBytes('file:///staging/test.mp4', payload);

    const readBack = await adapter.readBytes('file:///staging/test.mp4');
    expect([...readBack]).toEqual([...payload]);
  });
});
