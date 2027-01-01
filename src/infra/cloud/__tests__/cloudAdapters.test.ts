import { describe, expect, it } from 'bun:test';

import { CloudApiError } from '../../../domain/models.ts';
import { InMemoryTokenStore } from '../../auth/secureTokenStore.ts';
import { GOOGLE_DRIVE_FILE_SCOPE, GoogleDriveAdapter } from '../googleDriveAdapter.ts';
import {
  BearerAuthHttpClient,
  type FileTransferPort,
  type HttpRequestInit,
  type HttpResponseLike,
} from '../httpClient.ts';
import { KDriveAdapter } from '../kdriveAdapter.ts';

function jsonResponse(status: number, payload: unknown): HttpResponseLike {
  const serialized = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return serialized;
    },
    async json() {
      return payload;
    },
    async arrayBuffer() {
      return new TextEncoder().encode(serialized).buffer;
    },
  };
}

function bytesResponse(status: number, bytes: Uint8Array): HttpResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return '';
    },
    async json() {
      return {};
    },
    async arrayBuffer() {
      return bytes.slice().buffer;
    },
  };
}

function makeMemoryFiles() {
  const store = new Map<string, Uint8Array>();
  const port: FileTransferPort = {
    async readBytes(uri) {
      return store.get(uri) ?? new Uint8Array([1, 2, 3, 4]);
    },
    async writeBytes(uri, bytes) {
      store.set(uri, bytes);
    },
  };
  return { port, store };
}

