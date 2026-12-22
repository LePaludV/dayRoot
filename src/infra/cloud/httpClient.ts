import { CloudApiError, type CloudProviderId } from '../../domain/models.ts';
import type { TokenBundle, TokenStore } from '../../domain/ports.ts';
import { redactSecret } from '../auth/secureTokenStore.ts';

export interface HttpRequestInit {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | Uint8Array | undefined;
}

export interface HttpResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type HttpFetchLike = (
  url: string,
  init?: HttpRequestInit,
) => Promise<HttpResponseLike>;

/**
 * Port minimal de lecture/écriture binaire des fichiers en staging pour les adaptateurs cloud.
 */
export interface FileTransferPort {
  readBytes(fileUri: string): Promise<Uint8Array>;
  writeBytes(destFileUri: string, bytes: Uint8Array): Promise<void>;
}

export type RefreshTokenFn = (
  providerId: CloudProviderId,
  currentTokens: TokenBundle,
) => Promise<TokenBundle | null>;

export interface BearerAuthHttpClientDeps {
  readonly providerId: CloudProviderId;
  readonly tokenStore: TokenStore;
  readonly fetchImpl: HttpFetchLike;
  readonly refreshTokens?: RefreshTokenFn | undefined;
}

export class BearerAuthHttpClient {
  private readonly providerId: CloudProviderId;
  private readonly tokenStore: TokenStore;
  private readonly fetchImpl: HttpFetchLike;
  private readonly refreshTokens: RefreshTokenFn | undefined;

  constructor(deps: BearerAuthHttpClientDeps) {
    this.providerId = deps.providerId;
    this.tokenStore = deps.tokenStore;
    this.fetchImpl = deps.fetchImpl;
    this.refreshTokens = deps.refreshTokens;
  }

  async request(url: string, init: HttpRequestInit = {}): Promise<HttpResponseLike> {
    const tokens = await this.tokenStore.getTokens(this.providerId);
    if (tokens === null) {
      throw new CloudApiError(
        this.providerId,
        'auth_required',
        `Aucun token OAuth disponible pour ${this.providerId}.`,
        401,
      );
    }

    const firstResponse = await this.sendWithToken(url, init, tokens.accessToken);
    if (firstResponse.status === 401 && this.refreshTokens !== undefined) {
      const refreshed = await this.refreshTokens(this.providerId, tokens);
      if (refreshed !== null) {
        await this.tokenStore.saveTokens(this.providerId, refreshed);
        const retryResponse = await this.sendWithToken(url, init, refreshed.accessToken);
        return this.assertOk(retryResponse, refreshed.accessToken);
      }
    }

    return this.assertOk(firstResponse, tokens.accessToken);
  }

  private async sendWithToken(
    url: string,
    init: HttpRequestInit,
    accessToken: string,
  ): Promise<HttpResponseLike> {
    try {
      return await this.fetchImpl(url, {
        ...init,
        headers: {
          ...init.headers,
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      throw new CloudApiError(
        this.providerId,
        'transient',
        `Erreur réseau ${this.providerId} : ${redactSecret(rawMessage, accessToken)}`,
      );
    }
  }

  private async assertOk(
    response: HttpResponseLike,
    accessToken: string,
  ): Promise<HttpResponseLike> {
    if (response.ok) {
      return response;
    }

    let detail: string;
    try {
      detail = redactSecret((await response.text()).slice(0, 200), accessToken);
    } catch {
      detail = '';
    }

    if (response.status === 401 || response.status === 403) {
      throw new CloudApiError(
        this.providerId,
        'auth_required',
        `Authentification requise (${response.status}) sur ${this.providerId}${detail ? ` : ${detail}` : ''}`,
        response.status,
      );
    }

    if (response.status === 429 || response.status >= 500 || response.status === 408) {
      throw new CloudApiError(
        this.providerId,
        'transient',
        `Erreur temporaire (${response.status}) sur ${this.providerId}${detail ? ` : ${detail}` : ''}`,
        response.status,
      );
    }

    throw new CloudApiError(
      this.providerId,
      'permanent',
      `Erreur API (${response.status}) sur ${this.providerId}${detail ? ` : ${detail}` : ''}`,
      response.status,
    );
  }
}
