import { parseClipFilename } from '../../domain/filename.ts';
import { CloudApiError, type RemoteClipFile } from '../../domain/models.ts';
import type { CloudStorageAdapter } from '../../domain/ports.ts';
import type { BearerAuthHttpClient, FileTransferPort } from './httpClient.ts';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface GoogleDriveApiConfig {
  readonly apiBaseUrl?: string | undefined;
  readonly uploadBaseUrl?: string | undefined;
}

interface GDriveFileDto {
  readonly id?: string;
  readonly name?: string;
  readonly size?: string | number;
  readonly sha256Checksum?: string;
  readonly md5Checksum?: string;
  readonly modifiedTime?: string;
}

function buildMultipartBody(
  boundary: string,
  metadata: Record<string, unknown>,
  contentBytes: Uint8Array,
): Uint8Array {
  const encoder = new TextEncoder();
  const headerPart = encoder.encode(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      'Content-Type: video/mp4\r\n\r\n',
  );
  const closingPart = encoder.encode(`\r\n--${boundary}--`);
  const combined = new Uint8Array(
    headerPart.byteLength + contentBytes.byteLength + closingPart.byteLength,
  );
  combined.set(headerPart, 0);
  combined.set(contentBytes, headerPart.byteLength);
  combined.set(closingPart, headerPart.byteLength + contentBytes.byteLength);
  return combined;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Adaptateur **Google Drive API v3** (fallback priorité 2).
 * Utilise le scope minimal validé : `https://www.googleapis.com/auth/drive.file`
 * (ne liste que les fichiers créés ou ouverts par la même application OAuth).
 */
export class GoogleDriveAdapter implements CloudStorageAdapter {
  readonly id = 'gdrive' as const;
  private readonly http: BearerAuthHttpClient;
  private readonly files: FileTransferPort;
  private readonly apiBaseUrl: string;
  private readonly uploadBaseUrl: string;

  constructor(
    http: BearerAuthHttpClient,
    files: FileTransferPort,
    config: GoogleDriveApiConfig = {},
  ) {
    this.http = http;
    this.files = files;
    this.apiBaseUrl = (config.apiBaseUrl ?? 'https://www.googleapis.com/drive/v3').replace(
      /\/+$/g,
      '',
    );
    this.uploadBaseUrl = (
      config.uploadBaseUrl ?? 'https://www.googleapis.com/upload/drive/v3'
    ).replace(/\/+$/g, '');
  }

  async ensureRootFolder(folderName: string): Promise<string> {
    const query = `name = '${escapeDriveQueryValue(folderName)}' and mimeType = '${GOOGLE_DRIVE_FOLDER_MIME}' and trashed = false`;
    const listUrl = new URL(`${this.apiBaseUrl}/files`);
    listUrl.searchParams.set('q', query);
    listUrl.searchParams.set('fields', 'files(id,name)');
    listUrl.searchParams.set('pageSize', '10');

    const listResp = await this.http.request(listUrl.toString(), { method: 'GET' });
    const listJson = (await listResp.json()) as { files?: GDriveFileDto[] };
    const existing = listJson.files?.find((file) => file.name === folderName && file.id !== undefined);
    if (existing?.id !== undefined) {
      return existing.id;
    }

    const createResp = await this.http.request(`${this.apiBaseUrl}/files?fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: GOOGLE_DRIVE_FOLDER_MIME,
      }),
    });
    const created = (await createResp.json()) as GDriveFileDto;
    if (created.id === undefined) {
      throw new CloudApiError(
        'gdrive',
        'permanent',
        `Réponse invalide lors de la création du dossier Drive "${folderName}".`,
      );
    }
    return created.id;
  }

  async listClips(folderId: string): Promise<RemoteClipFile[]> {
    const query = `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
    const url = new URL(`${this.apiBaseUrl}/files`);
    url.searchParams.set('q', query);
    url.searchParams.set(
      'fields',
      'nextPageToken,files(id,name,size,sha256Checksum,md5Checksum,modifiedTime)',
    );
    url.searchParams.set('pageSize', '1000');

    const files: GDriveFileDto[] = [];
    const pages = new Set<string>();
    while (true) {
      const resp = await this.http.request(url.toString(), { method: 'GET' });
      const page = (await resp.json()) as { files?: GDriveFileDto[]; nextPageToken?: string };
      if (!Array.isArray(page.files)) throw new Error('Liste Google Drive incomplète.');
      files.push(...page.files);
      if (!page.nextPageToken) break;
      if (pages.has(page.nextPageToken)) throw new Error('Page Google Drive répétée.');
      pages.add(page.nextPageToken);
      url.searchParams.set('pageToken', page.nextPageToken);
    }
    const clips: RemoteClipFile[] = [];
    for (const file of files) {
      if (file.id === undefined || file.name === undefined) {
        continue;
      }
      const parsed = parseClipFilename(file.name, { allowNonCanonicalVersion: true });
      if (parsed === null) {
        continue;
      }

      const sizeBytes =
        typeof file.size === 'number'
          ? file.size
          : typeof file.size === 'string'
            ? Number(file.size) || 0
            : 0;
      const modifiedAt =
        typeof file.modifiedTime === 'string'
          ? Date.parse(file.modifiedTime) || Date.now()
          : Date.now();

      clips.push({
        fileId: file.id,
        name: file.name,
        dateIso: parsed.dateIso,
        versionNum: parsed.versionNum,
        sizeBytes,
        ...(typeof file.sha256Checksum === 'string' ? { sha256: file.sha256Checksum } : {}),
        ...(typeof file.md5Checksum === 'string' ? { etag: file.md5Checksum } : {}),
        modifiedAt,
      });
    }

    return clips;
  }

  async uploadClip(
    folderId: string,
    localFileUri: string,
    targetName: string,
  ): Promise<RemoteClipFile> {
    const parsed = parseClipFilename(targetName);
    if (parsed === null) {
      throw new CloudApiError(
        'gdrive',
        'permanent',
        `Nom de fichier clip non canonique refusé pour Google Drive : "${targetName}".`,
      );
    }

    const bytes = await this.files.readBytes(localFileUri);
    const boundary = `dayroot_${Date.now().toString(16)}`;
    const body = buildMultipartBody(
      boundary,
      { name: targetName, parents: [folderId], mimeType: 'video/mp4' },
      bytes,
    );

    const url = `${this.uploadBaseUrl}/files?uploadType=multipart&fields=id,name,size,sha256Checksum,md5Checksum,modifiedTime`;
    const resp = await this.http.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    const uploaded = (await resp.json()) as GDriveFileDto;
    if (uploaded.id === undefined) {
      throw new CloudApiError(
        'gdrive',
        'permanent',
        `Réponse invalide après upload Google Drive de "${targetName}".`,
      );
    }

    const sizeBytes =
      typeof uploaded.size === 'number'
        ? uploaded.size
        : typeof uploaded.size === 'string'
          ? Number(uploaded.size) || bytes.byteLength
          : bytes.byteLength;

    return {
      fileId: uploaded.id,
      name: uploaded.name ?? targetName,
      dateIso: parsed.dateIso,
      versionNum: parsed.versionNum,
      sizeBytes,
      ...(typeof uploaded.sha256Checksum === 'string'
        ? { sha256: uploaded.sha256Checksum }
        : {}),
      ...(typeof uploaded.md5Checksum === 'string' ? { etag: uploaded.md5Checksum } : {}),
      modifiedAt:
        typeof uploaded.modifiedTime === 'string'
          ? Date.parse(uploaded.modifiedTime) || Date.now()
          : Date.now(),
    };
  }

  async downloadClip(fileId: string, destFileUri: string): Promise<void> {
    const url = `${this.apiBaseUrl}/files/${encodeURIComponent(fileId)}?alt=media`;
    const resp = await this.http.request(url, { method: 'GET' });
    const bytes = new Uint8Array(await resp.arrayBuffer());
    await this.files.writeBytes(destFileUri, bytes);
  }
}
