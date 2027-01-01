import { KDriveLogin } from './src/ui/KDriveLogin.tsx';
import { validateKDrive, googleToken } from './src/infra/auth/mobileDrive.ts';
import * as Library from 'expo-media-library/legacy';
import type { MediaChoice } from './src/ui/DayMedia.tsx';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { syncTask, setBackground } from './src/app/background.ts';
import { confirm } from './src/app/backup.ts';
import { DayRootLogo } from './src/ui/DayRootLogo.tsx';
import { ThemeProvider, useTheme } from './src/ui/ThemeProvider.tsx';
import { friendlyError } from './src/presentation/dailyJournal.ts';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { File } from 'expo-file-system';
import { authorize } from './src/infra/auth/authorize.ts';
import {
  createGoogleDriveOAuthConfig,
  createKDriveOAuthConfig,
  OAuthTokenClient,
} from './src/infra/auth/oauthClient.ts';
import { KeychainTokenStore } from './src/infra/auth/secureTokenStore.ts';
import * as ImagePicker from 'expo-image-picker';
import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Platform, StatusBar, StyleSheet, Text, View } from 'react-native';

import { bootstrapApp, type BootstrappedApp } from './src/app/bootstrap.ts';
import { assertDateIso } from './src/domain/filename.ts';
import type { OrientationMode } from './src/domain/mediaProfile.ts';
import type { CloudProviderId, DateIso, SourceType } from './src/domain/models.ts';
import { ExpoFileTransferAdapter, toExpoUri } from './src/infra/cloud/expoFileTransfer.ts';
import type { HttpFetchLike } from './src/infra/cloud/httpClient.ts';
import type { DayRootMediaNativeModule } from './src/infra/media/nativeMediaBridge.ts';
import type { DayRootStorageNativeModule } from './src/infra/storage/nativeBridge.ts';
import { AppShell } from './src/ui/AppShell.tsx';
import { OnboardingScreen } from './src/ui/screens/OnboardingScreen.tsx';
import { themedStyles, SPACING } from './src/ui/theme.ts';

interface RootFolderPickerNative {
  pickRootFolder(): Promise<{ readonly rootRef: string; readonly label: string } | null>;
}

const ROOT_REF_STORAGE_KEY = 'dayroot.storage.root_ref';
const ROOT_LABEL_STORAGE_KEY = 'dayroot.storage.root_label';
const DEFAULT_ROOT_FOLDER_NAME = '1SE-Souverain';

function todayIsoLocal(): DateIso {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return assertDateIso(`${y}-${m}-${d}`);
}

const platformFetch: HttpFetchLike = async (url, init) => {
  const response = await fetch(url, {
    method: init?.method ?? 'GET',
    ...(init?.headers !== undefined ? { headers: init.headers } : {}),
    ...(init?.body !== undefined ? { body: init.body } : {}),
  });
  return {
    ok: response.ok,
    status: response.status,
    text: () => response.text(),
    json: () => response.json(),
    arrayBuffer: () => response.arrayBuffer(),
  };
};

const oauthConfigs = {
  kdrive: createKDriveOAuthConfig(process.env.EXPO_PUBLIC_KDRIVE_CLIENT_ID ?? ''),
  gdrive: createGoogleDriveOAuthConfig(process.env.EXPO_PUBLIC_GDRIVE_CLIENT_ID ?? ''),
};

function androidGoogle(expired: string | null) {
  const google = requireOptionalNativeModule<{
    authorize: (expired: string | null) => Promise<string | null>;
  }>('DayRootGoogle');
  if (!google) throw Error('Mets à jour le client Android pour connecter Google Drive.');
  return googleToken((token) => google.authorize(token), expired);
}

function showError(error: unknown) {
  Alert.alert('Day Root', friendlyError(error));
}

type MediaModule = { firstFrameMs?: (uri: string) => Promise<number> } & DayRootMediaNativeModule &
  import('./src/ui/AppShell.tsx').FilmControls;
type StorageModule = DayRootStorageNativeModule & RootFolderPickerNative;

