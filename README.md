# 1SE Souverain (`day-root`)

Application mobile **iOS et Android** de journal vidéo quotidien (**1 seconde par jour**, journal unique continu), conçue **local-first** et souveraine :

- **Dossier local choisi par l'utilisateur** (Android SAF avec permission persistante ; iOS *security-scoped bookmark*).
- **Versioning sans perte** (`YYYY-MM-DD.mp4`, puis `_v2`, `_v3`… sans écrasement silencieux, sélection explicite du clip actif).
- **Pipeline média natif dédié** (**AVFoundation** sur iOS, **Media3** sur Android — sans `ffmpeg-kit`).
- **Orientation paramétrable** (portrait `1080×1920` ou paysage `1920×1080`, normalisé H.264 `yuv420p` 30 fps + AAC 48 kHz stéréo).
- **Synchronisation cloud API** par priorité **kDrive (Infomaniak)** → **Google Drive** (fallback, scope minimal `drive.file`).
- **Repérage `CLOUD_ONLY`** sans téléchargement massif automatique de l'historique.

## Stack & décisions validées

| Domaine | Choix validé |
| --- | --- |
| Runtime / Outillage dev & CI | **Bun `1.5.0`** (`bun check`, `bun lint`, `bun fmt`, `bun test`, `bun:sqlite`) |
| Mobile | **Expo custom dev build** (React Native + TypeScript strict) |
| Base locale | **`expo-sqlite`** (même schéma et repo que `bun:sqlite` via l'interface `SqlDriver`) |
| Traitement média | **Natifs dédiés : AVFoundation (iOS) / Media3 (Android)** |
| Orientation des clips | **Paramétrable** par journal (`journal_settings` en SQLite) |
| Cloud secondaire | **Google Drive** avec scope minimal **`drive.file`** |

## Architecture en couches strictes

```text
UI (Sprint 3 : Calendrier, Éditeur 1s, Sélecteur versions, Sync, Compilation)
  │
  ▼
Domain / Use Cases (src/domain/* — TypeScript pur, zéro import natif/réseau)
  │
  ├── StorageAdapter      (src/infra/storage/* — Android SAF / iOS Security-Scoped Bookmark)
  ├── MediaPipeline       (src/infra/media/*   — AVFoundation / Media3)
  ├── LocalIndexRepo      (src/infra/db/*      — SQLite migrations v1/v2 + repo)
  └── CloudProviders      (src/infra/cloud/*   — kDrive priorité 1, Google Drive fallback)
```

Les modules natifs Swift et Kotlin prêts pour le *custom dev build* Expo se trouvent dans [`modules/day-root-native/`](modules/day-root-native/).

## Commandes (Bun 1.5)

```bash
bun run check    # Vérification TypeScript stricte (bun check)
bun run lint     # Lint statique (bun lint)
bun run fmt      # Formatage (bun fmt)
bun test         # Tests unitaires & d'intégration (SQLite réel via bun:sqlite)
bun run verify   # check + lint + test
```

## Documentation du projet

- [Spécification fonctionnelle et technique (v1.1)](docs/SPEC.md)
- [Rapport Sprint 1 — Socle domaine pur & SQLite](docs/sprints/sprint-1.md)
- [Rapport Sprint 1b & Sprint 2 — Expo/SQLite, stockage natif & pipeline média](docs/sprints/sprint-2.md)
- [Rapport Sprint 3 — UI Journal & Versions](docs/sprints/sprint-3.md)
- [Rapport Sprint 4 — Sync API, OAuth PKCE & worker](docs/sprints/sprint-4.md)
- [Rapport Sprint 5 — Câblage Expo & modules natifs iOS/Android](docs/sprints/sprint-5.md)

## Feuille de route

- [x] **Sprint 1** — Socle Bun + TS strict, domaine pur, parser/versioning, états jour, `SyncEngine`, migrations SQLite v1, tests.
- [x] **Sprint 1b & Sprint 2** — Profil vidéo paramétrable, migration SQLite v2 (`journal_settings`), driver `expo-sqlite`, ponts natifs SAF/bookmark, pipeline média natif AVFoundation/Media3, use cases création & compilation, tests.
- [x] **Sprint 3** — UI Journal & Versions (ViewModels purs, `JournalController`, écrans React Native, confirmation suppression, pré-flight compilation, réglages orientation).
- [x] **Sprint 4** — OAuth PKCE Keychain/Keystore, client HTTP résilient, adapters API `kdrive` et `gdrive` (`drive.file`), worker `SyncWorker` *single-flight*, tests d'intégration bout-en-bout.
- [x] **Sprint 5** — Câblage Expo (`App.tsx`, `bootstrap.ts`, `OnboardingScreen`, OAuth token exchange/refresh, `ExpoFileTransferAdapter`) et modules natifs Swift (AVFoundation + Bookmark) / Kotlin (Media3 + SAF + Gradle).
