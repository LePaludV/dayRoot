import { expect, it } from 'bun:test';
import { googleToken, validateKDrive } from '../mobileDrive.ts';
import type { HttpFetchLike } from '../../cloud/httpClient.ts';

it('vérifie le disque chez Infomaniak avant enregistrement', async () => {
  const request: HttpFetchLike = async (url, init) => {
    expect(url).toBe('https://api.infomaniak.com/3/drive/42/files/1/files');
    expect(init?.headers?.Authorization).toBe('Bearer test');
    return Response.json({ data: [] });
  };
  await validateKDrive('42', 'test', request);
  await expect(validateKDrive('../', 'test', request)).rejects.toThrow('numéro');
  await expect(
    validateKDrive('42', 'test', async () => new Response(null, { status: 401 })),
  ).rejects.toThrow('expiré');
  await expect(
    validateKDrive('42', 'test', async () => Response.json({ error: true })),
  ).rejects.toThrow('impossible');
});
it('respecte l’annulation Google et renouvelle le jeton sans clé applicative', async () => {
  expect(await googleToken(async () => null, null)).toBeNull();
  const token = await googleToken(async (old) => (old === 'ancien' ? 'nouveau' : null), 'ancien');
  expect(token?.accessToken).toBe('nouveau');
  expect(token?.scope).toBe('https://www.googleapis.com/auth/drive.file');
});
