# Spécification fonctionnelle et technique — « 1SE Souverain » (v1.1)

Document de référence produit, architecture, données, contrats natifs/API et plan de livraison.

> **Mises à jour v1.1 (décisions validées après Sprint 1)** :
> - Outillage de développement, typage, lint et tests : **Bun `1.5.0`**.
> - Framework mobile : **Expo custom dev build** + **`expo-sqlite`**.
> - Pipeline média : **implémentation native dédiée** (**AVFoundation** iOS / **Media3** Android) au lieu de `ffmpeg-kit-react-native` (archivé début 2025).
> - Orientation cible : **paramétrable** (`portrait` `1080×1920` ou `landscape` `1920×1080`, stocké en base dans `journal_settings`).
> - Scope Google Drive : **`drive.file`** validé (ne liste que les fichiers créés/ouverts par la même application OAuth).

---

## 1. Résumé exécutif & périmètre

### 1.1 Objectif produit

Application mobile **iOS et Android** de journal vidéo quotidien (**1 seconde par jour**), à **journal unique continu**, conçue **local-first** avec :

- un **dossier local sélectionné par l'utilisateur** (nommage daté, import/export bidirectionnel),
- un **versioning sans perte** (`YYYY-MM-DD.mp4`, puis `_v2`, `_v3`… avec sélection explicite du clip actif),
- une **synchronisation cloud par API** en priorité **kDrive (Infomaniak)** puis **Google Drive** en secours/fallback,
- la capacité de **repérer les clips uniquement présents sur le cloud** sans forcer leur téléchargement immédiat,
- une **compilation chronologique** conservant l'audio ambiant (et un léger zoom/pan sur les photos).

### 1.2 Périmètre MVP (v1.0) vs hors périmètre (v2+)

- **Inclus v1.0** : journal unique, capture/import photo & vidéo, découpe 1 s (audio ambiant conservé), photo 1 s avec mouvement léger (zoom/pan), orientation paramétrable, sauvegarde dossier local, nommage `v2/v3`, index SQLite, sync API kDrive → Google Drive, badges d'état (`EMPTY`, `LOCAL_ONLY`, `CLOUD_ONLY`, `SYNCED`, `MULTI_VERSION`, `CONFLICT_META`), sélecteur de clip actif, téléchargement à la demande, compilation vidéo.
- **Exclus v1.0 (v2+)** : multi-projets / timelines multiples, musique de fond superposée à la compilation, édition avancée (LUT, filtres, transitions complexes), résolution automatique de conflits de contenu, app desktop native.

---

## 2. Spécification fonctionnelle

### 2.1 Parcours utilisateur

1. **Onboarding & dossier racine** :
   - Choix du dossier local (Android SAF / iOS *Document Picker* avec *security-scoped bookmark*).
   - Choix de l'orientation par défaut du journal (`portrait` 9:16 ou `landscape` 16:9).
   - Connexion **kDrive** (priorité 1) et optionnellement **Google Drive** (fallback, scope `drive.file`).
   - Premier scan : indexation locale et réconciliation distante sans téléchargement massif automatique.
2. **Ajout d'un clip (jour courant ou rattrapage)** :
   - Sélection d'une date `YYYY-MM-DD`, capture caméra ou import galerie (photo ou vidéo).
   - **Vidéo** : trim 1 s + conservation de l'audio ambiant.
   - **Photo** : clip 1 s avec mouvement léger (zoom/pan sans déformation de ratio) + piste audio silencieuse normalisée.
   - Encodage en staging → vérification intégrité (`sha256`, taille, durée) → copie atomique (`YYYY-MM-DD.mp4` ou `_vN.mp4`).
   - Enqueue idempotent d'un job d'upload cloud (`kdrive` → fallback `gdrive`).
3. **Gestion des doublons / versions (`v2`, `v3`…)** :
   - Aucun écrasement silencieux. Toute nouvelle capture/import sur une date existante crée `_vN`.
   - `days.needs_selection = 1` tant que l'utilisateur n'a pas explicitement validé le clip actif.