describe('BearerAuthHttpClient, KDriveAdapter & GoogleDriveAdapter', () => {
  it('tente un refresh unique sur 401 puis classe en auth_required si le token reste invalide', async () => {
    const tokenStore = new InMemoryTokenStore();
    await tokenStore.saveTokens('kdrive', {
      accessToken: 'expired-token',
      refreshToken: 'refresh-1',
      expiresAt: 0,
      scope: 'drive',
    });

    let calls = 0;
    const authHeaders: string[] = [];
    const client = new BearerAuthHttpClient({
      providerId: 'kdrive',
      tokenStore,
      fetchImpl: async (_url, init) => {
        calls += 1;
        authHeaders.push(init?.headers?.Authorization ?? '');
        if (calls === 1) {
          return jsonResponse(401, { error: 'expired-token invalid' });
        }
        return jsonResponse(200, { data: [] });
      },
      refreshTokens: async () => ({
        accessToken: 'fresh-token',
        refreshToken: 'refresh-2',
        expiresAt: 999999,
        scope: 'drive',
      }),
    });

    const response = await client.request('https://api.infomaniak.com/2/drive/123/files/1/files');
    expect(response.status).toBe(200);
    expect(calls).toBe(2);
    expect(authHeaders).toEqual(['Bearer expired-token', 'Bearer fresh-token']);

    const failingClient = new BearerAuthHttpClient({
      providerId: 'kdrive',
      tokenStore,
      fetchImpl: async () => jsonResponse(403, { message: 'forbidden fresh-token' }),
    });
    let caught: unknown = null;
    try {
      await failingClient.request('https://api.infomaniak.com/2/drive/123/files/1/files');
    } catch (error) {
      caught = error;
    }
    expect(caught instanceof CloudApiError).toBe(true);
    expect(CloudApiError.isAuthError(caught)).toBe(true);
    expect(String(caught)).not.toContain('fresh-token');
  });

  it('KDriveAdapter crée le dossier racine, filtre les clips, uploade (conflict=error) et télécharge', async () => {
    const tokenStore = new InMemoryTokenStore();
    await tokenStore.saveTokens('kdrive', {
      accessToken: 'kd-tok',
      refreshToken: null,
      expiresAt: null,
      scope: 'drive',
    });
    const { port, store } = makeMemoryFiles();
    const seenUrls: string[] = [];

    const http = new BearerAuthHttpClient({
      providerId: 'kdrive',
      tokenStore,
      fetchImpl: async (url, init?: HttpRequestInit) => {
        seenUrls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.endsWith('/files/77/files'))
          return jsonResponse(200, {
            data: [{ id: 14, name: '2026-12-20.mp4' }],
            has_more: true,
            cursor: 'next',
          });
        if (url.endsWith('/files/77/files?cursor=next'))
          return jsonResponse(200, { data: [{ id: 15, name: '2026-12-21.mp4' }], has_more: false });
        if (url.endsWith('/files/1/files')) {
          return jsonResponse(200, { data: [] });
        }
        if (url.endsWith('/files/1/directory')) {
          return jsonResponse(200, { data: { id: 99, name: '1SE-Souverain', type: 'dir' } });
        }
        if (url.endsWith('/files/99/files?page=2'))
          return jsonResponse(200, {
            page: 2,
            pages: 2,
            data: [{ id: 13, name: '2026-12-24.mp4', type: 'file', size: 12 }],
          });
        if (url.endsWith('/files/99/files')) {
          return jsonResponse(200, {
            page: 1,
            pages: 2,
            data: [
              { id: 10, name: '2026-12-22.mp4', type: 'file', size: 1024, sha256: 'kd-sha' },
              { id: 11, name: 'notes.txt', type: 'file', size: 12 },
            ],
          });
        }
        if (url.includes('/upload?')) {
          expect(url).toContain('conflict=error');
          return jsonResponse(200, {
            data: { id: 12, name: '2026-12-23.mp4', size: 4, sha256: 'up-sha' },
          });
        }
        if (url.endsWith('/files/10/download')) {
          return bytesResponse(200, new Uint8Array([9, 8, 7]));
        }
        return jsonResponse(404, {});
      },
    });

    const adapter = new KDriveAdapter(http, port, {
      baseUrl: 'https://api.infomaniak.com/2',
      driveId: '42',
    });

    const folderId = await adapter.ensureRootFolder('1SE-Souverain');
    expect(folderId).toBe('99');

    const clips = await adapter.listClips(folderId);
    expect(clips).toHaveLength(2);
    expect(clips[0]?.name).toBe('2026-12-22.mp4');
    expect(clips[0]?.sha256).toBe('kd-sha');

    const uploaded = await adapter.uploadClip(folderId, 'file:///local.mp4', '2026-12-23.mp4');
    expect(uploaded.fileId).toBe('12');

    await adapter.downloadClip('10', 'file:///staging/dl.mp4');
    expect([...(store.get('file:///staging/dl.mp4') ?? [])]).toEqual([9, 8, 7]);
    expect(seenUrls.length).toBe(6);
    adapter.setPersonalDrive('101');
    expect(await adapter.listClips('77')).toHaveLength(2);
    expect(seenUrls.at(-1)).toBe(
      'GET https://api.infomaniak.com/3/drive/101/files/77/files?cursor=next',
    );
  });

  it('GoogleDriveAdapter utilise le scope drive.file, liste en filtrant et uploade en multipart', async () => {
    expect(GOOGLE_DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');

    const tokenStore = new InMemoryTokenStore();
    await tokenStore.saveTokens('gdrive', {
      accessToken: 'gd-tok',
      refreshToken: null,
      expiresAt: null,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
    });
    const { port, store } = makeMemoryFiles();
    store.set('file:///local.mp4', new Uint8Array([10, 20, 30]));

    const http = new BearerAuthHttpClient({
      providerId: 'gdrive',
      tokenStore,
      fetchImpl: async (url, init?: HttpRequestInit) => {
        if (url.includes('/drive/v3/files?q=name')) {
          return jsonResponse(200, { files: [{ id: 'gd-folder', name: '1SE-Souverain' }] });
        }
        if (url.includes('pageToken=second')) {
          return jsonResponse(200, { files: [{ id: 'f4', name: '2026-12-24.mp4', size: '10' }] });
        }
        if (url.includes('in+parents')) {
          return jsonResponse(200, {
            nextPageToken: 'second',
            files: [
              { id: 'f1', name: '2026-12-22.mp4', size: '2048', sha256Checksum: 'gd-sha' },
              { id: 'f2', name: 'ignore.png', size: '100' },
            ],
          });
        }
        if (url.includes('uploadType=multipart')) {
          expect(init?.headers?.['Content-Type']).toContain('multipart/related');
          return jsonResponse(200, {
            id: 'f3',
            name: '2026-12-23.mp4',
            size: '3',
            sha256Checksum: 'gd-up-sha',
          });
        }
        if (url.includes('alt=media')) {
          return bytesResponse(200, new Uint8Array([5, 6]));
        }
        return jsonResponse(404, {});
      },
    });

    const adapter = new GoogleDriveAdapter(http, port);
    const folderId = await adapter.ensureRootFolder('1SE-Souverain');
    expect(folderId).toBe('gd-folder');

    const listed = await adapter.listClips(folderId);
    expect(listed).toHaveLength(2);
    expect(listed[1]?.fileId).toBe('f4');
    expect(listed[0]?.sha256).toBe('gd-sha');

    const uploaded = await adapter.uploadClip(folderId, 'file:///local.mp4', '2026-12-23.mp4');
    expect(uploaded.fileId).toBe('f3');

    await adapter.downloadClip('f1', 'file:///staging/gd.mp4');
    expect([...(store.get('file:///staging/gd.mp4') ?? [])]).toEqual([5, 6]);
  });
});
