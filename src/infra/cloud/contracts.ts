import type { CloudProviderId } from '../../domain/models.ts';

/**
 * Hypothèses API cloud non vérifiées avant le Sprint 4 (aucun appel réseau effectué en Sprint 1).
 * À valider contre la documentation officielle Infomaniak kDrive et Google Drive avant implémentation.
 */
export interface CloudProviderSpecNotes {
  readonly id: CloudProviderId;
  readonly priority: number;
  readonly apiBaseUrlAssumption: string;
  readonly oauthScopesAssumption: readonly string[];
  readonly unverifiedAssumptions: readonly string[];
}

export const CLOUD_PROVIDER_SPECS: readonly CloudProviderSpecNotes[] = [
  {
    id: 'kdrive',
    priority: 1,
    apiBaseUrlAssumption: 'https://api.infomaniak.com/2/drive/{drive_id}',
    oauthScopesAssumption: ['drive'],
    unverifiedAssumptions: [
      'Version exacte de l’API kDrive (v2 vs v3) et endpoint de découverte du drive_id.',
      'Format exact des tokens et scopes OAuth 2.0 PKCE sur login.infomaniak.com.',
      'Disponibilité d’un checksum sha256 dans la réponse de listing (sinon repli taille/etag).',
      'Taille maximale d’upload simple vs upload chunké (session).',
    ],
  },
  {
    id: 'gdrive',
    priority: 2,
    apiBaseUrlAssumption: 'https://www.googleapis.com/drive/v3',
    oauthScopesAssumption: ['https://www.googleapis.com/auth/drive.file'],
    unverifiedAssumptions: [
      'Le scope minimal drive.file ne liste que les fichiers créés/ouverts par la même application OAuth : un fichier déposé manuellement via le web Drive ne sera pas visible.',
      'Client IDs OAuth PKCE séparés requis pour iOS et Android dans Google Cloud Console.',
      'Champ md5Checksum/sha256Checksum présent selon les versions/endpoints Drive v3 (fields=files(...)).',
    ],
  },
];