4. **Synchronisation multi-appareil & état `CLOUD_ONLY`** :
   - Un clip présent uniquement sur le cloud affiche le badge `Cloud` avec un bouton **Télécharger**.
5. **Compilation** :
   - Sélection d'une plage de dates + pré-flight check (`missingDates`, `cloudOnlyDates`, `unresolvedMultiVersionDates`, `conflictDates`).
   - Politiques : `strict`, `exclude_cloud_only`, `include_resolved_local`.
   - Export vers `compilation_YYYY-MM-DD_to_YYYY-MM-DD.mp4`.

### 2.2 États par jour

| État jour | Condition | Comportement UI | Impact compilation |
| --- | --- | --- | --- |
| `EMPTY` | Aucun clip local ni distant | Case vide, CTA `+` | Ignoré |
| `LOCAL_ONLY` | 1 clip local, 0 distant | Badge `Local` / `En attente sync` | Inclus |
| `CLOUD_ONLY` | 1 clip distant, 0 local | Badge `Cloud` + bouton `Télécharger` | Exclu ou rapatrié selon option |
| `SYNCED` | 1 clip local + distant sans conflit | Badge `OK` | Inclus |
| `MULTI_VERSION` | ≥ 2 clips (local et/ou cloud) | Badge `N versions` + alerte sélection | Bloque tant que `needs_selection = 1` |
| `CONFLICT_META` | Hash ou taille divergents local vs cloud | Badge `Conflit` | Bloque avant export |

### 2.3 Conventions de nommage

- Clip canonique : `YYYY-MM-DD.mp4`
- Versions additionnelles : `YYYY-MM-DD_v2.mp4`, `YYYY-MM-DD_v3.mp4`… (incrément monotone `max + 1`).
- Regex : `^(\d{4}-\d{2}-\d{2})(?:_v(\d+))?\.mp4$` + validation calendaire réelle.
- Rejet strict en écriture/parsing standard de `_v0`, `_v1`, `_v02`, extensions non-`.mp4` et path traversal.
- Compilation : `compilation_YYYY-MM-DD_to_YYYY-MM-DD.mp4`.

---

## 3. Architecture technique & stockage

### 3.1 Stack

- **Mobile** : React Native / Expo *custom dev build* (TypeScript strict, zéro `any` implicite).
- **Base locale** : `expo-sqlite` via l'abstraction `SqlDriver` (testée sous `bun:sqlite` SQLite `3.51.0`).
- **Média natif** :
  - **iOS** : **AVFoundation** (`AVMutableComposition`, `AVAssetExportSession`, `AVAssetWriter` + `CoreImage`/`CGAffineTransform` zoom/pan + piste silence PCM 48 kHz stéréo).
  - **Android** : **Media3 Transformer** (`EditedMediaItem`, `ClippingConfiguration`, `Presentation`, `ScaleAndRotateTransformation`, `Composition`).
- **Sécurité / Auth** : OAuth 2.0 PKCE + Keychain (iOS) / Keystore (Android). Jamais de secrets dans SQLite ni dans les logs.

### 3.2 Stratégie `staging -> commit`

1. Écrire les sorties média ou téléchargements dans `cacheDir/staging/`.
2. Vérifier `sha256`, `sizeBytes > 0`, `durationMs`.
3. Copier atomiquement vers le dossier utilisateur sans écraser une cible existante.
4. Nettoyer le fichier de staging dans un bloc `finally`.
5. **Android SAF** : `takePersistableUriPermission(READ | WRITE)`.
6. **iOS** : résolution `bookmarkData`, `startAccessingSecurityScopedResource()` / `defer { stopAccessingSecurityScopedResource() }`, `NSFileCoordinator`.

---

## 4. Modèle de données SQLite (migrations v1 + v2)

### v1 — `initial_schema`

