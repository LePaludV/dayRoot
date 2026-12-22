# Rapport — Sprint 4 (« 1SE Souverain »)

- **Date** : 2026-12-22
- **Outillage** : Bun `1.5.0` (`bun check`, `bun lint`, `bun test`, `bun:sqlite` SQLite `3.51.0`)
- **Objectif** : OAuth 2.0 PKCE + Keychain/Keystore, client HTTP résilient, adaptateurs `kDrive` (priorité 1) et `Google Drive` (fallback, scope `drive.file`), worker `SyncEngine` *single-flight*, et tests d'intégration bout-en-bout.

## 1. Livrables

### Authentification & sécurité (`src/infra/auth/`)
- `pkce.ts` — génération RFC 7636 PKCE `S256` via Web Crypto (`crypto.getRandomValues` + `SHA-256`), `generateOAuthState()`, `buildAuthorizationUrl()`.
- `secureTokenStore.ts` — `KeychainTokenStore` typé sur `expo-secure-store` (iOS Keychain / Android Keystore), `InMemoryTokenStore` (tests uniquement) et `redactSecret()` garantissant qu'aucun token n'apparaît dans les erreurs ou logs.

### Client HTTP & adaptateurs cloud (`src/infra/cloud/`)
- `httpClient.ts` — `BearerAuthHttpClient` avec :
  - injection `Authorization: Bearer ...` depuis `TokenStore`,
  - tentative unique de refresh token sur `401`,
  - classification explicite `CloudApiError` (`401/403` → `auth_required`, `408/429/5xx`/réseau → `transient`, autres `4xx` → `permanent`),
  - port binaire `FileTransferPort` pour streamer depuis/vers le répertoire `staging`.
- `kdriveAdapter.ts` — `KDriveAdapter` (`priority 1`) avec configuration d'API isolée (`KDriveApiConfig`), `ensureRootFolder`, `listClips` (filtrage strict `parseClipFilename`), `uploadClip` (`conflict=error`, jamais d'écrasement silencieux), `downloadClip`.
- `googleDriveAdapter.ts` — `GoogleDriveAdapter` (`priority 2`), scope minimal **`https://www.googleapis.com/auth/drive.file`**, listing filtré Drive v3 (`sha256Checksum`/`md5Checksum`), upload `multipart/related` et download `alt=media`.

### Worker de synchronisation (`src/domain/syncWorker.ts`)
- `SyncWorker` — garde *single-flight* (`runOnce()` empêche deux exécutions concurrentes), `stop()`/`resume()`, `enqueueRemoteScan()` idempotent via `idempotency_key`.

## 2. Vérification qualité (`bun run verify`)

| Vérification | Résultat | Temps |
| --- | --- | --- |
| `bun check` | `0 erreur` sur **58 fichiers** (`.ts` + `.tsx`) | `13.74 ms` |
| `bun lint --no-script src` | `0 problème` sur **58 fichiers** | `3.01 ms` |
| `bun test` | **48 pass, 0 fail** (258 `expect()`, 18 fichiers) | `25.00 ms` |

### Nouvelles suites ajoutées
- `src/infra/auth/__tests__/pkceAndTokenStore.test.ts` (2 tests) — PKCE `S256`, URL d'autorisation, `KeychainTokenStore` et redaction des secrets.
- `src/infra/cloud/__tests__/cloudAdapters.test.ts` (3 tests) — refresh unique `401` + `403` → `auth_required` sans fuite de token, cycle complet `KDriveAdapter` (`conflict=error`) et `GoogleDriveAdapter` (`drive.file` + multipart).
- `src/domain/__tests__/syncWorker.test.ts` (1 test d'intégration E2E) — `SyncWorker` *single-flight* + `SyncEngine` + `KDriveAdapter` (`401`) → fallback automatique `GoogleDriveAdapter` (`200`) sur SQLite réel `3.51.0`.

## 3. Hypothèses non vérifiées à valider avant mise en production
- **kDrive (Infomaniak)** :
  - Version exacte de l'API REST (`https://api.infomaniak.com/2/drive/{driveId}` vs `v3`) et endpoint de découverte du `drive_id`.
  - Paramètre exact `conflict=error`, nom du champ checksum (`sha256` vs absence / repli taille+`etag`) et limite d'upload simple vs upload chunké par session.
  - Endpoints et scopes OAuth 2.0 PKCE exacts sur `login.infomaniak.com`.
- **Google Drive** :
  - Client IDs OAuth PKCE séparés iOS et Android dans Google Cloud Console.
  - Comportement du scope `drive.file` : seuls les fichiers créés/ouverts par la même application OAuth sont visibles.

## 4. Suite recommandée (mise en production / intégration mobile)
1. Initialiser le shell Expo (`npx create-expo-app` / `expo prebuild`), installer `expo-sqlite`, `expo-secure-store`, `expo-auth-session`, `expo-image-picker`, `expo-document-picker`, `expo-video`, `expo-sharing`, puis retirer `src/ui/ambient.d.ts`.
2. Finaliser et compiler sur simulateur / appareils réels `DayRootMediaModule.swift` (`photoToClip1s` `AVAssetWriter` + silence si source muette) et `DayRootMediaModule.kt` (Gradle Media3 Transformer).
3. Valider en conditions réelles les appels OAuth PKCE & REST contre un compte kDrive et un projet Google Cloud Console (tests E2E multi-appareils `CLOUD_ONLY` + fallback).
