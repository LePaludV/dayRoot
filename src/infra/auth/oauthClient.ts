import { CloudApiError, type CloudProviderId } from '../../domain/models.ts';
import type { TokenBundle, TokenStore } from '../../domain/ports.ts';
import type { HttpFetchLike, HttpResponseLike } from '../cloud/httpClient.ts';
import { redactSecret } from './secureTokenStore.ts';

export interface OAuthProviderEndpointConfig {
  readonly providerId: CloudProviderId;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly scopes: readonly string[];
}

interface OAuthTokenResponseDto {
  readonly access_token?: unknown;
  readonly refresh_token?: unknown;
  readonly expires_in?: unknown;
  readonly scope?: unknown;
  readonly error?: unknown;
  readonly error_description?: unknown;
}

export interface ExchangeCodeParams {
  readonly code: string;
  readonly codeVerifier: string;
}

export class OAuthTokenClient {
  private readonly config: OAuthProviderEndpointConfig;
  private readonly fetchImpl: HttpFetchLike;
  private readonly tokenStore: TokenStore;
  private readonly now: () => number;

  constructor(
    config: OAuthProviderEndpointConfig,
    tokenStore: TokenStore,
    fetchImpl: HttpFetchLike,
    now: () => number = () => Date.now(),
  ) {
    this.config = config;
    this.tokenStore = tokenStore;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }

  async exchangeAuthorizationCode(params: ExchangeCodeParams): Promise<TokenBundle> {
    if (params.code.trim().length === 0 || params.codeVerifier.trim().length === 0) {
      throw new CloudApiError(
        this.config.providerId,
        'auth_required',
        'Code OAuth ou code_verifier PKCE manquant.',
        400,
      );
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      code: params.code,
      code_verifier: params.codeVerifier,
    });

    const bundle = await this.requestTokenEndpoint(body, null, params.codeVerifier);
    await this.tokenStore.saveTokens(this.config.providerId, bundle);
    return bundle;
  }

  async refreshTokens(currentTokens: TokenBundle): Promise<TokenBundle | null> {
    if (currentTokens.refreshToken === null || currentTokens.refreshToken.length === 0) {
      return null;
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: this.config.clientId,
      refresh_token: currentTokens.refreshToken,
    });

    try {
      const bundle = await this.requestTokenEndpoint(
        body,
        currentTokens.refreshToken,
        currentTokens.accessToken,
      );
      await this.tokenStore.saveTokens(this.config.providerId, bundle);
      return bundle;
    } catch (error) {
      if (CloudApiError.isAuthError(error)) {
        await this.tokenStore.clearTokens(this.config.providerId);
        return null;
      }
      throw error;
    }
  }

  private async requestTokenEndpoint(
    formBody: URLSearchParams,
    fallbackRefreshToken: string | null,
    secretToRedact: string,
  ): Promise<TokenBundle> {
    let response: HttpResponseLike;
    try {
      response = await this.fetchImpl(this.config.tokenEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody.toString(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CloudApiError(
        this.config.providerId,
        'transient',
        `Erreur réseau OAuth (${this.config.providerId}) : ${redactSecret(message, secretToRedact)}`,
      );
    }

    if (!response.ok) {
      let detail: string;
      try {
        detail = redactSecret((await response.text()).slice(0, 200), secretToRedact);
      } catch {
        detail = '';
      }
      const isAuth =
        response.status === 400 || response.status === 401 || response.status === 403;
      throw new CloudApiError(
        this.config.providerId,
        isAuth ? 'auth_required' : response.status >= 500 || response.status === 429 ? 'transient' : 'permanent',
        `Échec token OAuth (${response.status}) sur ${this.config.providerId}${detail ? ` : ${detail}` : ''}`,
        response.status,
      );
    }

    const dto = (await response.json()) as OAuthTokenResponseDto;
    if (typeof dto.access_token !== 'string' || dto.access_token.length === 0) {
      throw new CloudApiError(
        this.config.providerId,
        'auth_required',
        `Réponse token OAuth invalide sur ${this.config.providerId} (access_token manquant).`,
        401,
      );
    }

    const expiresInSec = typeof dto.expires_in === 'number' ? dto.expires_in : null;
    return {
      accessToken: dto.access_token,
      refreshToken:
        typeof dto.refresh_token === 'string' && dto.refresh_token.length > 0
          ? dto.refresh_token
          : fallbackRefreshToken,
      expiresAt: expiresInSec !== null ? this.now() + expiresInSec * 1000 : null,
      scope: typeof dto.scope === 'string' ? dto.scope : this.config.scopes.join(' '),
    };
  }
}

/**
 * Configurations OAuth PKCE par défaut.
 * HYPOTHÈSES NON VÉRIFIÉES pour kDrive : vérifier URL d'autorisation/token et scopes
 * dans le portail développeur Infomaniak avant mise en production.
 */
export function createKDriveOAuthConfig(
  clientId: string,
  redirectUri = 'dayroot://oauth',
): OAuthProviderEndpointConfig {
  return {
    providerId: 'kdrive',
    clientId,
    redirectUri,
    authorizationEndpoint: 'https://login.infomaniak.com/authorize',
    tokenEndpoint: 'https://login.infomaniak.com/token',
    scopes: ['drive'],
  };
}

export function createGoogleDriveOAuthConfig(
  clientId: string,
  redirectUri = 'dayroot://oauth',
): OAuthProviderEndpointConfig {
  return {
    providerId: 'gdrive',
    clientId,
    redirectUri,
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    scopes: ['https://www.googleapis.com/auth/drive.file'],
  };
}
