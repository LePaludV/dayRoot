# Day Root 0.5.0

Application mobile **iOS et Android** de journal vidéo quotidien (**1 seconde par jour**, journal unique continu), conçue **local-first** et souveraine :

- **Dossier local choisi par l'utilisateur** (Android SAF avec permission persistante ; iOS *security-scoped bookmark*).
- **Versioning sans perte** (`YYYY-MM-DD.mp4`, puis `_v2`, `_v3`… sans écrasement silencieux, sélection explicite du clip actif).
- **Pipeline média natif dédié** (**AVFoundation** sur iOS, **Media3** sur Android — sans `ffmpeg-kit`).
- **Orientation paramétrable** (portrait `1080×1920` ou paysage `1920×1080`, normalisé H.264 `yuv420p` 30 fps + AAC 48 kHz stéréo).
- **Synchronisation cloud API** par priorité **kDrive (Infomaniak)** → **Google Drive** (fallback, scope minimal `drive.file`).
- **Repérage `CLOUD_ONLY`** sans téléchargement massif automatique de l'historique.

## Sauvegarde et restauration en v0.5

Dans **Réglages → Sauvegardes**, choisir **Créer une archive ZIP**. Android demande un dossier de destination et iOS ouvre le partage. Conserver une copie dans un emplacement sûr, distinct du journal.

- Le ZIP **non chiffré** contient les MP4 locaux, les versions actives, le thème, l’orientation et le rappel. Les jetons de connexion sont exclus. Télécharger au préalable les vidéos présentes uniquement dans le cloud.
- Le format DayRoot-1 accepte jusqu’à 30 000 vidéos, 128 Mio par fichier et 4 Go de vidéos au total. Prévoir de l’espace libre pour les copies temporaires.
- Tester **Restaurer une archive ZIP** dans un dossier vide avant de déplacer les originaux. Day Root vérifie les fichiers et leurs empreintes SHA-256 avant confirmation. Les versions déjà présentes sont ignorées et les collisions sont renommées. Les préférences et sélections sauvegardées sont réappliquées.
- En cas de conflit cloud, ouvrir le détail pour prévisualiser la vidéo locale, puis choisir **Garder les deux versions**. Sélectionner ensuite le clip actif dans la journée.
- Pour changer de compte, déconnecter le fournisseur puis le reconnecter. La déconnexion retire les liens distants du journal et les jetons locaux sans supprimer les vidéos.
- Après connexion, la synchronisation en arrière-plan est facultative. L’intervalle demandé est de 60 minutes au minimum. Le système décide du déclenchement. Reconstruire le client natif pour cette version.

## Connexion des comptes

