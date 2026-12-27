import type { OAuthProviderEndpointConfig, OAuthTokenClient } from './oauthClient.ts';
import {
  buildAuthorizationUrl,
  generateOAuthState,
  generatePkcePair,
  type PkceCrypto,
} from './pkce.ts';

export interface OAuthBrowser {
  open(url: string, redirectUri: string): Promise<string | null>;
  crypto: PkceCrypto;
}

export async function authorize(
  config: OAuthProviderEndpointConfig,
  client: Pick<OAuthTokenClient, 'exchangeAuthorizationCode'>,
  browser: OAuthBrowser,
): Promise<boolean> {
  if (!config.clientId.trim()) {
    throw new Error(
      `Configuration manquante pour EXPO_PUBLIC_${config.providerId.toUpperCase()}_CLIENT_ID.`,
    );
  }
  const state = generateOAuthState(32, browser.crypto);
  const pair = await generatePkcePair(32, browser.crypto);
  const url = new URL(
    buildAuthorizationUrl({ ...config, state, codeChallenge: pair.codeChallenge }),
  );
  if (config.providerId === 'gdrive') url.searchParams.set('access_type', 'offline');
  const result = await browser.open(url.toString(), config.redirectUri);
  if (result === null) return false;

  const callback = new URL(result);
  const params = callback.searchParams;
  if (
    result.split('?')[0] !== config.redirectUri ||
    callback.hash ||
    params.getAll('state').length !== 1 ||
    params.get('state') !== state
  ) {
    throw new Error('Retour de connexion invalide. Réessaie depuis le journal.');
  }
  const code = params.get('code');
  if (params.has('error') || !code || params.getAll('code').length !== 1) {
    throw new Error('Autorisation refusée ou incomplète.');
  }
  await client.exchangeAuthorizationCode({ code, codeVerifier: pair.codeVerifier });
  return true;
}
