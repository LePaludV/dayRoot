import { expect, it } from 'bun:test';
import { ExpoFileTransferAdapter, toExpoUri } from '../expoFileTransfer.ts';

it('convertit les chemins natifs et conserve les octets et les URI SAF', async () => {
  const files = new Map<string, Uint8Array>();
  const adapter = new ExpoFileTransferAdapter({
    readBytes: async (uri) => files.get(uri) ?? new Uint8Array(),
    writeBytes: async (uri, bytes) => {
      files.set(uri, bytes);
    },
  });
  const payload = new Uint8Array([0, 1, 127, 128, 254, 255]);
  await adapter.writeBytes('/staging/été #1.mp4', payload);
  expect(await adapter.readBytes('file:///staging/%C3%A9t%C3%A9%20%231.mp4')).toEqual(payload);
  const saf = 'content://documents/tree/a%2Fb/document/a%2Fb%2Fc';
  expect(toExpoUri(saf)).toBe(saf);
});
