import { MemoryPlayer } from '../MemoryPlayer.tsx';
import { useTheme } from '../ThemeProvider.tsx';
import { Preview, Cover } from '../Media.tsx';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { DateIso } from '../../domain/models.ts';
import type {
  ClipVersionItemViewModel,
  DayDetailViewModel,
} from '../../presentation/dayDetailViewModel.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

export interface DayDetailModalProps {
  readonly visible: boolean;
  readonly model: DayDetailViewModel | null;
  readonly onClose: () => void;
  readonly onSelectActive: (dateIso: DateIso, clipId: string) => void;
  readonly onRequestDownload: (clipId: string) => void;
  readonly onAddVersion: (dateIso: DateIso) => void;
  readonly onConfirmDelete: (clipId: string, filename: string) => void;
}

export function DayDetailModal(props: DayDetailModalProps) {
  const { mode, badges } = useTheme();
  const styles = sheets[mode];
  const [pendingDelete, setPendingDelete] = useState<ClipVersionItemViewModel | null>(null);
  const [watch, setWatch] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const { model } = props;

  if (model === null) {
    return null;
  }

  const active =
    model.versions.find((v) => v.id === previewId) ??
    model.versions.find((v) => v.isActive) ??
    model.versions.find((v) => v.previewUri);
  if (watch && active?.previewUri)
    return (
      <Modal visible onRequestClose={() => setWatch(false)}>
        <MemoryPlayer
          items={[{ uri: active.previewUri, date: model.dateIso }]}
          close={() => setWatch(false)}
        />
      </Modal>
    );
  const tone = badges[model.badgeTone];

  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      <View style={styles.backdrop}>
        <View
          style={[styles.sheet, { maxHeight: '94%', paddingBottom: Math.max(insets.bottom, 20) }]}
        >
          <View style={styles.header}>
            <View>
              <Text style={styles.dateTitle}>
                {new Date(`${model.dateIso}T12:00:00`).toLocaleDateString('fr-FR', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </Text>
              <View style={[styles.badge, { backgroundColor: tone.bg }]}>
                <Text style={[styles.badgeText, { color: tone.fg }]}>{model.badgeLabel}</Text>
              </View>
            </View>
            <Pressable style={styles.closeButton} onPress={props.onClose}>
              <Text style={styles.closeButtonText}>Fermer</Text>
            </Pressable>
          </View>

          <Text style={styles.message}>{model.headerMessage}</Text>

          <ScrollView style={styles.list}>
            {active?.previewUri && (
              <>
                <Preview key={active.id} uri={active.previewUri} />
                <Pressable style={styles.secondaryButton} onPress={() => setWatch(true)}>
                  <Text style={styles.secondaryButtonText}>Lire en plein écran</Text>
                </Pressable>
              </>
            )}
            <Text style={[styles.dateTitle, { marginVertical: 12 }]}>Versions</Text>
            {model.versions.map((version) => (
              <View
                key={version.id}
                style={[styles.versionCard, version.isActive && styles.versionCardActive]}
              >
                <View style={styles.versionRow}>
                  {version.previewUri && (
                    <View
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 10,
                        overflow: 'hidden',
                        marginRight: 10,
                      }}
                    >
                      <Cover key={version.previewUri} uri={version.previewUri} />
                    </View>
                  )}
                  <Text style={styles.versionTitle}>Version {version.versionNum}</Text>
                  {version.isActive ? <Text style={styles.activeTag}>Actif</Text> : null}
                </View>
                <Text style={styles.versionMeta}>
                  {version.sourceType === 'photo' ? 'Photo zoom/pan' : 'Vidéo'} ·{' '}
                  {version.locationLabel}
                  {version.hasMetaConflict ? ' · Conflit hash/taille' : ''}
                </Text>

                <View style={styles.actionsRow}>
                  {version.previewUri && (
                    <Pressable
                      style={styles.secondaryButton}
                      onPress={() => setPreviewId(version.id)}
                    >
                      <Text style={styles.secondaryButtonText}>
                        {active?.id === version.id ? 'En aperçu' : 'Voir'}
                      </Text>
                    </Pressable>
                  )}
                  {version.canSelectAsActive ? (
                    <Pressable
                      style={styles.primaryButton}
                      onPress={() => {
                        setPreviewId(version.id);
                        props.onSelectActive(model.dateIso, version.id);
                      }}
                    >
                      <Text style={styles.primaryButtonText}>Utiliser ce clip</Text>
                    </Pressable>
                  ) : null}

                  {version.canDownloadFromCloud ? (
                    <Pressable
                      style={styles.secondaryButton}
                      onPress={() => props.onRequestDownload(version.id)}
                    >
                      <Text style={styles.secondaryButtonText}>Télécharger</Text>
                    </Pressable>
                  ) : null}

                  <Pressable
                    style={styles.dangerOutlineButton}
                    onPress={() => setPendingDelete(version)}
                  >
                    <Text style={styles.dangerOutlineText}>Supprimer…</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </ScrollView>

          {pendingDelete !== null ? (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmText}>
                Confirmer la suppression définitive de {pendingDelete.filename} ?
              </Text>
              <View style={styles.actionsRow}>
                <Pressable
                  style={styles.dangerButton}
                  onPress={() => {
                    props.onConfirmDelete(pendingDelete.id, pendingDelete.filename);
                    setPendingDelete(null);
                  }}
                >
                  <Text style={styles.primaryButtonText}>Oui, supprimer</Text>
                </Pressable>
                <Pressable style={styles.secondaryButton} onPress={() => setPendingDelete(null)}>
                  <Text style={styles.secondaryButtonText}>Annuler</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Pressable
            style={styles.addVersionButton}
            onPress={() => props.onAddVersion(model.dateIso)}
          >
            <Text style={styles.primaryButtonText}>+ Ajouter une version</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const sheets = themedStyles((colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderRadius: RADII.lg,
      padding: SPACING.lg,
      gap: SPACING.md,
    },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    dateTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
    badge: {
      marginTop: SPACING.xs,
      borderRadius: RADII.sm,
      paddingHorizontal: SPACING.sm,
      paddingVertical: 2,
    },
    badgeText: { fontSize: 14, fontWeight: '600' },
    closeButton: {
      paddingHorizontal: SPACING.md,
      paddingVertical: 11,
      borderRadius: RADII.sm,
      borderColor: colors.border,
      borderWidth: 1,
    },
    closeButtonText: { color: colors.textSecondary, fontSize: 13 },
    message: { color: colors.textSecondary, fontSize: 13 },
    list: { flexShrink: 1, width: '100%' },
    versionCard: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: RADII.md,
      padding: SPACING.md,
      marginBottom: SPACING.sm,
      gap: SPACING.xs,
    },
    versionCardActive: { borderColor: colors.success },
    versionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    versionTitle: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
    activeTag: { color: colors.success, fontSize: 14, fontWeight: '700' },
    versionMeta: { color: colors.textSecondary, fontSize: 14 },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.xs },
    primaryButton: {
      backgroundColor: colors.accent,
      paddingHorizontal: SPACING.md,
      paddingVertical: 11,
      borderRadius: RADII.sm,
    },
    primaryButtonText: { color: colors.accentText, fontSize: 14, fontWeight: '600' },
    secondaryButton: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      paddingHorizontal: SPACING.md,
      paddingVertical: 11,
      borderRadius: RADII.sm,
    },
    secondaryButtonText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
    dangerOutlineButton: {
      borderColor: colors.danger,
      borderWidth: 1,
      paddingHorizontal: SPACING.md,
      paddingVertical: 11,
      borderRadius: RADII.sm,
    },
    dangerOutlineText: { color: colors.danger, fontSize: 14, fontWeight: '600' },
    dangerButton: {
      backgroundColor: colors.danger,
      paddingHorizontal: SPACING.md,
      paddingVertical: 11,
      borderRadius: RADII.sm,
    },
    confirmBox: {
      backgroundColor: colors.dangerSurface,
      borderColor: colors.danger,
      borderWidth: 1,
      borderRadius: RADII.md,
      padding: SPACING.md,
      gap: SPACING.sm,
    },
    confirmText: { color: colors.danger, fontSize: 13, fontWeight: '600' },
    addVersionButton: {
      backgroundColor: colors.accent,
      borderRadius: RADII.md,
      paddingVertical: SPACING.md,
      alignItems: 'center',
    },
  }),
);
