import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import * as Tasks from 'expo-task-manager';
import { syncTask, setBackground } from '../app/background.ts';
import type { BootstrappedApp } from '../app/bootstrap.ts';
import { exportJournal, importJournal, keepBoth } from '../app/backup.ts';
import type { ClipRecord } from '../domain/models.ts';
import { friendlyError } from '../presentation/dailyJournal.ts';
import { useTheme } from './ThemeProvider.tsx';
import { Preview } from './Media.tsx';
import type { useReminder } from './Reminders.tsx';

export function Backups({
  app,
  root,
  refresh,
  lock,
  disabled,
  connected,
  reminder,
  revision,
}: {
  app: BootstrappedApp;
  root: string;
  refresh: () => Promise<void>;
  lock: (v: boolean) => void;
  disabled: boolean;
  connected: boolean;
  reminder: ReturnType<typeof useReminder>;
  revision: number;
}) {
  const { colors, choose, preference } = useTheme();
  const [background, setEnabled] = useState(false);
  const [conflicts, setConflicts] = useState<readonly ClipRecord[]>([]);
  const [progress, setProgress] = useState('');
  const [show, setShow] = useState('');
  const [generation, setGeneration] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: relecture après une modification du journal
  useEffect(() => {
    let current = true;
    void app.repo
      .listAllClips()
      .then((rows) => {
        if (current) setConflicts(rows.filter((c) => c.metaConflict && c.isLocal && c.isRemote));
      })
      .catch(() => {});
    void Tasks.isTaskRegisteredAsync(syncTask)
      .then((v) => {
        if (current) setEnabled(v);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [app, revision, generation]);
  async function run(action: () => Promise<void>) {
    if (disabled || progress) return;
    lock(true);
    setProgress('Préparation…');
    app.syncWorker.stop();
    try {
      await app.syncWorker.waitForIdle();
      await action();
    } catch (e) {
      Alert.alert('Day Root', friendlyError(e));
    } finally {
      app.syncWorker.resume();
      setGeneration((n) => n + 1);
      await refresh().catch(() =>
        Alert.alert('Journal', 'Rouvre le journal pour actualiser le calendrier.'),
      );
      setProgress('');
      lock(false);
    }
  }
  const button = (title: string, action: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => void run(action)}
      style={{
        backgroundColor: colors.surfaceElevated,
        borderRadius: 10,
        padding: 14,
        alignItems: 'center',
      }}
    >
      <Text style={{ fontWeight: '600', color: colors.accent }}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 12 }}>
      <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 17 }}>
        Sauvegardes
      </Text>
      <Text style={{ color: colors.textSecondary }}>
        {progress ||
          'Vidéos locales, versions actives et préférences. Le ZIP reste lisible sans Day Root.'}
      </Text>
      {button('Créer une archive ZIP', async () =>
        exportJournal(
          app,
          {
            theme: preference,
            orientation: (await app.repo.getSettings())?.orientationMode ?? 'portrait',
            reminder: reminder.saved,
          },
          setProgress,
        ),
      )}
      {button('Restaurer une archive ZIP', async () => {
        const restored = await importJournal(app, setProgress);
        if (!restored) return;
        choose(restored.theme);
        await reminder.change(restored.reminder);
        Alert.alert('Journal restauré', 'Vérifie tes sélections et le rappel dans les réglages.');
      })}
      {(connected || background) && (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: colors.textPrimary }}>Synchroniser en arrière-plan</Text>
          <Switch
            disabled={disabled}
            value={background}
            onValueChange={(v) =>
              void run(async () => {
                await setBackground(v);
                setEnabled(v);
              })
            }
          />
        </View>
      )}
      {conflicts.map((c) => (
        <View key={c.id} style={{ gap: 8 }}>
          <Pressable onPress={() => setShow(show === c.id ? '' : c.id)}>
            <Text style={{ color: colors.warning }}>Conflit · {c.filename} ▾</Text>
          </Pressable>
          {show === c.id && (
            <>
              {c.localUri && <Preview uri={c.localUri} />}
              <Text style={{ color: colors.textSecondary }}>
                Local · {c.sizeBytes} octets · {c.remoteProvider} · {c.remoteSizeBytes} octets
              </Text>
              {button('Garder les deux versions', () => keepBoth(app, root, c))}
            </>
          )}
        </View>
      ))}
    </View>
  );
}
