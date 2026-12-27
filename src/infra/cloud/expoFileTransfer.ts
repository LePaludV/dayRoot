import type { FileTransferPort } from './httpClient.ts';

// Les modules natifs renvoient des chemins absolus ou des URI SAF déjà encodées.
export function toExpoUri(path: string): string {
  if (!path.startsWith('/')) return path;
  return `file://${path.split('/').map(encodeURIComponent).join('/')}`;
}

export class ExpoFileTransferAdapter implements FileTransferPort {
  constructor(private readonly files: FileTransferPort) {}

  readBytes(fileUri: string): Promise<Uint8Array> {
    return this.files.readBytes(toExpoUri(fileUri));
  }

  writeBytes(destFileUri: string, bytes: Uint8Array): Promise<void> {
    return this.files.writeBytes(toExpoUri(destFileUri), bytes);
  }
}
