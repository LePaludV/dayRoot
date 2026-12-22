import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { DateIso, SourceType } from '../../domain/models.ts';
import { COLORS, RADII, SPACING } from '../theme.ts';

export interface ClipEditorScreenProps {
  readonly dateIso: DateIso;
  readonly orientationMode: OrientationMode;
  readonly onCancel: () => void;
  readonly onPickMedia: (sourceType: SourceType) => Promise<string | null>;
  readonly onSubmitClip: (params: {
    readonly dateIso: DateIso;
    readonly sourceType: SourceType;
    readonly sourceUri: string;
    readonly startSec: number;
  }) => Promise<void>;
}

/**
 * Écran d'édition minimal d'un clip 1 s (vidéo trim avec audio ambiant ou photo zoom/pan).
 * Aucune logique FFmpeg/AVFoundation/Media3 ici : tout passe par `onSubmitClip`.
 */
export function ClipEditorScreen(props: ClipEditorScreenProps) {
  const [sourceType, setSourceType] = useState<SourceType>('video');
  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [startSec, setStartSec] = useState<number>(0);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const handlePick = async (nextType: SourceType) => {
    setSourceType(nextType);
    const pickedUri = await props.onPickMedia(nextType);
    if (pickedUri !== null) {
      setSourceUri(pickedUri);
      setStartSec(0);
    }
  };

  const handleSave = async () => {
    if (sourceUri === null || isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      await props.onSubmitClip({
        dateIso: props.dateIso,
        sourceType,
        sourceUri,
        startSec,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Nouveau clip — {props.dateIso}</Text>
      <Text style={styles.subtitle}>
        Format cible : {props.orientationMode === 'landscape' ? 'Paysage 1920×1080' : 'Portrait 1080×1920'} · 30 fps · AAC 48 kHz
      </Text>

      <View style={styles.row}>
        <Pressable style={styles.secondaryButton} onPress={() => void handlePick('video')}>
          <Text style={styles.buttonText}>Choisir une vidéo (1 s)</Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={() => void handlePick('photo')}>
          <Text style={styles.buttonText}>Choisir une photo (zoom/pan)</Text>
        </Pressable>
      </View>

      {sourceUri !== null ? (
        <View style={styles.previewCard}>
          <Text style={styles.previewLabel}>
            Source sélectionnée ({sourceType === 'video' ? 'Vidéo + audio ambiant' : 'Photo + silence 48 kHz'})
          </Text>
          {sourceType === 'video' ? (
            <View style={styles.row}>
              <Pressable
                style={styles.stepButton}
                onPress={() => setStartSec((prev) => Math.max(0, prev - 0.5))}
              >
                <Text style={styles.buttonText}>-0,5 s</Text>
              </Pressable>
              <Text style={styles.scrubberText}>Début : {startSec.toFixed(1)} s → {(startSec + 1).toFixed(1)} s</Text>
              <Pressable
                style={styles.stepButton}
                onPress={() => setStartSec((prev) => prev + 0.5)}
              >
                <Text style={styles.buttonText}>+0,5 s</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.scrubberText}>Animation : aspect-fill sans déformation, zoom 1.00 → 1.12</Text>
          )}
        </View>
      ) : null}

      <View style={styles.row}>
        <Pressable style={styles.secondaryButton} onPress={props.onCancel}>
          <Text style={styles.buttonText}>Annuler</Text>
        </Pressable>
        <Pressable
          style={[styles.primaryButton, (sourceUri === null || isSaving) && styles.disabled]}
          disabled={sourceUri === null || isSaving}
          onPress={() => void handleSave()}
        >
          <Text style={styles.buttonText}>{isSaving ? 'Encodage…' : 'Enregistrer (1 s)'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg, padding: SPACING.lg, gap: SPACING.lg },
  title: { color: COLORS.textPrimary, fontSize: 20, fontWeight: '700' },
  subtitle: { color: COLORS.textSecondary, fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  previewCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  previewLabel: { color: COLORS.textPrimary, fontSize: 14, fontWeight: '600' },
  scrubberText: { color: COLORS.textSecondary, fontSize: 13 },
  stepButton: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  secondaryButton: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  buttonText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.45 },
});
