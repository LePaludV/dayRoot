import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { DateIso, SourceType } from '../../domain/models.ts';
import { COLORS, RADII, SPACING } from '../theme.ts';

export interface PickedMedia {
  readonly uri: string;
  readonly durationMs: number | null;
}

function showImportError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Impossible d’importer ce média.';
  console.warn('[DayRootMedia]', message);
  Alert.alert('Import impossible', message);
}

export interface ClipEditorScreenProps {
  readonly dateIso: DateIso;
  readonly orientationMode: OrientationMode;
  readonly onCancel: () => void;
  readonly onPickMedia: (sourceType: SourceType) => Promise<PickedMedia | null>;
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
  const [source, setSource] = useState<PickedMedia | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const maxStart = source?.durationMs ? Math.max(0, (source.durationMs - 1000) / 1000) : Infinity;

  const handlePick = async (nextType: SourceType) => {
    try {
      const picked = await props.onPickMedia(nextType);
      if (!picked) return;
      setSourceType(nextType);
      setSource(picked);
      setStartSec(0);
    } catch (error) {
      showImportError(error);
    }
  };

  const handleSave = async () => {
    if (source === null || isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      await props.onSubmitClip({
        dateIso: props.dateIso,
        sourceType,
        sourceUri: source.uri,
        startSec,
      });
    } catch (error) {
      showImportError(error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Nouveau clip — {props.dateIso}</Text>
      <Text style={styles.subtitle}>
        Format cible :{' '}
        {props.orientationMode === 'landscape' ? 'Paysage 1920×1080' : 'Portrait 1080×1920'} · 30
        fps · AAC 48 kHz
      </Text>

      <View style={styles.row}>
        <Pressable
          disabled={isSaving}
          style={styles.secondaryButton}
          onPress={() => void handlePick('video')}
        >
          <Text style={styles.buttonText}>Choisir une vidéo</Text>
        </Pressable>
        <Pressable
          disabled={isSaving}
          style={styles.secondaryButton}
          onPress={() => void handlePick('photo')}
        >
          <Text style={styles.buttonText}>Choisir une photo (zoom/pan)</Text>
        </Pressable>
      </View>

      {source !== null ? (
        <View style={styles.previewCard}>
          <Text style={styles.previewLabel}>
            Source sélectionnée (
            {sourceType === 'video' ? 'Vidéo + audio ambiant' : 'Photo + silence 48 kHz'})
          </Text>
          {sourceType === 'video' ? (
            <View style={styles.row}>
              <Pressable
                style={styles.stepButton}
                disabled={isSaving || startSec <= 0}
                onPress={() => setStartSec((prev) => Math.max(0, prev - 0.5))}
              >
                <Text style={styles.buttonText}>-0,5 s</Text>
              </Pressable>
              <Text style={styles.scrubberText}>
                Début : {startSec.toFixed(1)} s → {(startSec + 1).toFixed(1)} s
              </Text>
              <Pressable
                style={styles.stepButton}
                disabled={isSaving || startSec >= maxStart}
                onPress={() => setStartSec((prev) => Math.min(maxStart, prev + 0.5))}
              >
                <Text style={styles.buttonText}>+0,5 s</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.scrubberText}>
              Animation : aspect-fill sans déformation, zoom 1.00 → 1.12
            </Text>
          )}
        </View>
      ) : null}

      <View style={styles.row}>
        <Pressable disabled={isSaving} style={styles.secondaryButton} onPress={props.onCancel}>
          <Text style={styles.buttonText}>Annuler</Text>
        </Pressable>
        <Pressable
          style={[styles.primaryButton, (source === null || isSaving) && styles.disabled]}
          disabled={source === null || isSaving}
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
