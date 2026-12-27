import { expect, it } from 'bun:test';
import { authorize } from '../authorize.ts';
import { createGoogleDriveOAuthConfig } from '../oauthClient.ts';

const config = createGoogleDriveOAuthConfig('example');
const nativeCrypto = {
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes),
  sha256: (bytes: Uint8Array<ArrayBuffer>) => crypto.subtle.digest('SHA-256', bytes),
};

it('valide le retour du navigateur et échange le code avec le vérificateur PKCE', async () => {
  let challenge = '';
  const connected = await authorize(
    config,
    {
      exchangeAuthorizationCode: async ({ code, codeVerifier }) => {
        expect(code).toBe('example-code');
        const digest = await nativeCrypto.sha256(new TextEncoder().encode(codeVerifier));
        expect(Buffer.from(digest).toString('base64url')).toBe(challenge);
        return { accessToken: 'example', refreshToken: null, expiresAt: null, scope: null };
      },
    },
    {
      crypto: nativeCrypto,
      open: async (url, redirect) => {
        const params = new URL(url).searchParams;
        challenge = params.get('code_challenge') ?? '';
        return `${redirect}?code=example-code&state=${params.get('state')}`;
      },
    },
  );
  expect(connected).toBe(true);
});

it('ignore une annulation et refuse un état ou une destination de retour incorrects', async () => {
  let called = false;
  const client = {
    exchangeAuthorizationCode: async () => {
      called = true;
      throw new Error('Échange inattendu');
    },
  };
  expect(await authorize(config, client, { crypto: nativeCrypto, open: async () => null })).toBe(
    false,
  );
  for (const invalid of ['state', 'redirect']) {
    await expect(
      authorize(config, client, {
        crypto: nativeCrypto,
        open: async (url, redirect) => {
          const state = new URL(url).searchParams.get('state');
          return invalid === 'state'
            ? `${redirect}?code=test&state=wrong`
            : `${redirect}/other?code=test&state=${state}`;
        },
      }),
    ).rejects.toThrow('Retour de connexion invalide');
  }
  expect(called).toBe(false);
});
