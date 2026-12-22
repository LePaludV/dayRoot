import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { requireNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { bootstrapApp, type BootstrappedApp } from './src/app/bootstrap.ts';
import { assertDateIso } from './src/domain/filename.ts';
import type { OrientationMode } from './src/domain/mediaProfile.ts';
import type { CloudProviderId, DateIso, SourceType } from './src/domain/models.ts';
import { ExpoFileTransferAdapter } from './src/infra/cloud/expoFileTransfer.ts';
import type { HttpFetchLike } from './src/infra/cloud/httpClient.ts';
import type { DayRootMediaNativeModule } from './src/infra/media/nativeMediaBridge.ts';
import type { DayRootStorageNativeModule } from './src/infra/storage/nativeBridge.ts';
import { AppShell } from './src/ui/AppShell.tsx';
import { OnboardingScreen } from './src/ui/screens/OnboardingScreen.tsx';
import { COLORS, SPACING } from './src/ui/theme.ts';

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

export default function App() {
  const [runtime, setRuntime] = useState<BootstrappedApp | null>(null);
  const [rootRef, setRootRef] = useState<string | null>(null);
  const [rootLabel, setRootLabel] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<OrientationMode>('portrait');
  const [connectedProviders, setConnectedProviders] = useState<readonly CloudProviderId[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const storageModule = requireNativeModule<DayRootStorageNativeModule & RootFolderPickerNative>(
    'DayRootStorage',
  );
  const mediaModule = requireNativeModule<DayRootMediaNativeModule>('DayRootMedia');

  const initRuntime = useCallback(
    async (selectedRootRef: string, initialOrientation?: OrientationMode) => {
      const database = await SQLite.openDatabaseAsync('dayroot.db');
      const fileTransfer = new ExpoFileTransferAdapter({
        readAsBase64Async: (uri) => FileSystem.readAsStringAsync(uri, { encoding: 'base64' }),
        writeAsBase64Async: (uri, base64) =>
          FileSystem.writeAsStringAsync(uri, base64, { encoding: 'base64' }),
      });

      const app = await bootstrapApp(
        {
          rootFolderName: DEFAULT_ROOT_FOLDER_NAME,
          rootRef: selectedRootRef,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          // À renseigner via app.config.ts / variables d'environnement EXPO_PUBLIC_*
          kdriveClientId: process.env.EXPO_PUBLIC_KDRIVE_CLIENT_ID ?? '',
          kdriveApi: {
            baseUrl: process.env.EXPO_PUBLIC_KDRIVE_API_BASE_URL ?? 'https://api.infomaniak.com/2',
            driveId: process.env.EXPO_PUBLIC_KDRIVE_DRIVE_ID ?? '',
          },
          gdriveClientId: process.env.EXPO_PUBLIC_GDRIVE_CLIENT_ID ?? '',
        },
        {
          database,
          secureStore: SecureStore,
          storageModule,
          mediaModule,
          fileTransfer,
          fetchImpl: platformFetch,
        },
      );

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
      setConnectedProviders(
        providers.filter((p) => p.status === 'ok').map((p) => p.id),
      );
      setRuntime(app);
      void app.syncWorker.runOnce();
    },
    [mediaModule, storageModule],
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
        setErrorMessage(error instanceof Error ? error.message : String(error));
      }
    })();
  }, [initRuntime]);

  // Reprend la file de synchronisation quand l'application revient au premier plan.
  useEffect(() => {
    if (runtime === null) {
      return;
    }
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void runtime.syncWorker.runOnce();
      }
    });
    return () => subscription.remove();
  }, [runtime]);

  const handlePickRootFolder = async () => {
    const picked = await storageModule.pickRootFolder();
    if (picked === null) {
      return;
    }
    await Promise.all([
      SecureStore.setItemAsync(ROOT_REF_STORAGE_KEY, picked.rootRef),
      SecureStore.setItemAsync(ROOT_LABEL_STORAGE_KEY, picked.label),
    ]);
    setRootRef(picked.rootRef);
    setRootLabel(picked.label);
  };

  const handlePickMedia = async (sourceType: SourceType): Promise<string | null> => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: sourceType === 'photo' ? 'images' : 'videos',
      quality: 1,
    });
    if (result.canceled || result.assets === null || result.assets.length === 0) {
      return null;
    }
    return result.assets[0]?.uri ?? null;
  };

  const handleConnectProvider = (provider: CloudProviderId) => {
    // Le navigateur système OAuth PKCE (expo-auth-session) est à déclencher ici
    // avec generatePkcePair() + oauthClients[provider].exchangeAuthorizationCode().
    setErrorMessage(
      `Connexion OAuth PKCE ${provider === 'kdrive' ? 'kDrive' : 'Google Drive'} : configure d'abord EXPO_PUBLIC_${provider.toUpperCase()}_CLIENT_ID.`,
    );
  };

  const handleShareCompilation = (stagingUri: string, filename: string) => {
    void (async () => {
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(stagingUri, {
          mimeType: 'video/mp4',
          dialogTitle: filename,
        });
      }
    })();
  };

  if (errorMessage !== null && runtime === null) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>Erreur d’initialisation</Text>
        <Text style={styles.errorText}>{errorMessage}</Text>
      </View>
    );
  }

  if (runtime === null || rootRef === null) {
    return (
      <OnboardingScreen
        orientationMode={orientation}
        rootFolderLabel={rootLabel}
        connectedProviders={connectedProviders}
        onPickRootFolder={() => void handlePickRootFolder()}
        onChangeOrientation={(mode) => setOrientation(mode)}
        onConnectProvider={handleConnectProvider}
        onComplete={() => {
          if (rootRef !== null) {
            void initRuntime(rootRef, orientation);
          }
        }}
      />
    );
  }

  return (
    <AppShell
      controller={runtime.controller}
      todayIso={todayIsoLocal()}
      onPickMedia={handlePickMedia}
      onSelectRootFolder={() => void handlePickRootFolder()}
      onConnectProvider={handleConnectProvider}
      onShareCompilation={handleShareCompilation}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
    padding: SPACING.xl,
    gap: SPACING.sm,
  },
  errorTitle: { color: COLORS.danger, fontSize: 18, fontWeight: '700' },
  errorText: { color: COLORS.textSecondary, fontSize: 13, textAlign: 'center' },
});