let liveApp: BootstrappedApp | null = null;
let opening: Promise<BootstrappedApp> | null = null;
async function openJournal(
  selectedRootRef: string,
  db: SQLite.SQLiteDatabase,
  storageModule: StorageModule,
  mediaModule: MediaModule,
) {
  const task = opening ?? buildJournal(selectedRootRef, db, storageModule, mediaModule);
  opening = task;
  try {
    return await task;
  } finally {
    if (opening === task) opening = null;
  }
}
async function buildJournal(
  selectedRootRef: string,
  db: SQLite.SQLiteDatabase,
  storageModule: StorageModule,
  mediaModule: MediaModule,
) {
  const fileTransfer = new ExpoFileTransferAdapter({
    readBytes: async (uri) => {
      const token = await storageModule.beginScopedAccess(selectedRootRef);
      try {
        return await new File(uri).bytes();
      } finally {
        await storageModule.endScopedAccess(token);
      }
    },
    writeBytes: async (uri, bytes) => new File(uri).write(bytes),
  });

  return bootstrapApp(
    {
      rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
      rootRef: selectedRootRef,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      // À renseigner via app.config.ts / variables d'environnement EXPO_PUBLIC_*
      kdriveClientId: oauthConfigs.kdrive.clientId,
      kdriveApi: {
        baseUrl: process.env.EXPO_PUBLIC_KDRIVE_API_BASE_URL ?? 'https://api.infomaniak.com/2',
        driveId: process.env.EXPO_PUBLIC_KDRIVE_DRIVE_ID ?? '',
      },
      gdriveClientId: oauthConfigs.gdrive.clientId,
    },
    {
      database: db,
      secureStore: SecureStore,
      storageModule,
      mediaModule,
      fileTransfer,
      fetchImpl: platformFetch,
      ...(Platform.OS === 'android'
        ? { refreshGoogle: (_, tokens) => androidGoogle(tokens.accessToken) }
        : {}),
    },
  );
}
TaskManager.defineTask(syncTask, async () => {
  try {
    const root = await SecureStore.getItemAsync(ROOT_REF_STORAGE_KEY);
    if (!root) return BackgroundTask.BackgroundTaskResult.Failed;
    if (!liveApp) {
      const storage = requireOptionalNativeModule<StorageModule>('DayRootStorage');
      const media = requireOptionalNativeModule<MediaModule>('DayRootMedia');
      if (!storage || !media) return BackgroundTask.BackgroundTaskResult.Failed;
      liveApp = await openJournal(
        root,
        await SQLite.openDatabaseAsync('dayroot.db'),
        storage,
        media,
      );
    }
    const app = liveApp;
    if (!app.syncWorker.isRunning() && AppState.currentState !== 'active') {
      const accounts = (await app.repo.listProviders()).filter(
        (p) => p.enabled && p.status === 'ok',
      );
      if (accounts.length) {
        for (const provider of accounts)
          await app.syncWorker.enqueueRemoteScan(
            provider.id,
            String(Math.floor(Date.now() / 3600000)),
          );
        const result = await app.syncWorker.runOnce();
        if (result.failed || result.retried) return BackgroundTask.BackgroundTaskResult.Failed;
      }
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export default function App() {
  return (
    <ThemeProvider>
      <ThemedApp />
    </ThemeProvider>
  );
}

function ThemedApp() {
  const { mode, colors } = useTheme();
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
        <Journal />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Journal() {
  const styles = sheets[useTheme().mode];
  const storageModule = requireOptionalNativeModule<StorageModule>('DayRootStorage');
  const mediaModule = requireOptionalNativeModule<MediaModule>('DayRootMedia');
  if (!storageModule || !mediaModule) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>
          Ouvre ce projet avec le client de développement Day Root. Expo Go ne contient pas les
          modules de stockage et de découpe vidéo.
        </Text>
      </View>
    );
  }
  return <JournalApp storageModule={storageModule} mediaModule={mediaModule} />;
}

function JournalApp({
  storageModule,
  mediaModule,
}: {
  storageModule: StorageModule;
  mediaModule: MediaModule;
}) {
  const styles = sheets[useTheme().mode];
  const [today, setToday] = useState(todayIsoLocal);
  const [foreground, setForeground] = useState(0);
  useEffect(() => {
    const tick = () => setToday(todayIsoLocal());
    const timer = setInterval(tick, 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        tick();
        setForeground((n) => n + 1);
      }
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  const [runtime, setRuntime] = useState<BootstrappedApp | null>(null);
  const [rootRef, setRootRef] = useState<string | null>(null);
  const [rootLabel, setRootLabel] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<OrientationMode>('portrait');
  const [connectedProviders, setConnectedProviders] = useState<readonly CloudProviderId[]>([]);
  const [personalLogin, setPersonalLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [database] = useState(() => SQLite.openDatabaseAsync('dayroot.db'));

  // Le lecteur et les vignettes iOS lisent les fichiers après la fin du scan.
  useEffect(() => {
    if (Platform.OS !== 'ios' || !runtime || !rootRef) return;
    const access = storageModule.beginScopedAccess(rootRef).catch((error) => {
      showError(error);
      return null;
    });
    return () => {
      void access
        .then((token) => (token === null ? undefined : storageModule.endScopedAccess(token)))
        .catch(showError);
    };
  }, [runtime, rootRef, storageModule]);

  const [syncing, setSyncing] = useState(0);
  const runSync = useCallback(async (app: BootstrappedApp, scan = false) => {
    setSyncing((n) => n + 1);
    try {
      if (scan) {
        for (const provider of await app.repo.listProviders()) {
          if (provider.enabled && provider.status === 'ok')
            await app.syncWorker.enqueueRemoteScan(provider.id, String(Date.now()));
        }
      }
      await app.syncWorker.drain(() => setRevision((v) => v + 1));
      const providers = await app.repo.listProviders();
      setConnectedProviders(
        providers.filter((p) => p.enabled && p.status === 'ok').map((p) => p.id),
      );
    } finally {
      setSyncing((n) => n - 1);
      if (scan) setRevision((v) => v + 1);
    }
  }, []);

  const initRuntime = useCallback(
    async (selectedRootRef: string, initialOrientation?: OrientationMode) => {
      setLoading(true);
      const db = await database;
      const app = await openJournal(selectedRootRef, db, storageModule, mediaModule);
      liveApp = app;
      if (initialOrientation !== undefined) {
        await app.controller.setOrientation(initialOrientation);
        setOrientation(initialOrientation);
      } else {
        const settings = await app.repo.getSettings();
        if (settings !== null) {
          setOrientation(settings.orientationMode);
        }
      }
      const providers = await app.repo.listProviders();
      setConnectedProviders(providers.filter((p) => p.status === 'ok').map((p) => p.id));
      setRuntime(app);
      if (providers.some((p) => p.enabled && p.status === 'ok')) {
        void runSync(app).catch(showError);
      }
    },
    [database, mediaModule, storageModule, runSync],
  );

  useEffect(() => {
    void (async () => {
      try {
        const [savedRef, savedLabel] = await Promise.all([
          SecureStore.getItemAsync(ROOT_REF_STORAGE_KEY),
          SecureStore.getItemAsync(ROOT_LABEL_STORAGE_KEY),
        ]);
        if (savedRef !== null) {
          setRootRef(savedRef);
          setRootLabel(savedLabel ?? DEFAULT_ROOT_FOLDER_NAME);
          await initRuntime(savedRef);
        }
      } catch (error) {
        showError(error);
      } finally {
        setLoading(false);
      }
    })();
  }, [initRuntime]);

  // Reprend la file de synchronisation quand l'application revient au premier plan.
  useEffect(() => {
    if (runtime === null) {
      return;
    }
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && connectedProviders.length > 0) {
        void runSync(runtime).catch(showError);
      }
    });
    const timer = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        connectedProviders.length &&
        !runtime.syncWorker.isRunning()
      ) {
        void runtime.repo
          .listDueJobs(Date.now(), 1)
          .then((jobs) => (jobs.length ? runSync(runtime) : undefined))
          .catch(showError);
      }
    }, 15000);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [runtime, connectedProviders, runSync]);

  const handlePickRootFolder = async () => {
    const picked = await storageModule.pickRootFolder();
    if (picked === null) {
      return;
    }
    if (runtime) {
      setLoading(true);
      runtime.syncWorker.stop();
      try {
        await runtime.syncWorker.waitForIdle();
        await initRuntime(picked.rootRef);
      } catch (error) {
        runtime.syncWorker.resume();
        throw error;
      } finally {
        setLoading(false);
      }
    }
    setRootRef(picked.rootRef);
    setRootLabel(picked.label);
    if (runtime) await saveRoot(picked.rootRef, picked.label);
  };

  const saveRoot = async (ref: string, label: string) => {
    await SecureStore.setItemAsync(ROOT_LABEL_STORAGE_KEY, label);
    await SecureStore.setItemAsync(ROOT_REF_STORAGE_KEY, ref);
  };

  const handlePickMedia = async (choice: MediaChoice) => {
    let sourceType: SourceType;
    let uri: string;
    let duration: number | null;
    if (typeof choice === 'string') {
      const camera = choice === 'camera';
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted)
        throw new Error('Autorise la caméra dans les réglages du téléphone.');
      const launch = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await launch({
        mediaTypes: camera ? 'videos' : ['images', 'videos'],
        quality: 1,
      });
      if (result.canceled || !result.assets[0]) return null;
      const asset = result.assets[0];
      sourceType = camera || asset.type === 'video' ? 'video' : 'photo';
      uri = asset.uri;
      duration = asset.duration ?? null;
    } else {
      sourceType = choice.mediaType === 'video' ? 'video' : 'photo';
      uri =
        Platform.OS === 'ios'
          ? ((await Library.getAssetInfoAsync(choice)).localUri ?? '')
          : choice.uri;
      if (!uri) throw Error('Média inaccessible. Télécharge-le sur le téléphone puis réessaie.');
      duration = choice.duration > 0 ? choice.duration * 1000 : null;
    }
    const offsetMs =
      sourceType === 'video' && Platform.OS === 'android'
        ? ((await mediaModule.firstFrameMs?.(uri)) ?? 0)
        : 0;
    return {
      uri,
      sourceType,
      durationMs: duration == null ? null : Math.max(0, duration - offsetMs),
      offsetMs,
    };
  };

  const handleConnectProvider = async (provider: CloudProviderId) => {
    if (runtime && (await runtime.repo.getProvider(provider))?.status === 'ok') {
      if (
        !(await confirm(
          'Déconnecter ce compte ?',
          'Les copies distantes disparaîtront du calendrier jusqu’à la reconnexion. Les fichiers locaux et distants sont conservés.',
          'Déconnecter',
        ))
      )
        return;
      runtime.syncWorker.stop();
      try {
        await runtime.syncWorker.waitForIdle();
        await runtime.tokenStore.clearTokens(provider);
        await runtime.repo.disconnect(provider);
        setConnectedProviders((list) => list.filter((p) => p !== provider));
        setRevision((n) => n + 1);
        if (connectedProviders.length === 1) await setBackground(false);
      } finally {
        runtime.syncWorker.resume();
      }
      return;
    }
    if (
      provider === 'kdrive' &&
      (!process.env.EXPO_PUBLIC_KDRIVE_DRIVE_ID?.trim() || !oauthConfigs.kdrive.clientId.trim())
    ) {
      setPersonalLogin(true);
      return;
    }
    if (provider === 'gdrive' && Platform.OS === 'android') {
      const token = await androidGoogle(null);
      if (!token) return;
      await (runtime?.tokenStore ?? new KeychainTokenStore(SecureStore)).saveTokens(
        provider,
        token,
      );
      await finishConnection(provider);
      return;
    }
    const config = oauthConfigs[provider];
    if (!config.clientId.trim())
      throw new Error(
        'Ce compte n’est pas configuré dans cette version. Le journal local reste disponible.',
      );
    const client =
      runtime?.oauthClients[provider] ??
      new OAuthTokenClient(config, new KeychainTokenStore(SecureStore), platformFetch);
    const connected = await authorize(config, client, {
      crypto: {
        getRandomValues: (bytes) => Crypto.getRandomValues(bytes),
        sha256: (bytes) => Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes),
      },
      open: async (url, redirect) => {
        const result = await WebBrowser.openAuthSessionAsync(url, redirect);
        return result.type === 'success' ? result.url : null;
      },
    });
    if (!connected) return;
    await finishConnection(provider);
  };

  const login = personalLogin && (
    <KDriveLogin
      cancel={() => setPersonalLogin(false)}
      connect={async (id, token) => {
        await validateKDrive(id, token, platformFetch);
        await (runtime?.tokenStore ?? new KeychainTokenStore(SecureStore)).saveTokens('kdrive', {
          driveId: id,
          accessToken: token,
          refreshToken: null,
          expiresAt: null,
          scope: 'drive',
        });
        runtime?.providers.kdrive.setPersonalDrive(id);
        await finishConnection('kdrive');
      }}
    />
  );

  async function finishConnection(provider: CloudProviderId) {
    setConnectedProviders((current) => [...new Set([...current, provider])]);
    if (runtime) {
      if ((await runtime.repo.getProvider(provider))?.status === 'auth_required')
        await runtime.repo.disconnect(provider);
      const record = await runtime.repo.getProvider(provider);
      if (!record) throw new Error('Fournisseur introuvable.');
      await runtime.repo.upsertProvider({
        ...record,
        enabled: true,
        connectedAt: Date.now(),
        status: 'ok',
        rootFolderId: null,
      });
      setRevision((v) => v + 1);
      await runtime.syncWorker.enqueueRemoteScan(provider, String(Date.now()));
      await runSync(runtime);
    }
  }

  const handleShareCompilation = (stagingUri: string, filename: string) => {
    void (async () => {
      if (!(await Sharing.isAvailableAsync()))
        throw new Error('Partage indisponible sur cet appareil.');
      await Sharing.shareAsync(toExpoUri(stagingUri), {
        mimeType: 'video/mp4',
        dialogTitle: filename,
      });
    })().catch(showError);
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <DayRootLogo size={80} />
        <Text style={styles.message}>Ouverture du journal…</Text>
      </View>
    );
  }

  if (runtime === null || rootRef === null) {
    return (
      <>
        {login}
        <OnboardingScreen
          orientationMode={orientation}
          rootFolderLabel={rootLabel}
          connectedProviders={connectedProviders}
          onPickRootFolder={() => void handlePickRootFolder().catch(showError)}
          onChangeOrientation={(mode) => setOrientation(mode)}
          onConnectProvider={(provider) => void handleConnectProvider(provider).catch(showError)}
          onComplete={() => {
            if (rootRef !== null) {
              void initRuntime(rootRef, orientation)
                .then(() => saveRoot(rootRef, rootLabel ?? DEFAULT_ROOT_FOLDER_NAME))
                .catch(showError)
                .finally(() => setLoading(false));
            }
          }}
        />
      </>
    );
  }

  return (
    <>
      {login}
      <AppShell
        app={runtime}
        root={rootRef}
        revision={revision}
        onJobsQueued={() => {
          if (connectedProviders.length > 0) void runSync(runtime).catch(showError);
        }}
        filmControls={mediaModule}
        maintenance={{
          worker: runtime.syncWorker,
          connected: connectedProviders.length > 0,
          busy: syncing > 0,
          sync: (scan) => runSync(runtime, scan),
        }}
        controller={runtime.controller}
        todayIso={today}
        foreground={foreground}
        onPickMedia={handlePickMedia}
        onSelectRootFolder={() => void handlePickRootFolder().catch(showError)}
        onConnectProvider={(provider) => void handleConnectProvider(provider).catch(showError)}
        onShareCompilation={handleShareCompilation}
      />
    </>
  );
}

const sheets = themedStyles((colors) =>
  StyleSheet.create({
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.bg,
      padding: SPACING.xl,
      gap: SPACING.sm,
    },
    message: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  }),
);
