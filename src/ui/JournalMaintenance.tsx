import { useTheme } from './ThemeProvider.tsx';
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View, StyleSheet } from 'react-native';
import type { SyncWorker } from '../domain/syncWorker.ts';
import type { SyncStatusSummary } from '../presentation/journalController.ts';
import { canClearStaging, formatSize } from '../domain/maintenance.ts';
import { themedStyles, RADII, SPACING } from './theme.ts';

export interface MaintenanceProps {
  worker: SyncWorker;
  summary: SyncStatusSummary;
  connected: boolean;
  busy: boolean;
  sync: (scan: boolean) => Promise<void>;
}

function disposable() {
  const dir = new Directory(Paths.cache, 'staging');
  if (!dir.exists) return [];
  return dir
    .list()
    .filter(
      (file): file is File =>
        file instanceof File && canClearStaging(file.name, file.modificationTime, Date.now()),
    );
}

function report(e: unknown) {
  Alert.alert('Day Root', e instanceof Error ? e.message : 'Opération impossible.');
}

export function JournalMaintenance({ worker, summary, connected, busy, sync }: MaintenanceProps) {
  const { mode } = useTheme();
  const styles = sheets[mode];
  const [disk, setDisk] = useState({ free: 0, cache: 0 });
  const [pending, setPending] = useState(false);
  const refresh = useCallback(() => {
    try {
      setDisk({
        free: Paths.availableDiskSpace,
        cache: disposable().reduce((n, f) => n + f.size, 0),
      });
    } catch (e) {
      report(e);
    }
  }, []);
  useEffect(refresh, [refresh]);
  const run = async (task: () => Promise<void>) => {
    setPending(true);
    try {
      await task();
    } catch (e) {
      report(e);
    } finally {
      setPending(false);
      refresh();
    }
  };
  const transfer = async (type: 'DOWNLOAD' | 'UPLOAD') => {
    const restore = type === 'DOWNLOAD';
    const { clips, bytes } = await worker.planTransfers(type);
    if (!clips.length) {
      Alert.alert(
        'Day Root',
        restore
          ? 'Aucune copie distante à récupérer. Actualise le cloud pour vérifier.'
          : 'Aucun clip local à sauvegarder hors conflits.',
      );
      return;
    }
    if (restore && bytes > Paths.availableDiskSpace) {
      Alert.alert('Espace insuffisant', `Il faut environ ${formatSize(bytes)} pour ces vidéos.`);
      return;
    }
    Alert.alert(
      restore ? 'Restaurer le journal ?' : 'Sauvegarder le journal ?',
      `${clips.length} vidéo(s) · Volume estimé à ${formatSize(bytes)}. ${restore ? 'Ajoute les versions manquantes au dossier choisi sans remplacer les fichiers locaux.' : 'Envoie les clips locaux manquants vers les comptes connectés.'} Les conflits sont ignorés.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: restore ? 'Restaurer' : 'Sauvegarder',
          onPress: () =>
            void run(async () => {
              await worker.queueTransfers(type, new Set(clips.map((c) => c.id)));
              await sync(false);
              const left = await worker.countUnfinished(type, new Set(clips.map((c) => c.id)));
              Alert.alert(
                'Day Root',
                left
                  ? `${left} vidéo(s) sur ${clips.length} restent à transférer. Vérifie la connexion et les conflits.`
                  : 'Transferts terminés.',
              );
            }),
        },
      ],
    );
  };
  const clear = () =>
    Alert.alert(
      'Vider le cache ?',
      'Les aperçus de films et les fichiers temporaires abandonnés seront effacés. Les clips du journal et les copies dans la galerie seront conservés.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Vider',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              for (const f of disposable()) f.delete();
            }),
        },
      ],
    );
  const locked = busy || pending;
  const action = (label: string, fn: () => void, disabled = false) => (
    <Pressable
      disabled={locked || disabled}
      accessibilityRole="button"
      onPress={fn}
      style={[styles.action, (locked || disabled) && { opacity: 0.45 }]}
    >
      <Text style={styles.bold}>{label}</Text>
    </Pressable>
  );
  return (
    <>
      <View style={styles.panel}>
        <Text style={styles.bold}>
          {locked
            ? 'Traitement en cours…'
            : connected
              ? 'Sauvegarde et restauration'
              : 'Journal local'}
        </Text>
        <Text style={styles.detail}>
          {connected
            ? `${summary.queuedCount} en attente · ${summary.retryCount} à réessayer · ${summary.failedCount} en échec`
            : 'Connecte un compte pour synchroniser ou récupérer tes vidéos.'}
        </Text>
        {connected && (
          <>
            {action('Actualiser le cloud', () => void run(() => sync(true)))}
            {action('Sauvegarder les clips locaux', () => void run(() => transfer('UPLOAD')))}
            {action('Restaurer les clips manquants', () => void run(() => transfer('DOWNLOAD')))}
            <Text style={styles.detail}>
              Après une réinstallation, actualise le cloud avant de restaurer. Les journées avec
              plusieurs versions peuvent nécessiter un nouveau choix.
            </Text>
          </>
        )}
      </View>
      <View style={styles.panel}>
        <Text style={styles.bold}>Stockage de l’appareil</Text>
        <Text style={styles.detail}>
          {formatSize(disk.free)} disponibles ·{' '}
          {disk.cache ? `${formatSize(disk.cache)} récupérables` : 'Cache vide'}
        </Text>
        {action('Vider le cache', clear, !disk.cache)}
      </View>
    </>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    panel: {
      backgroundColor: colors.surface,
      padding: SPACING.lg,
      borderRadius: RADII.md,
      gap: 10,
    },
    action: {
      paddingVertical: 12,
      alignItems: 'center',
      backgroundColor: colors.surfaceElevated,
      borderRadius: RADII.md,
    },
    bold: { fontSize: 15, color: colors.accent, fontWeight: '600' },
    detail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  }),
);
