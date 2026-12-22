# Rapport — Sprint 3 (« 1SE Souverain »)

- **Date** : 2026-12-22
- **Outillage** : Bun `1.5.0` (`bun check`, `bun lint`, `bun test`, `bun:sqlite` SQLite `3.51.0`)
- **Objectif** : UI Journal & Versions en respectant strictement la séparation `UI -> JournalController / ViewModels -> Domain / Use Cases -> Infra`.

## 1. Livrables

### Couche présentation pure (`src/presentation/`)
- `calendarViewModel.ts` — grille mensuelle complète (lundi→dimanche, 35/42 cellules), stats mensuelles, mapping des 6 badges (`EMPTY`, `LOCAL_ONLY`, `CLOUD_ONLY`, `SYNCED`, `MULTI_VERSION`, `CONFLICT_META`), navigation `shiftYearMonth`.
- `dayDetailViewModel.ts` — modèle de la modale de sélection du clip actif (`v1`, `v2`…), état local/cloud/conflit, actions autorisées (`select_active`, `download_from_cloud`, `add_version`, `delete`).
- `settingsViewModel.ts` — dossier local, orientation paramétrable (`portrait` `1080×1920` / `landscape` `1920×1080`), état `kDrive` (priorité 1) et `Google Drive` (fallback, scope `drive.file`) et alerte `auth_required` sans exposition de tokens.
- `compilationViewModel.ts` — résumé du pré-flight check (`missing`, `cloudOnly`, `unresolvedMultiVersion`, `conflict`) et activation contrôlée des modes d'export (`strict`, `exclude_cloud_only`).
- `journalController.ts` — façade unique consommée par les écrans UI (`loadMonth`, `openDay`, `selectActiveClip`, `createClip`, `requestCloudDownload`, `deleteClip`, `loadSettings`, `setOrientation`, `runCompilationPreflight`, `runCompilation`, `getSyncStatusSummary`).

### Écrans React Native / Expo (`src/ui/`)
- `theme.ts` — design tokens (`COLORS`, `SPACING`, `RADII`, `BADGE_TONE_COLORS`).
- `screens/CalendarScreen.tsx` — grille mensuelle, badges 6 états, CTA `+`, bouton `Télécharger` sur `CLOUD_ONLY`, bandeau `auth_required`.
- `screens/DayDetailModal.tsx` — prévisualisation/liste des versions `_vN`, sélection du clip actif, téléchargement à la demande, confirmation explicite avant suppression.
- `screens/ClipEditorScreen.tsx` — sélection photo/vidéo, scrubber 1 s (`startSec`), rappel du format cible (aucun appel média direct).
- `screens/SettingsScreen.tsx` — dossier local SAF/bookmark, choix `portrait` / `landscape`, statut et reconnexion des providers cloud.
- `screens/CompilationScreen.tsx` — vérification pré-flight, téléchargement ciblé des manquants `CLOUD_ONLY`, export strict ou `exclude_cloud_only`.
- `AppShell.tsx` — navigation racine (`Journal`, `Compiler`, `Réglages`), ouverture modale détail jour et éditeur de clip.
- `ambient.d.ts` — déclarations de types locales temporaires pour `react` / `react-native` afin de vérifier les `.tsx` sous `bun check` avant l'installation du SDK Expo.

## 2. Vérification qualité (`bun run verify`)

| Vérification | Résultat | Temps |
| --- | --- | --- |
| `bun check` | `0 erreur` sur **49 fichiers** (`.ts` + `.tsx`) | `11.28 ms` |
| `bun lint --no-script src` | `0 problème` sur **49 fichiers** | `4.64 ms` |
| `bun test` | **42 pass, 0 fail** (216 `expect()`, 15 fichiers) | `49.00 ms` |

### Nouvelles suites ajoutées
- `src/presentation/__tests__/viewModels.test.ts` (2 tests) — grille mensuelle 6 badges + stats, navigation inter-années, détail multi-version trié.
- `src/presentation/__tests__/journalController.test.ts` (2 tests, SQLite réel) — orientation paysage, création multi-version + sélection active + pré-flight + compilation + suppression confirmée, téléchargement `CLOUD_ONLY` idempotent et alerte `auth_required`.

## 3. Points d'attention avant branchement Expo / Sprint 4
- Supprimer `src/ui/ambient.d.ts` dès l'exécution de `npx expo install react react-native` et `bun add -d @types/react`.
- Remplacer la prévisualisation textuelle de `ClipEditorScreen.tsx` et `DayDetailModal.tsx` par `expo-video` / `expo-image` lors du montage du projet Expo.
- Connecter les callbacks `onPickMedia`, `onSelectRootFolder`, `onConnectProvider`, `onShareCompilation` aux modules Expo (`expo-image-picker`, `expo-document-picker`, `expo-sharing`, OAuth PKCE).

## 4. Prochaine étape — Sprint 4
Implémenter le **stockage OAuth PKCE Keychain/Keystore**, les adaptateurs HTTP typés **`kDrive` (priorité 1)** et **`Google Drive` (fallback, scope `drive.file`)** conformes à `CloudStorageAdapter`, le **worker de queue `SyncEngine`**, et l'intégration bout-en-bout du téléchargement à la demande et de l'export compilation.
