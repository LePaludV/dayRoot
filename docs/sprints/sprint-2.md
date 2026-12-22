# Rapport — Sprint 1b & Sprint 2 (« 1SE Souverain »)

- **Date** : 2026-12-22
- **Outillage** : Bun `1.5.0` (`bun check`, `bun lint`, `bun test`, `bun:sqlite` SQLite `3.51.0`)
- **Décisions appliquées** :
  1. Expo *custom dev build* + **`expo-sqlite`**
  2. Pipeline média natif dédié (**AVFoundation** iOS / **Media3** Android)
  3. Orientation **paramétrable** (`portrait` `1080×1920` ou `landscape` `1920×1080`)
  4. Scope Google Drive minimal **`drive.file`**

## 1. Livrables

### Documentation du dépôt
- [README.md](../../README.md) — présentation projet, architecture, commandes Bun 1.5, feuille de route.
- [docs/SPEC.md](../SPEC.md) — spécification fonctionnelle et technique v1.1 mise à jour avec les décisions validées.
- [docs/sprints/sprint-1.md](sprint-1.md) — rapport du Sprint 1 versionné dans le dépôt.

### Domaine pur & cas d'usage
- `src/domain/mediaProfile.ts` — `PORTRAIT_VIDEO_PROFILE` (`1080×1920`), `LANDSCAPE_VIDEO_PROFILE` (`1920×1080`), `computeCenteredAspectFillCrop` (recadrage photo sans déformation), `computePhotoZoomFactor` (`1.00 → 1.12`).
- `src/domain/createClipUseCase.ts` — `createClipFromMedia` : lit l'orientation dans `journal_settings`, encode en staging via `MediaPipeline`, vérifie + commit atomiquement sans écrasement (`_vN`), nettoie le staging, enfile un job `UPLOAD` idempotent (`kdrive` → `gdrive`).
- `src/domain/compileVideoUseCase.ts` — `compileDateRange` : exécute `buildCompilationPreflight`, applique la politique (`strict` / `exclude_cloud_only` / `include_resolved_local`), délègue la concaténation au backend natif sans modifier ni supprimer les clips sources.
- `src/domain/models.ts` & `src/domain/ports.ts` — `JournalSettingsRecord`, `MediaPipeline` enrichi du `VideoProfile` et du backend (`avfoundation` | `media3` | `mock`), méthodes `getSettings` / `saveSettings` / `updateOrientation`.

### Persistance (`expo-sqlite` + migration v2)
- `src/infra/db/migrations.ts` — migration **v2** (`journal_settings` singleton `id = 1`, orientation paramétrable, résolution, `fps`, `audio_sample_rate`, `audio_channels`, `root_folder_label`).
- `src/infra/db/sqliteIndexRepo.ts` — lecture/écriture `journal_settings` + `updateOrientation`.
- `src/infra/db/expoSqlDriver.ts` — adaptateur `SqlDriver` sur l'API asynchrone de `expo-sqlite` (testé avec mock adossé à `bun:sqlite`).

### Stockage & pipeline média natifs (`modules/day-root-native/`)
- `src/infra/storage/nativeBridge.ts` — `NativeScopedStorageAdapter` garantissant `beginScopedAccess` / `endScopedAccess` dans un bloc `try/finally`, le refus de commit en cas de collision et la validation `content://` pour Android SAF.
- `src/infra/media/nativeMediaBridge.ts` — `NativeMediaPipeline` typé vers AVFoundation / Media3 (validation amont, `ensureAudioTrack: true`, `aspectMode: 'fill_crop_center'`, `ensureSilentAudioTrack: true`).
- `modules/day-root-native/expo-module.config.json` — déclaration des modules natifs Expo iOS & Android.
- `modules/day-root-native/ios/DayRootStorageModule.swift` — Security-Scoped Bookmark + `NSFileCoordinator` + SHA-256 `CryptoKit`.
- `modules/day-root-native/ios/DayRootMediaModule.swift` — AVFoundation (`trimVideo1s` et `compileClips` via `AVMutableComposition` / `AVAssetExportSession` avec `shouldOptimizeForNetworkUse = true`).
- `modules/day-root-native/android/src/main/java/com/souverain/dayroot/DayRootStorageModule.kt` — Android SAF (`persistedUriPermissions`, `DocumentsContract.createDocument`, staging, SHA-256).
- `modules/day-root-native/android/src/main/java/com/souverain/dayroot/DayRootMediaModule.kt` — squelette Media3 Transformer prêt pour la liaison Gradle.

## 2. Vérification qualité (`bun run verify`)

| Vérification | Résultat | Temps |
| --- | --- | --- |
| `bun check` | `0 erreur` sur **35 fichiers** | `10.45 ms` |
| `bun lint --no-script src` | `0 problème` sur **34 fichiers** | `12.12 ms` |
| `bun test` | **38 pass, 0 fail** (184 `expect()`, 13 fichiers) | `23.00 ms` |

### Nouvelles suites ajoutées
- `src/domain/__tests__/mediaProfile.test.ts` (4 tests)
- `src/domain/__tests__/createClipUseCase.test.ts` (2 tests)
- `src/domain/__tests__/compileVideoUseCase.test.ts` (1 test)
- `src/infra/db/__tests__/expoSqlDriver.test.ts` (1 test)
- `src/infra/media/__tests__/nativeMediaPipeline.test.ts` (2 tests)
- `src/infra/storage/__tests__/nativeStorageAdapters.test.ts` (2 tests)
- `src/infra/db/__tests__/sqliteIndexRepo.test.ts` (+1 test migration v2 / `journal_settings`)

## 3. Ce qui reste à finaliser lors de la compilation native (`expo prebuild`)

- **iOS (`DayRootMediaModule.swift`)** : implémenter `photoToClip1s` avec `AVAssetWriter` + `CoreImage` (`aspect-fill` + zoom linéaire `1.00 → 1.12` + piste audio silence PCM 48 kHz stéréo), et ajouter la génération de silence dans `trimVideo1s` lorsque la vidéo source n'a pas de piste audio.
- **Android (`DayRootMediaModule.kt`)** : ajouter les dépendances Gradle `androidx.media3:media3-{transformer,effect,common}` et compléter `trimVideo1s`, `photoToClip1s` et `compileClips`.
- **Tests E2E sur vrais appareils** : permissions persistantes SAF Android, security-scoped bookmark iOS après redémarrage de l'app, concaténation mixte vidéo + photo.

## 4. Prochaine étape — Sprint 3

Initialiser l'interface mobile Expo (écrans Calendrier avec badges 6 états, Éditeur 1 s, Sélecteur de versions `_vN`, Réglages orientation & dossier local, Écran Sync & Compilation) branchée exclusivement sur les use cases du domaine.
