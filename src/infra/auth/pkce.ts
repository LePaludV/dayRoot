export interface PkceCrypto {
  getRandomValues(bytes: Uint8Array<ArrayBuffer>): void;
  sha256(bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
}

const webCrypto: PkceCrypto = {
  getRandomValues: (bytes) => crypto.getRandomValues(bytes),
  sha256: (bytes) => crypto.subtle.digest('SHA-256', bytes),
};

export interface PkcePair {
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly codeChallengeMethod: 'S256';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Génère une paire PKCE RFC 7636 (`S256`) sans aucune dépendance externe.
 * Compatible Bun 1.5, navigateurs et runtimes React Native/Expo équipés de Web Crypto.
 */
export async function generatePkcePair(byteLength = 32, source = webCrypto): Promise<PkcePair> {
  const safeLength = Math.min(96, Math.max(32, Math.floor(byteLength)));
  const randomBytes = new Uint8Array(safeLength);
  source.getRandomValues(randomBytes);

  const codeVerifier = bytesToBase64Url(randomBytes);
  const encodedVerifier = new TextEncoder().encode(codeVerifier);
  const digest = await source.sha256(encodedVerifier);
  const codeChallenge = bytesToBase64Url(new Uint8Array(digest));

  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

export function generateOAuthState(byteLength = 16, source = webCrypto): string {
  const safeLength = Math.min(64, Math.max(16, Math.floor(byteLength)));
  const randomBytes = new Uint8Array(safeLength);
  source.getRandomValues(randomBytes);
  return bytesToBase64Url(randomBytes);
}

export interface AuthorizationUrlParams {
  readonly authorizationEndpoint: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scopes: readonly string[];
  readonly state: string;
  readonly codeChallenge: string;
}

export function buildAuthorizationUrl(params: AuthorizationUrlParams): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scopes.join(' '));
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}
