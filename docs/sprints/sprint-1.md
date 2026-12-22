# Rapport — Sprint 1 (« 1SE Souverain »)

- **Date** : 2026-12-22
- **Outillage** : Bun `1.5.0` (`bun check`, `bun lint`, `bun test`, `bun:sqlite` SQLite `3.51.0`)
- **Dépendance dev** : `@types/bun@1.5.0` (aucune dépendance runtime ajoutée)

## 1. Livrables

- Configuration racine : `package.json`, `tsconfig.json` (mode strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`), `app.config.ts`, `.gitignore`, `src/index.ts`.
- Domaine pur (`src/domain/`) :
  - `models.ts` — types stricts, `DateIso` brandé, `DomainError`, `CloudApiError`.
  - `filename.ts` — regex `^(\d{4}-\d{2}-\d{2})(?:_v(\d+))?\.mp4$`, validation calendaire réelle, rejets stricts (`_v0`, `_v1`, `_v02`, path traversal).
  - `versioning.ts` — `computeNextVersion` monotone (`max + 1`) et `allocateNextClipFilename`.
  - `dayState.ts` — machine à états des 6 badges (`EMPTY`, `LOCAL_ONLY`, `CLOUD_ONLY`, `SYNCED`, `MULTI_VERSION`, `CONFLICT_META`) et `buildCompilationPreflight`.
  - `ports.ts` — interfaces `StorageAdapter`, `LocalIndexRepo`, `CloudStorageAdapter`, `MediaPipeline`, `TokenStore`, `Clock`, `IdGenerator`, `RandomSource`.
  - `reconciliation.ts` — fusion pure et idempotente sans téléchargement automatique des `CLOUD_ONLY`.
  - `stagingCommit.ts` — flux atomique `staging -> verify -> commit -> cleanup` + garde `deleteClipWithConfirmation`.
  - `syncEngine.ts` — queue SQLite `UPLOAD` / `DOWNLOAD` / `SCAN_REMOTE`, priorité `kdrive -> gdrive`, `auth_required` sur `401/403`, backoff exponentiel + jitter borné à `3600 s`.
- Infrastructure (`src/infra/`) :
  - `db/sqlDriver.ts`, `db/migrations.ts` (v1), `db/sqliteIndexRepo.ts`, `db/bunSqlDriver.ts`.
  - `storage/storageAdapter.ts` (`InMemoryStorageAdapter` + stubs SAF/bookmark).
  - `cloud/contracts.ts` (hypothèses API cloud non vérifiées).

## 2. Améliorations apportées au schéma SQLite de la spec

- `cloud_providers.status` : ajout explicite de `'disconnected'` dans la contrainte `CHECK`.
- `clips` : ajout de `remote_sha256`, `remote_size_bytes`, `meta_conflict`, `UNIQUE(date_iso, version_num)`.
- `days` : ajout de `selection_confirmed_at`.
- `sync_jobs` : ajout de `idempotency_key TEXT UNIQUE`.

## 3. Résultats de vérification

| Vérification | Résultat |
| --- | --- |
| `bun check` | `0 erreur` (23 fichiers) |
| `bun lint --no-script src` | `0 problème` (22 fichiers) |
| `bun test` | **25 pass, 0 fail** (125 `expect()`, 7 fichiers) |

## 4. Décisions prises à l'issue du Sprint 1

1. **Expo custom dev build + `expo-sqlite`**.
2. **Implémentation média native dédiée (AVFoundation / Media3)** (remplace `ffmpeg-kit-react-native`, archivé début 2025).
3. **Orientation des clips / compilation paramétrable**.
4. **Scope Google Drive `drive.file` validé**.
