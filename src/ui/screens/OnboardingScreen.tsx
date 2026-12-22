import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { CloudProviderId } from '../../domain/models.ts';
import { COLORS, RADII, SPACING } from '../theme.ts';

export interface OnboardingScreenProps {
  readonly orientationMode: OrientationMode;
  readonly rootFolderLabel: string | null;
  readonly connectedProviders: readonly CloudProviderId[];
  readonly onPickRootFolder: () => void;
  readonly onChangeOrientation: (mode: OrientationMode) => void;
  readonly onConnectProvider: (provider: CloudProviderId) => void;
  readonly onComplete: () => void;
}

export function OnboardingScreen(props: OnboardingScreenProps) {
  const canContinue = props.rootFolderLabel !== null;
  const kdriveConnected = props.connectedProviders.includes('kdrive');
  const gdriveConnected = props.connectedProviders.includes('gdrive');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>1SE Souverain</Text>
      <Text style={styles.subtitle}>
        Journal vidéo quotidien d’une seconde, stocké dans ton dossier local avec versioning sans perte.
      </Text>

      <View style={styles.card}>
        <Text style={styles.stepTitle}>1. Choisis ton dossier local</Text>
        <Text style={styles.stepHint}>
          {props.rootFolderLabel ?? 'Aucun dossier sélectionné (Android SAF / iOS Files)'}
        </Text>
        <Pressable style={styles.primaryButton} onPress={props.onPickRootFolder}>
          <Text style={styles.buttonText}>
            {props.rootFolderLabel !== null ? 'Modifier le dossier' : 'Sélectionner un dossier'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.stepTitle}>2. Orientation du journal</Text>
        <Text style={styles.stepHint}>
          Tous les clips et compilations seront normalisés à ce format (30 fps, AAC 48 kHz).
        </Text>
        <View style={styles.row}>
          <Pressable
            style={[
              styles.optionButton,
              props.orientationMode === 'portrait' && styles.optionActive,
            ]}
            onPress={() => props.onChangeOrientation('portrait')}
          >
            <Text style={styles.buttonText}>Portrait 9:16</Text>
          </Pressable>
          <Pressable
            style={[
              styles.optionButton,
              props.orientationMode === 'landscape' && styles.optionActive,
            ]}
            onPress={() => props.onChangeOrientation('landscape')}
          >
            <Text style={styles.buttonText}>Paysage 16:9</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.stepTitle}>3. Cloud API (optionnel)</Text>
        <Text style={styles.stepHint}>
          Priorité kDrive, fallback Google Drive (scope minimal drive.file). Tokens stockés dans Keychain/Keystore.
        </Text>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => props.onConnectProvider('kdrive')}
        >
          <Text style={styles.buttonText}>
            {kdriveConnected ? 'kDrive connecté ✓' : 'Connecter kDrive (priorité 1)'}
          </Text>
        </Pressable>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => props.onConnectProvider('gdrive')}
        >
          <Text style={styles.buttonText}>
            {gdriveConnected ? 'Google Drive connecté ✓' : 'Connecter Google Drive (fallback)'}
          </Text>
        </Pressable>
      </View>

      <Pressable
        style={[styles.primaryButton, !canContinue && styles.disabled]}
        disabled={!canContinue}
        onPress={props.onComplete}
      >
        <Text style={styles.buttonText}>Lancer le premier scan & ouvrir le journal</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.lg, gap: SPACING.md },
  title: { color: COLORS.textPrimary, fontSize: 26, fontWeight: '700' },
  subtitle: { color: COLORS.textSecondary, fontSize: 14 },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  stepTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '700' },
  stepHint: { color: COLORS.textSecondary, fontSize: 12 },
  row: { flexDirection: 'row', gap: SPACING.sm },
  optionButton: {
    flex: 1,
    alignItems: 'center',
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.surfaceElevated,
  },
  optionActive: { borderColor: COLORS.accent, backgroundColor: '#102A43' },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  secondaryButton: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  buttonText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.45 },
});
