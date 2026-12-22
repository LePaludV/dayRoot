import { describe, expect, it } from 'bun:test';

import {
  buildAuthorizationUrl,
  generateOAuthState,
  generatePkcePair,
} from '../pkce.ts';
import {
  KeychainTokenStore,
  redactSecret,
  type SecureKeyValueStoreLike,
} from '../secureTokenStore.ts';

function makeMockSecureStore() {
  const map = new Map<string, string>();
  const store: SecureKeyValueStoreLike = {
    async getItemAsync(key) {
      return map.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      map.set(key, value);
    },
    async deleteItemAsync(key) {
      map.delete(key);
    },
  };
  return { store, map };
}

describe('OAuth PKCE & KeychainTokenStore', () => {
  it('génère une paire PKCE S256 valide et une URL d’autorisation complète', async () => {
    const pair = await generatePkcePair(32);
    expect(pair.codeChallengeMethod).toBe('S256');
    expect(pair.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(pair.codeChallenge.length).toBeGreaterThanOrEqual(43);
    expect(pair.codeChallenge).not.toBe(pair.codeVerifier);

    const state = generateOAuthState();
    const url = new URL(
      buildAuthorizationUrl({
        authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
        clientId: 'client-id-123',
        redirectUri: 'dayroot://oauth',
        scopes: ['https://www.googleapis.com/auth/drive.file'],
        state,
        codeChallenge: pair.codeChallenge,
      }),
    );

    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe(pair.codeChallenge);
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');
  });

  it('stocke et supprime les tokens via SecureStore et masque les secrets dans les logs', async () => {
    const { store, map } = makeMockSecureStore();
    const tokenStore = new KeychainTokenStore(store);

    await tokenStore.saveTokens('kdrive', {
      accessToken: 'super-secret-token-xyz',
      refreshToken: 'refresh-secret-abc',
      expiresAt: 999999,
      scope: 'drive',
    });

    expect(map.has('dayroot.oauth.v1.kdrive')).toBe(true);
    const loaded = await tokenStore.getTokens('kdrive');
    expect(loaded?.accessToken).toBe('super-secret-token-xyz');
    expect(loaded?.refreshToken).toBe('refresh-secret-abc');

    expect(
      redactSecret('Erreur HTTP avec super-secret-token-xyz', 'super-secret-token-xyz'),
    ).toBe('Erreur HTTP avec [REDACTED]');

    await tokenStore.clearTokens('kdrive');
    expect(await tokenStore.getTokens('kdrive')).toBeNull();
  });
});
