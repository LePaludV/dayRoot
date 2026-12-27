import { parseClipFilename } from '../../domain/filename.ts';
import { CloudApiError, type RemoteClipFile } from '../../domain/models.ts';
import type { CloudStorageAdapter } from '../../domain/ports.ts';
import type { BearerAuthHttpClient, FileTransferPort } from './httpClient.ts';

/**
 * Configuration isolant les paramètres dépendant de la version exacte de l'API kDrive.
 *
 * Hypothèses NON VÉRIFIÉES (à confirmer avant mise en production contre la doc Infomaniak) :
 * - Base URL / version REST (`https://api.infomaniak.com/2/drive/{driveId}` vs `v3`).
 * - Présence éventuelle d'un champ checksum `sha256` dans le listing.
 * - Taille maximale d'upload direct avant bascule vers upload chunké (session).
 */
export interface KDriveApiConfig {
  readonly baseUrl: string;
  readonly driveId: string;
  /** ID du dossier parent racine kDrive (souvent `'1'` pour la racine du drive). */
  readonly rootParentId?: string | undefined;
}

interface KDriveFileDto {
  readonly id?: string | number;
  readonly name?: string;
  readonly type?: string;
  readonly size?: number;
  readonly path?: string;
  readonly last_modified_at?: number;
  readonly sha256?: string;
  readonly etag?: string;
}

function extractDataList(payload: unknown): KDriveFileDto[] {
  if (typeof payload === 'object' && payload !== null && 'data' in payload && Array.isArray(payload.data)) {
    return payload.data as KDriveFileDto[];
  }
  throw new CloudApiError('kdrive', 'transient', 'Liste kDrive incomplète.');
}

function extractDataObject(payload: unknown): KDriveFileDto | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const data = (payload as { data?: unknown }).data;
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    return data as KDriveFileDto;
  }
  return null;
}

export class KDriveAdapter implements CloudStorageAdapter {
  readonly id = 'kdrive' as const;
  private readonly http: BearerAuthHttpClient;
  private readonly files: FileTransferPort;
  private readonly apiPrefix: string;
  private readonly rootParentId: string;

  constructor(
    http: BearerAuthHttpClient,
    files: FileTransferPort,
    config: KDriveApiConfig,
  ) {
    this.http = http;
    this.files = files;
    const trimmedBase = config.baseUrl.replace(/\/+$/g, '');
    this.apiPrefix = `${trimmedBase}/drive/${encodeURIComponent(config.driveId)}`;
    this.rootParentId = config.rootParentId ?? '1';
  }

  async ensureRootFolder(folderName: string): Promise<string> {
    const listUrl = `${this.apiPrefix}/files/${encodeURIComponent(this.rootParentId)}/files`;
    const listResp = await this.http.request(listUrl, { method: 'GET' });
    const entries = extractDataList(await listResp.json());

    const existing = entries.find(
      (entry) => entry.type === 'dir' && entry.name === folderName && entry.id !== undefined,
    );
    if (existing?.id !== undefined) {
      return String(existing.id);
    }

    const createUrl = `${this.apiPrefix}/files/${encodeURIComponent(this.rootParentId)}/directory`;
    const createResp = await this.http.request(createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: folderName }),
    });
    const created = extractDataObject(await createResp.json());
    if (created?.id === undefined) {
      throw new CloudApiError(
        'kdrive',
        'permanent',
        `Réponse invalide lors de la création du dossier racine "${folderName}".`,
      );
    }
    return String(created.id);
  }

  async listClips(folderId: string): Promise<RemoteClipFile[]> {
    const url = `${this.apiPrefix}/files/${encodeURIComponent(folderId)}/files`;
    const resp = await this.http.request(url, { method: 'GET' });
    const entries = extractDataList(await resp.json());
    const clips: RemoteClipFile[] = [];

    for (const entry of entries) {
      if (entry.type === 'dir' || entry.name === undefined || entry.id === undefined) {
        continue;
      }
      const parsed = parseClipFilename(entry.name, { allowNonCanonicalVersion: true });
      if (parsed === null) {
        continue;
      }

      clips.push({
        fileId: String(entry.id),
        name: entry.name,
        dateIso: parsed.dateIso,
        versionNum: parsed.versionNum,
        sizeBytes: typeof entry.size === 'number' ? entry.size : 0,
        ...(typeof entry.sha256 === 'string' ? { sha256: entry.sha256 } : {}),
        ...(typeof entry.etag === 'string' ? { etag: entry.etag } : {}),
        ...(typeof entry.path === 'string' ? { path: entry.path } : {}),
        modifiedAt:
          typeof entry.last_modified_at === 'number'
            ? entry.last_modified_at * 1000
            : Date.now(),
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
        'kdrive',
        'permanent',
        `Nom de fichier clip non canonique refusé pour upload : "${targetName}".`,
      );
    }

    const bytes = await this.files.readBytes(localFileUri);
    const url = new URL(`${this.apiPrefix}/upload`);
    url.searchParams.set('directory_id', folderId);
    url.searchParams.set('file_name', targetName);
    url.searchParams.set('total_size', String(bytes.byteLength));
    // Ne jamais écraser silencieusement côté distant :
    url.searchParams.set('conflict', 'error');

    const resp = await this.http.request(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'video/mp4' },
      body: bytes,
    });
    const uploaded = extractDataObject(await resp.json());
    if (uploaded?.id === undefined) {
      throw new CloudApiError(
        'kdrive',
        'permanent',
        `Réponse invalide après upload kDrive de "${targetName}".`,
      );
    }

    return {
      fileId: String(uploaded.id),
      name: uploaded.name ?? targetName,
      dateIso: parsed.dateIso,
      versionNum: parsed.versionNum,
      sizeBytes: typeof uploaded.size === 'number' ? uploaded.size : bytes.byteLength,
      ...(typeof uploaded.sha256 === 'string' ? { sha256: uploaded.sha256 } : {}),
      ...(typeof uploaded.etag === 'string' ? { etag: uploaded.etag } : {}),
      ...(typeof uploaded.path === 'string' ? { path: uploaded.path } : {}),
      modifiedAt:
        typeof uploaded.last_modified_at === 'number'
          ? uploaded.last_modified_at * 1000
          : Date.now(),
    };
  }

  async downloadClip(fileId: string, destFileUri: string): Promise<void> {
    const url = `${this.apiPrefix}/files/${encodeURIComponent(fileId)}/download`;
    const resp = await this.http.request(url, { method: 'GET' });
    const bytes = new Uint8Array(await resp.arrayBuffer());
    await this.files.writeBytes(destFileUri, bytes);
  }
}