- **Google Drive sur Android** utilise le [sélecteur de compte Google Play](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationClient). Activer Google Drive API dans le projet Google Cloud, configurer l’écran de consentement et créer un client OAuth Android pour `com.souverain.dayroot` avec le SHA-1 du certificat de l’APK. Vérifier chaque signature avec `apksigner verify --print-certs chemin.apk`. Si le projet est en test, ajouter le compte aux testeurs. L’émulateur doit inclure Google Play.
- **kDrive** propose le numéro du disque et un [jeton personnel Infomaniak](https://faq.infomaniak.com/2581) lorsque les deux paramètres OAuth ne sont pas renseignés ensemble. Limiter le jeton à kDrive, autoriser la lecture et l’écriture. Le téléphone vérifie la lecture de la racine puis conserve le jeton dans son stockage sécurisé. Pour le révoquer, utiliser le Manager Infomaniak.
- Pour les versions configurées avec OAuth, voir [.env.example](.env.example). Les variables publiques de dépôt GitHub Actions sont `EXPO_PUBLIC_KDRIVE_CLIENT_ID`, `EXPO_PUBLIC_KDRIVE_DRIVE_ID` et `EXPO_PUBLIC_GDRIVE_CLIENT_ID` (client navigateur hors Android). Ne jamais y placer de jeton ni de secret.

## Utilisation quotidienne

- **Ajouter une seconde** affiche ensemble les photos et vidéos de la journée du journal, selon l’heure locale de prise de vue. **Filmer** ouvre la caméra en mode vidéo. Si le média est absent, utiliser **Parcourir toute la galerie**, notamment si la date manque ou si l’accès est limité.
- **Réglages → Rappel quotidien** active une notification locale, initialement désactivée. L’heure proposée est 20 h. Toucher l’heure pour ouvrir le sélecteur du téléphone et valider le nouvel horaire. L’heure réelle dépend des restrictions de batterie du téléphone.
- Les rappels ignorent les dates pour lesquelles le journal connaît au moins un clip local ou distant. Les modifications externes ne sont prises en compte qu’après réindexation. Android reprogramme le rappel au redémarrage et lors des changements de fuseau. Sur iOS, ouvrir le journal au moins tous les 60 jours pour renouveler les rappels.
- Le calendrier indique le nombre de jours filmés depuis le début du journal, la série en cours et la plus longue série. Chaque jour compte une seule fois. Les dates futures sont exclues. Si aujourd’hui est vide, la série reste active jusqu’à minuit.
- **Lire le mois** enchaîne les versions actives disponibles localement sans générer de film. Les conflits et les versions en attente de sélection sont ignorés. Pour revoir une seule seconde en boucle, ouvrir sa journée puis choisir **Lire en plein écran**.
- Toucher le mois en haut du journal, puis le titre du sélecteur pour choisir une année par groupe de douze.
- Les rappels nécessitent de reconstruire le client natif après mise à jour.

## Apparence

Dans **Réglages → Apparence**, choisir **Système** pour suivre automatiquement le téléphone (par défaut), **Clair** ou **Sombre**. Le changement est immédiat et le choix reste enregistré sur cet appareil.

## Sauvegarde et récupération en v0.3

**Sur le même appareil**, choisir le dossier contenant les MP4 du journal pour reconstruire le calendrier. Les fichiers restent dans le dossier choisi.

**Sur un nouvel appareil**, choisir un dossier local, connecter les mêmes comptes, puis ouvrir les réglages.

1. Utiliser **Actualiser le cloud** et attendre la fin de l’inventaire. Les transferts déjà en attente peuvent aussi démarrer.
2. Choisir **Restaurer les clips manquants**. Vérifier le nombre de fichiers, le volume estimé et l’espace disponible avant de confirmer. La taille de certains fichiers distants peut être inconnue. La mesure d’espace concerne le stockage de l’application, le dossier choisi peut avoir un autre quota.
3. Vérifier le calendrier et sélectionner les versions actives pour les jours qui en ont plusieurs. La sauvegarde couvre les MP4. Les préférences et les sélections locales ne sont pas transférées.
4. **Sauvegarder les clips locaux** ajoute à la file les fichiers locaux absents du cloud, y compris ceux réindexés depuis un ancien dossier. Les nouvelles créations sont déjà mises en attente automatiquement. Les conflits sont exclus.

L’application vérifie la file au retour au premier plan et toutes les 15 secondes pendant son utilisation. Les transferts interrompus sont remis en attente au lancement. Le téléchargement passe par un fichier temporaire avec contrôle de durée, de taille et de SHA-256 quand le fournisseur communique ces données.

**Configuration requise** — voir [.env.example](.env.example) et les étapes de vérification ci-dessous. Reconstruire l’APK après configuration. Sans identifiants OAuth, le journal fonctionne localement. Les tests cloud utilisent des doublures. Avant de confier de vrais souvenirs au service, tester le cycle de sauvegarde et de restauration sur un dossier distinct avec chaque fournisseur.

## Films et stockage

L’écran **Film** affiche la progression lorsque le moteur natif la fournit. Annuler interrompt le montage. Enregistrer une copie dans la galerie est disponible sur Android 10 ou plus récent et prévu sur iOS avec autorisation d’ajout à Photos. Le partage reste accessible séparément.

**Réglages → Vider le cache** efface les films de prévisualisation et les fichiers temporaires identifiés de plus de 24 heures dans le dossier privé `staging`. Enregistrer les films souhaités avant de vider le cache. Les clips du journal et les copies de la galerie restent en place.

## Créer un souvenir

- Choisir une date dans le calendrier, puis importer un média ou ouvrir la caméra du téléphone.
- Pour une vidéo, déplacer le curseur sur les vignettes, ajuster le début par pas de 0,1 s ou de 1/30 s et lire la seconde en boucle. Le son peut être coupé.
- Pincer pour zoomer ou utiliser les boutons, puis déplacer le cadre. Pour une photo, choisir une image fixe ou un zoom animé.
- Ouvrir une journée pour prévisualiser ses versions et choisir celle qui figurera dans le film.
- Sélectionner un mois, une année ou deux dates incluses, vérifier les clips, générer le film et le lire avant de le partager via le menu système.

Les modifications Media3 et AVFoundation nécessitent de reconstruire le client natif. Sur Android, utiliser `bun run android` puis `bun run start` pour les sessions suivantes. Expo Go ne contient pas le module de montage.

## Stack & décisions validées

| Domaine | Choix validé |
| --- | --- |
| Runtime / Outillage dev & CI | **Bun `1.5.0`**, TypeScript et Biome |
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

## Installation et contrôles

Utiliser Bun 1.5.0 et Node 22.22.0 pour reproduire la CI. Les modules locaux nécessitent un build natif Expo.

```bash
bun install --frozen-lockfile
bun run verify   # TypeScript strict, Biome et tests Bun
bun run check    # TypeScript seul
bun run lint     # Biome seul
bun run fmt      # Réécrit les fichiers TypeScript
bun test
```

## Téléphone et émulateur Android avec Expo 58

Le QR code de `bun run start` ouvre le **client de développement Day Root**. Expo Go ne contient ni le module de découpe Media3 ni le module de stockage SAF. Installer le client une première fois et le reconstruire après chaque modification native ou changement de SDK.

1. Avec nvm, exécuter `nvm install` puis `nvm use` à la racine pour charger la version de `.nvmrc`.
2. Démarrer l’émulateur ou connecter le téléphone en USB avec le débogage Android activé.
3. Lancer `bun run android --device` et sélectionner l’appareil. Le client et Metro démarrent ensemble.
4. Pour les sessions suivantes, lancer `bun run start`. Sur le téléphone, ouvrir le QR code avec Day Root sur le même réseau Wi-Fi. Sur l’émulateur, appuyer sur `a` dans Metro.

### Diagnostic de la découpe

Avec un seul appareil connecté, lancer `bun run logs:android` et reproduire l’import. Avec plusieurs appareils, préciser la cible, par exemple `ANDROID_SERIAL=emulator-5554 bun run logs:android` après vérification par `adb devices`.

Tester une vidéo de trois secondes enregistrée sur l’émulateur, avec audio AMR 8 kHz si disponible. Exporter d’abord à 0 s puis à 1 s. Les lignes `DayRootMedia` indiquent la plage demandée puis la durée mesurée. Vérifier que le clip apparaît dans le calendrier et que le son est conservé. La tolérance reste de 800 à 1 200 ms. Pour une erreur, partager seulement les lignes pertinentes, en masquant les chemins privés.

## Builds depuis une copie propre

Les projets générés à la racine sont ignorés. Les sources Swift, Kotlin, Gradle et le podspec de `modules/day-root-native` sont indispensables. Après une modification native, reconstruire le client avant de tester.

- Android utilise le JDK 17 et le SDK Android 37. Définir `ANDROID_HOME` et `JAVA_HOME`.
- iOS cible la version 16.4 minimum. Installer Xcode avec le SDK iOS et CocoaPods, puis valider la licence Xcode.
- La [CI](.github/workflows/verify.yml) vérifie les deux bundles et compile aussi la version iOS pour simulateur sans signature.

### Télécharger l’APK Android depuis GitHub

Après chaque push sur `main` ou lancement manuel sur cette branche, la CI attend la réussite de `verify` puis construit un APK ARM64 autonome avec la signature de test du projet Expo. Ouvrir **Actions → Vérifications**, choisir l’exécution du push et télécharger **DayRoot-Android-arm64-…** dans **Artifacts**. Extraire `DayRoot-arm64.apk` du ZIP. L’archive reste disponible 14 jours. Les autres branches et les pull requests conservent la compilation Android de débogage.

```bash
node_modules/.bin/expo prebuild --no-install --platform android
(cd android && NODE_ENV=development ./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a)
bun run android
```

```bash
node_modules/.bin/expo prebuild --no-install --platform ios
(cd ios && pod install)
bun run ios
```

## Vérification fonctionnelle

1. Ouvrir un dossier de test contenant `2026-12-21.mp4` et `2026-12-21_v2.mp4`. Vérifier les deux versions, sélectionner la seconde puis relancer sans réseau.
2. Ajouter un clip, relancer et vérifier le fichier, le calendrier et la sélection conservée. Sur Android, choisir un fournisseur SAF qui autorise la relecture et le renommage.
3. Changer de dossier dans les réglages. Vérifier que les nouvelles écritures vont dans le dossier sélectionné.
4. Pour tester le cloud, copier [.env.example](.env.example) dans `.env.local`, renseigner les identifiants publics et enregistrer le retour `dayroot://oauth` uniquement pour les clients navigateur compatibles. Sur Android, suivre les indications Google Play ci-dessus. Ne jamais placer de secret dans `EXPO_PUBLIC_*`. Relancer Metro.
5. Vérifier l’annulation, la connexion, le scan distant, un transfert et le renouvellement par fournisseur avec des comptes de test. Les autorisations et URI acceptées par chaque fournisseur restent à confirmer sur appareil.

Le démarrage relit les clips locaux et vérifie leurs empreintes. Le coût de cette opération reste à mesurer sur un long historique. Le scan local conserve les états distants hors ligne. Un scan distant est planifié à la connexion et au démarrage pour les comptes connectés, avec dédoublonnage par heure au démarrage.

## Documentation du projet

- [Spécification fonctionnelle et technique (v1.1)](docs/SPEC.md)
- [Rapport Sprint 1 — Socle domaine pur & SQLite](docs/sprints/sprint-1.md)
- [Rapport Sprint 1b & Sprint 2 — Expo/SQLite, stockage natif & pipeline média](docs/sprints/sprint-2.md)
- [Rapport Sprint 3 — UI Journal & Versions](docs/sprints/sprint-3.md)
- [Rapport Sprint 4 — Sync API, OAuth PKCE & worker](docs/sprints/sprint-4.md)
- [Rapport Sprint 5 — Câblage Expo & modules natifs iOS/Android](docs/sprints/sprint-5.md)

## Historique des sprints

Ces jalons décrivent les composants développés. Les validations sur appareil et avec les services cloud restent à effectuer.

- [x] **Sprint 1** — Socle Bun + TS strict, domaine pur, parser/versioning, états jour, `SyncEngine`, migrations SQLite v1, tests.
- [x] **Sprint 1b & Sprint 2** — Profil vidéo paramétrable, migration SQLite v2 (`journal_settings`), driver `expo-sqlite`, ponts natifs SAF/bookmark, pipeline média natif AVFoundation/Media3, use cases création & compilation, tests.
- [x] **Sprint 3** — UI Journal & Versions (ViewModels purs, `JournalController`, écrans React Native, confirmation suppression, pré-flight compilation, réglages orientation).
- [ ] **Sprint 4** — OAuth PKCE Keychain/Keystore, client HTTP résilient, adapters API `kdrive` et `gdrive` (`drive.file`), worker `SyncWorker` *single-flight*, tests d'intégration bout-en-bout.
- [ ] **Sprint 5** — Câblage Expo (`App.tsx`, `bootstrap.ts`, `OnboardingScreen`, OAuth token exchange/refresh, `ExpoFileTransferAdapter`) et modules natifs Swift (AVFoundation + Bookmark) / Kotlin (Media3 + SAF + Gradle).
