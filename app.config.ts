/**
 * Configuration du client de développement Expo de Day Root.
 *
 * Décisions validées (v1.1) :
 * - Base locale : `expo-sqlite` (via `ExpoSqlDriver`).
 * - Média natif : module local `./modules/day-root-native` (**AVFoundation** iOS / **Media3** Android).
 * - Stockage local : Android SAF / iOS Security-Scoped Bookmark dans `./modules/day-root-native`.
 * - Orientation : paramétrable par l'utilisateur (`journal_settings` en SQLite).
 * - Scope Google Drive : `https://www.googleapis.com/auth/drive.file`.
 */
export interface AppConfigManifest {
  readonly name: string;
  readonly icon: string;
  readonly slug: string;
  readonly version: string;
  readonly scheme: string;
  readonly orientation: 'portrait';
  readonly plugins: readonly (string | [string, object])[];
  readonly ios: {
    readonly userInterfaceStyle: 'automatic';
    readonly bundleIdentifier: string;
    readonly supportsTablet: boolean;
    readonly infoPlist: Readonly<Record<string, string | boolean>>;
  };
  readonly android: {
    readonly adaptiveIcon: { readonly foregroundImage: string; readonly backgroundColor: string };
    readonly package: string;
    readonly versionCode: number;
    readonly permissions: readonly string[];
  };
}

const config: AppConfigManifest = {
  name: 'Day Root',
  slug: 'day-root',
  icon: './assets/brand/icon.png',
  version: '0.5.0',
  scheme: 'dayroot',
  orientation: 'portrait',
  plugins: [
    [
      'expo-media-library',
      {
        granularPermissions: ['photo', 'video'],
        photosPermission: 'Affiche les photos et vidéos de la journée choisie.',
      },
    ],
    'expo-background-task',
    'expo-dev-client',
    'expo-sqlite',
    ['expo-build-properties', { ios: { deploymentTarget: '16.4' } }],
  ],
  ios: {
    userInterfaceStyle: 'automatic',
    bundleIdentifier: 'com.souverain.dayroot',
    supportsTablet: false,
    infoPlist: {
      NSCameraUsageDescription:
        'Capture une seconde vidéo ou une photo pour ton journal quotidien.',
      NSMicrophoneUsageDescription:
        "Enregistre l'audio ambiant de tes clips quotidiens d'une seconde.",
      NSPhotoLibraryUsageDescription:
        'Permet d’importer des photos ou vidéos existantes dans ton journal.',
      NSPhotoLibraryAddUsageDescription:
        'Permet d’exporter la compilation vidéo finale dans ta galerie.',
      LSSupportsOpeningDocumentsInPlace: false,
      UIFileSharingEnabled: false,
    },
  },
  android: {
    package: 'com.souverain.dayroot',
    versionCode: 5,
    adaptiveIcon: {
      foregroundImage: './assets/brand/adaptive.png',
      backgroundColor: '#FBF0D2',
    },
    permissions: [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.INTERNET',
    ],
  },
};

export default config;
