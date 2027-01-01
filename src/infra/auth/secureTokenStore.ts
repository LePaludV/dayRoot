import type { CloudProviderId } from '../../domain/models.ts';
import type { TokenBundle, TokenStore } from '../../domain/ports.ts';

/**
 * Sous-ensemble typé de `expo-secure-store` (iOS Keychain / Android Keystore).
 * Les tokens OAuth ne sont JAMAIS stockés dans SQLite ni écrits dans les logs.
 */
export interface SecureKeyValueStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const KEY_PREFIX = 'dayroot.oauth.v1.';

function storageKey(providerId: CloudProviderId): string {
  return `${KEY_PREFIX}${providerId}`;
}

export function redactSecret(message: string, secret?: string | null): string {
  if (secret === undefined || secret === null || secret.length < 4) {
    return message;
  }
  return message.split(secret).join('[REDACTED]');
}

export class KeychainTokenStore implements TokenStore {
  private readonly store: SecureKeyValueStoreLike;

  constructor(store: SecureKeyValueStoreLike) {
    this.store = store;
  }

  async getTokens(providerId: CloudProviderId): Promise<TokenBundle | null> {
    const raw = await this.store.getItemAsync(storageKey(providerId));
    if (raw === null) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }

    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    if (typeof record.accessToken !== 'string' || record.accessToken.length === 0) {
      return null;
    }

    return {
      ...(typeof record.driveId==='string'?{driveId:record.driveId}:{}),
      accessToken: record.accessToken,
      refreshToken: typeof record.refreshToken === 'string' ? record.refreshToken : null,
      expiresAt: typeof record.expiresAt === 'number' ? record.expiresAt : null,
      scope: typeof record.scope === 'string' ? record.scope : null,
    };
  }

  async saveTokens(providerId: CloudProviderId, tokens: TokenBundle): Promise<void> {
    await this.store.setItemAsync(storageKey(providerId), JSON.stringify(tokens));
  }

  async clearTokens(providerId: CloudProviderId): Promise<void> {
    await this.store.deleteItemAsync(storageKey(providerId));
  }
}

/**
 * Implémentation en mémoire pour les tests unitaires / d'intégration uniquement.
 */
export class InMemoryTokenStore implements TokenStore {
  private readonly tokens = new Map<CloudProviderId, TokenBundle>();

  async getTokens(providerId: CloudProviderId): Promise<TokenBundle | null> {
    return this.tokens.get(providerId) ?? null;
  }

  async saveTokens(providerId: CloudProviderId, bundle: TokenBundle): Promise<void> {
    this.tokens.set(providerId, bundle);
  }

  async clearTokens(providerId: CloudProviderId): Promise<void> {
    this.tokens.delete(providerId);
  }
}
