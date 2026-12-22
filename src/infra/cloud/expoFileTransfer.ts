import type { FileTransferPort } from './httpClient.ts';

/**
 * Sous-ensemble typé de `expo-file-system` pour lire/écrire les fichiers binaires
 * dans le répertoire `staging` sans couplage dur dans les tests unitaires Bun.
 */
export interface ExpoFileSystemLike {
  readAsBase64Async(fileUri: string): Promise<string>;
  writeAsBase64Async(destFileUri: string, base64: string): Promise<void>;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    for (const byte of chunk) {
      binary += String.fromCharCode(byte);
    }
  }
  return btoa(binary);
}

export class ExpoFileTransferAdapter implements FileTransferPort {
  private readonly fs: ExpoFileSystemLike;

  constructor(fs: ExpoFileSystemLike) {
    this.fs = fs;
  }

  async readBytes(fileUri: string): Promise<Uint8Array> {
    const base64 = await this.fs.readAsBase64Async(fileUri);
    return base64ToBytes(base64);
  }

  async writeBytes(destFileUri: string, bytes: Uint8Array): Promise<void> {
    const base64 = bytesToBase64(bytes);
    await this.fs.writeAsBase64Async(destFileUri, base64);
  }
}
