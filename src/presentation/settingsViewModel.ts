import { getVideoProfile, type OrientationMode } from '../domain/mediaProfile.ts';
import type {
  CloudProviderId,
  CloudProviderRecord,
  JournalSettingsRecord,
  ProviderStatus,
} from '../domain/models.ts';

export interface ProviderSummaryViewModel {
  readonly id: CloudProviderId;
  readonly displayName: string;
  readonly priorityLabel: string;
  readonly scopeNote: string;
  readonly enabled: boolean;
  readonly status: ProviderStatus;
  readonly statusLabel: string;
  readonly needsReconnect: boolean;
  readonly accountEmail: string | null;
  readonly rootFolderPath: string | null;
  readonly lastSyncAt: number | null;
}

export interface SettingsViewModel {
  readonly orientationMode: OrientationMode;
  readonly resolutionLabel: string;
  readonly fps: number;
  readonly rootFolderLabel: string | null;
  readonly hasRootFolder: boolean;
  readonly providers: readonly ProviderSummaryViewModel[];
  readonly hasAuthAlert: boolean;
}

function statusToLabel(status: ProviderStatus): string {
  switch (status) {
    case 'ok':
      return 'Connecté';
    case 'auth_required':
      return 'Reconnexion requise';
    case 'error':
      return 'Erreur sync';
    case 'disconnected':
      return 'Déconnecté';
  }
}

export function buildSettingsViewModel(
  settings: JournalSettingsRecord | null,
  providers: readonly CloudProviderRecord[],
  hasRootFolderAccess: boolean,
): SettingsViewModel {
  const orientationMode = settings?.orientationMode ?? 'portrait';
  const profile = getVideoProfile(orientationMode);

  const byId = new Map<CloudProviderId, CloudProviderRecord>();
  for (const provider of providers) {
    byId.set(provider.id, provider);
  }

  const orderedIds: readonly CloudProviderId[] = ['kdrive', 'gdrive'];
  const providerSummaries: ProviderSummaryViewModel[] = orderedIds.map((id) => {
    const record = byId.get(id);
    const status = record?.status ?? 'disconnected';
    return {
      id,
      displayName: id === 'kdrive' ? 'kDrive (Infomaniak)' : 'Google Drive',
      priorityLabel: id === 'kdrive' ? 'Priorité 1' : 'Fallback (Priorité 2)',
      scopeNote:
        id === 'kdrive'
          ? 'API REST + OAuth PKCE (Keychain/Keystore)'
          : 'Scope minimal drive.file (OAuth PKCE)',
      enabled: record?.enabled ?? false,
      status,
      statusLabel: statusToLabel(status),
      needsReconnect: status === 'auth_required',
      accountEmail: record?.accountEmail ?? null,
      rootFolderPath: record?.rootFolderPath ?? null,
      lastSyncAt: record?.lastSyncAt ?? null,
    };
  });

  return {
    orientationMode,
    resolutionLabel: `${profile.width}×${profile.height}`,
    fps: profile.fps,
    rootFolderLabel: settings?.rootFolderLabel ?? null,
    hasRootFolder: hasRootFolderAccess,
    providers: providerSummaries,
    hasAuthAlert: providerSummaries.some((provider) => provider.needsReconnect),
  };
}
