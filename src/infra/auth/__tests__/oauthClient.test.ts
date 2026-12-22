import { describe, expect, it } from 'bun:test';

import { CloudApiError } from '../../../domain/models.ts';
import type { HttpResponseLike } from '../../cloud/httpClient.ts';
import {
  createGoogleDriveOAuthConfig,
  OAuthTokenClient,
} from '../oauthClient.ts';
import { InMemoryTokenStore } from '../secureTokenStore.ts';

function jsonResponse(status: number, payload: unknown): HttpResponseLike {
  const text = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => payload,
    arrayBuffer: async () => new ArrayBuffer(0),
  };
}

describe('OAuthTokenClient', () => {
  it('échange un code PKCE contre des tokens et les stocke dans TokenStore', async () => {
    const tokenStore = new InMemoryTokenStore();
    let sentBody = '';
    const client = new OAuthTokenClient(
      createGoogleDriveOAuthConfig('client-ios'),
      tokenStore,
      async (_url, init) => {
        sentBody = typeof init?.body === 'string' ? init.body : '';
        return jsonResponse(200, {
          access_token: 'acc-1',
          refresh_token: 'ref-1',
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/drive.file',
        });
      },
      () => 1_000_000,
    );

    const bundle = await client.exchangeAuthorizationCode({
      code: 'auth-code-99',
      codeVerifier: 'verifier-secret-xyz',
    });

    expect(sentBody).toContain('grant_type=authorization_code');
    expect(sentBody).toContain('code_verifier=verifier-secret-xyz');
    expect(bundle.accessToken).toBe('acc-1');
    expect(bundle.expiresAt).toBe(4_600_000);
    expect((await tokenStore.getTokens('gdrive'))?.refreshToken).toBe('ref-1');
  });

  it('rafraîchit un token et supprime les credentials si le refresh renvoie 400/401', async () => {
    const tokenStore = new InMemoryTokenStore();
    const okClient = new OAuthTokenClient(
      createGoogleDriveOAuthConfig('client-ios'),
      tokenStore,
      async () =>
        jsonResponse(200, {
          access_token: 'acc-2',
          expires_in: 1800,
        }),
      () => 2_000,
    );

    const refreshed = await okClient.refreshTokens({
      accessToken: 'acc-old',
      refreshToken: 'ref-keep',
      expiresAt: 1_000,
      scope: 'https://www.googleapis.com/auth/drive.file',
    });
    expect(refreshed?.accessToken).toBe('acc-2');
    expect(refreshed?.refreshToken).toBe('ref-keep');

    const revokedClient = new OAuthTokenClient(
      createGoogleDriveOAuthConfig('client-ios'),
      tokenStore,
      async () => jsonResponse(400, { error: 'invalid_grant ref-keep' }),
    );
    const cleared = await revokedClient.refreshTokens({
      accessToken: 'acc-2',
      refreshToken: 'ref-keep',
      expiresAt: 1_000,
      scope: null,
    });
    expect(cleared).toBeNull();
    expect(await tokenStore.getTokens('gdrive')).toBeNull();
  });

  it('masque le code_verifier si le serveur renvoie une erreur', async () => {
    const tokenStore = new InMemoryTokenStore();
    const client = new OAuthTokenClient(
      createGoogleDriveOAuthConfig('client-ios'),
      tokenStore,
      async () => jsonResponse(401, { error: 'bad verifier-secret-value' }),
    );

    let caught: unknown = null;
    try {
      await client.exchangeAuthorizationCode({
        code: 'c',
        codeVerifier: 'verifier-secret-value',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught instanceof CloudApiError).toBe(true);
    expect(String(caught)).not.toContain('verifier-secret-value');
  });
});
