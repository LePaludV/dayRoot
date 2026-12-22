import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { DateIso } from '../../domain/models.ts';
import type {
  ClipVersionItemViewModel,
  DayDetailViewModel,
} from '../../presentation/dayDetailViewModel.ts';
import { BADGE_TONE_COLORS, COLORS, RADII, SPACING } from '../theme.ts';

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
  const [pendingDelete, setPendingDelete] = useState<ClipVersionItemViewModel | null>(null);
  const { model } = props;

  if (model === null) {
    return null;
  }

  const tone = BADGE_TONE_COLORS[model.badgeTone];

  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.dateTitle}>{model.dateIso}</Text>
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
            {model.versions.map((version) => (
              <View
                key={version.id}
                style={[styles.versionCard, version.isActive && styles.versionCardActive]}
              >
                <View style={styles.versionRow}>
                  <Text style={styles.versionTitle}>
                    {version.versionLabel} — {version.filename}
                  </Text>
                  {version.isActive ? (
                    <Text style={styles.activeTag}>Actif</Text>
                  ) : null}
                </View>
                <Text style={styles.versionMeta}>
                  {version.sourceType === 'photo' ? 'Photo zoom/pan' : 'Vidéo'} ·{' '}
                  {version.locationLabel}
                  {version.hasMetaConflict ? ' · Conflit hash/taille' : ''}
                </Text>

                <View style={styles.actionsRow}>
                  {version.canSelectAsActive ? (
                    <Pressable
                      style={styles.primaryButton}
                      onPress={() => props.onSelectActive(model.dateIso, version.id)}
                    >
                      <Text style={styles.primaryButtonText}>Choisir comme actif</Text>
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
                <Pressable
                  style={styles.secondaryButton}
                  onPress={() => setPendingDelete(null)}
                >
                  <Text style={styles.secondaryButtonText}>Annuler</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Pressable
            style={styles.addVersionButton}
            onPress={() => props.onAddVersion(model.dateIso)}
          >
            <Text style={styles.primaryButtonText}>+ Ajouter une nouvelle version (_vN)</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateTitle: { color: COLORS.textPrimary, fontSize: 18, fontWeight: '700' },
  badge: {
    marginTop: SPACING.xs,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 12, fontWeight: '600' },
  closeButton: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    borderColor: COLORS.border,
    borderWidth: 1,
  },
  closeButtonText: { color: COLORS.textSecondary, fontSize: 13 },
  message: { color: COLORS.textSecondary, fontSize: 13 },
  list: { width: '100%' },
  versionCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    gap: SPACING.xs,
  },
  versionCardActive: { borderColor: COLORS.success },
  versionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  versionTitle: { color: COLORS.textPrimary, fontSize: 14, fontWeight: '600' },
  activeTag: { color: COLORS.success, fontSize: 12, fontWeight: '700' },
  versionMeta: { color: COLORS.textSecondary, fontSize: 12 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.xs },
  primaryButton: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  primaryButtonText: { color: COLORS.accentText, fontSize: 12, fontWeight: '600' },
  secondaryButton: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  secondaryButtonText: { color: COLORS.textPrimary, fontSize: 12, fontWeight: '600' },
  dangerOutlineButton: {
    borderColor: COLORS.danger,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  dangerOutlineText: { color: COLORS.danger, fontSize: 12, fontWeight: '600' },
  dangerButton: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  confirmBox: {
    backgroundColor: '#3E1111',
    borderColor: COLORS.danger,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  confirmText: { color: '#FECACA', fontSize: 13, fontWeight: '600' },
  addVersionButton: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
});
