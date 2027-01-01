import type { TokenBundle } from '../../domain/ports.ts';
import type { HttpFetchLike } from '../cloud/httpClient.ts';

export const kDriveBase = 'https://api.infomaniak.com/3';

export async function validateKDrive(id: string, token: string, request: HttpFetchLike) {
  if (!/^[1-9]\d*$/.test(id) || !token || /\s/.test(token))
    throw Error('Indique le numéro du kDrive et un jeton API Infomaniak valide.');
  const result = await request(`${kDriveBase}/drive/${id}/files/1/files`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (result.status === 401) throw Error('Jeton Infomaniak invalide ou expiré.');
  if (result.status === 403 || result.status === 404)
    throw Error('Vérifie le numéro du kDrive et les droits du jeton sur ce disque.');
  if (!result.ok || !Array.isArray(((await result.json()) as { data?: unknown })?.data))
    throw Error(`Lecture du kDrive impossible (HTTP ${result.status}).`);
}

export async function googleToken(
  authorize: (expired: string | null) => Promise<string | null>,
  expired: string | null,
): Promise<TokenBundle | null> {
  const accessToken = await authorize(expired);
  return accessToken
    ? {
        accessToken,
        refreshToken: null,
        expiresAt: null,
        scope: 'https://www.googleapis.com/auth/drive.file',
      }
    : null;
}
