# Rapport — Sprint 5 (Câblage Expo & Modules natifs iOS/Android)

- **Date** : 2026-12-22
- **Outillage** : Bun `1.5.0` (`bun check`, `bun lint`, `bun test`, `bun:sqlite` SQLite `3.51.0`), Apple Swift `6.3.3` (`swiftc -parse`).
- **Objectif** : réaliser les points 1 & 2 (câblage applicatif Expo + OAuth token exchange/refresh + onboarding + `FileTransferPort`, et finalisation des modules natifs Swift AVFoundation/Bookmark et Kotlin Media3/SAF).

## 1. Livrables

### Point 1 — Câblage applicatif, Onboarding, OAuth & FileTransfer
- `src/infra/auth/oauthClient.ts` — `OAuthTokenClient` (`exchangeAuthorizationCode` PKCE, `refreshTokens` avec suppression en Keychain/Keystore sur `400/401`, redaction stricte des secrets), `createKDriveOAuthConfig`, `createGoogleDriveOAuthConfig`.
- `src/infra/cloud/expoFileTransfer.ts` — `ExpoFileTransferAdapter` (`FileTransferPort` sur `expo-file-system`, conversion `Uint8Array ↔ base64` sans perte).
- `src/app/bootstrap.ts` — `bootstrapApp()` assemblant `ExpoSqlDriver`, migrations v1+v2, `SqliteIndexRepo`, `KeychainTokenStore`, `NativeScopedStorageAdapter`, `NativeMediaPipeline`, `KDriveAdapter`, `GoogleDriveAdapter`, `OAuthTokenClient`, `SyncEngine`, `SyncWorker` et `JournalController`.
- `src/ui/screens/OnboardingScreen.tsx` — écran d'onboarding (dossier local, orientation `portrait`/`landscape`, connexion optionnelle `kDrive`/`Google Drive`, premier scan).
- `App.tsx` & `index.ts` — point d'entrée Expo racine (`registerRootComponent`), persistance `rootRef` dans `expo-secure-store`, persistance de l'orientation choisie pendant l'onboarding, reprise auto du `SyncWorker` sur `AppState === 'active'`, `expo-image-picker` et `expo-sharing`.

### Point 2 — Finalisation des modules natifs (`modules/day-root-native/`)
- **iOS (`modules/day-root-native/ios/`)** :
  - `DayRootNative.podspec` — podspec CocoaPods pour autolinking Expo.
  - `DayRootStorageModule.swift` — `pickRootFolder` (`UIDocumentPickerViewController` + `bookmarkData`), `listClipFiles` (SHA-256 `CryptoKit`), `existsInRoot`, `commitFileAtomically` (`NSFileCoordinator` sans écrasement), `deleteClipFile`, `probeFile` (`AVURLAsset` réel).
  - `DayRootMediaModule.swift` — `trimVideo1s` (`AVMutableVideoComposition` respectant `preferredTransform`, `width×height`, `30 fps`, piste silence PCM 48 kHz stéréo si vidéo source muette), `photoToClip1s` (`AVAssetWriter` + `CoreImage` aspect-fill sans déformation + zoom linéaire `1.00 → 1.12` + piste silence PCM 48 kHz stéréo), `compileClips` (`AVAssetExportSession` `+faststart`).
- **Android (`modules/day-root-native/android/`)** :
  - `build.gradle` — `androidx.media3:media3-{transformer,effect,common}:1.5.1` + `kotlinx-coroutines-android:1.9.0`.
  - `src/main/AndroidManifest.xml` — permissions `CAMERA`, `RECORD_AUDIO`, `INTERNET`.
  - `DayRootStorageModule.kt` — `pickRootFolder` (`ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission(READ | WRITE)`), `listClipFiles`, `existsInRoot`, `commitFileAtomically` (anti-écrasement SAF), `deleteClipFile`, `probeFile` (`MediaMetadataRetriever` + SHA-256).
  - `DayRootMediaModule.kt` — `trimVideo1s` (`ClippingConfiguration` + `Presentation`), `photoToClip1s` (`setImageDurationMs` + `setFrameRate` + `MatrixTransformation` zoom linéaire `1.00 → 1.12`), `compileClips` (`Composition` séquentielle `EditedMediaItemSequence`), listener `Transformer` en `suspendCancellableCoroutine`.

## 2. Vérifications effectuées

| Vérification | Résultat | Temps |
| --- | --- | --- |
| `bun check` | `0 erreur` sur **67 fichiers** (`.ts` + `.tsx`) | `14.17 ms` |
| `bun lint --no-script src` | `0 problème` / `0 warning` sur **65 fichiers** | `3.67 ms` |
| `bun test` | **53 pass, 0 fail** (276 `expect()`, 21 fichiers) | `22.00 ms` |
| `swiftc -parse` (2 modules Swift iOS) | **0 erreur syntaxique** | — |

### Nouvelles suites ajoutées
- `src/infra/auth/__tests__/oauthClient.test.ts` (3 tests)
- `src/infra/cloud/__tests__/expoFileTransfer.test.ts` (1 test)
- `src/app/__tests__/bootstrap.test.ts` (1 test d'intégration complet SQLite réel)

## 3. Commandes pour tester sur simulateur / téléphone

> **Point d'environnement** : `Node 20.19.5` est actif (utiliser **Expo SDK 54**, car Expo 58 requiert Node 22+). `Xcode.app` et `~/Library/Android` sont déjà présents, mais `xcode-select` pointe actuellement sur Command Line Tools.

```bash
# 1. Activer Xcode complet (iOS)
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer

# 2. Installer Expo SDK 54 et les modules compatibles Node 20
bun add expo@~54.0.0
npx expo install react react-native expo-sqlite expo-secure-store expo-file-system \
  expo-image-picker expo-sharing expo-modules-core
bun add -d @types/react

# 3. Supprimer les shims de types temporaires
rm src/ui/ambient.d.ts

# 4. Générer les projets natifs ios/ et android/ (autolink ./modules/day-root-native)
npx expo prebuild

# 5. Lancer le custom dev build
npx expo run:ios      # simulateur ou iPhone
npx expo run:android  # émulateur ou Android (vérifier ANDROID_HOME=~/Library/Android/sdk)
```

## 4. Points à vérifier au premier build natif réel
- **iOS (`DayRootMediaModule.swift` & `DayRootStorageModule.swift`)** : compilation complète avec `ExpoModulesCore` (en particulier `AVAssetExportSession` async export selon la version iOS SDK et rafraîchissement de `bookmarkDataIsStale`).
- **Android (`DayRootMediaModule.kt`)** : vérifier les signatures Media3 `1.5.1` (`EditedMediaItem.setEffects`, `Transformer.start`, génération de piste silence pour les photos si nécessaire lors de la concaténation mixte).
- **OAuth PKCE** : renseigner `EXPO_PUBLIC_KDRIVE_CLIENT_ID`, `EXPO_PUBLIC_KDRIVE_DRIVE_ID`, `EXPO_PUBLIC_GDRIVE_CLIENT_ID` et brancher `expo-auth-session` dans `handleConnectProvider` (`App.tsx`).