- `cloud_providers` : `id` (`'kdrive'|'gdrive'`), `priority`, `enabled`, `root_folder_id`, `root_folder_path`, `account_email`, `connected_at`, `last_sync_at`, `status` (`'disconnected'|'ok'|'error'|'auth_required'`).
- `days` : `date_iso`, `selected_clip_id`, `needs_selection`, `selection_confirmed_at`, `updated_at`.
- `clips` : `id`, `date_iso`, `version_num`, `filename`, `source_type`, `duration_ms`, `sha256`, `remote_sha256`, `size_bytes`, `remote_size_bytes`, `local_uri`, `is_local`, `remote_provider`, `remote_file_id`, `remote_path`, `remote_etag`, `is_remote`, `meta_conflict`, `created_at`, `updated_at`, `UNIQUE(date_iso, version_num)`.
- `sync_jobs` : `id`, `idempotency_key UNIQUE`, `type`, `clip_id`, `date_iso`, `primary_provider`, `fallback_provider`, `active_provider`, `status`, `attempts`, `next_run_at`, `last_error`, `created_at`, `updated_at`.

### v2 — `journal_settings`

- `journal_settings` : ligne unique (`id = 1 CHECK (id = 1)`), `orientation_mode` (`'portrait'|'landscape'`), `target_width`, `target_height`, `fps` (30), `audio_sample_rate` (48000), `audio_channels` (2), `root_folder_label`, `updated_at`.

---

## 5. Pipeline média natif (normalisation commune)

| Paramètre | Portrait (défaut) | Paysage |
| --- | --- | --- |
| Conteneur | MP4 (`+faststart` / optimizeForNetworkUse) | MP4 (`+faststart`) |
| Codec vidéo | H.264 (`yuv420p`) | H.264 (`yuv420p`) |
| Résolution | `1080 × 1920` (9:16) | `1920 × 1080` (16:9) |
| Cadence | `30 fps` | `30 fps` |
| Audio | AAC stéréo `48 kHz` (`128 kbps` clip, `192 kbps` compilation) | AAC stéréo `48 kHz` |
| Photo 1 s | `scale` aspect-fill + `crop` centré (aucune déformation) + léger zoom `1.00 → 1.12` + piste silence | idem |
| Vidéo 1 s | Trim `[startSec, startSec + 1.0]` avec audio ambiant conservé (silence généré si vidéo muette) | idem |

---

## 6. Moteur de synchronisation (`kDrive → Google Drive`)

- Priorité 1 : `kdrive`. Priorité 2 (fallback) : `gdrive` (scope `drive.file`).
- `401/403` → `cloud_providers.status = 'auth_required'`, notification, fallback contrôlé vers `gdrive` si activé.
- Erreurs transitoires (`timeout`, `5xx`, réseau) → backoff `min(3600s, 2^attempts * 5s + jitter)`, bascule `gdrive` au seuil configuré (défaut : 3 tentatives).
- Idempotence via `sync_jobs.idempotency_key` et comparaison `sha256` / `sizeBytes` avant tout upload.

---

## 7. Hypothèses cloud encore à vérifier avant Sprint 4

- **kDrive (Infomaniak)** : version exacte de l'API (`v2` vs `v3`), endpoint de découverte du `drive_id`, scopes OAuth 2.0 PKCE exacts, présence d'un `sha256` dans le listing, seuil d'upload chunké.
- **Google Drive** : Client IDs OAuth PKCE séparés iOS et Android, champs checksum (`sha256Checksum` vs `md5Checksum`) selon version Drive v3.

---

## 8. Plan de livraison

1. **Sprint 1** — Socle Bun + TS strict, domaine pur, migrations SQLite v1, tests.
2. **Sprint 1b & Sprint 2** — Profil vidéo paramétrable, migration SQLite v2 (`journal_settings`), driver `expo-sqlite`, ponts natifs SAF/bookmark, pipeline média natif AVFoundation/Media3, use cases création & compilation, tests.
3. **Sprint 3** — UI Journal & Versions (Expo custom dev build).
4. **Sprint 4** — OAuth PKCE Keychain/Keystore, adapters API `kdrive`/`gdrive`, worker de sync, export compilation.
