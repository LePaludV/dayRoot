import { DayRootLogo } from '../DayRootLogo.tsx';
import { useTheme } from '../ThemeProvider.tsx';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { CloudProviderId } from '../../domain/models.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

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
  const { mode, colors } = useTheme();
  const styles = sheets[mode];
  const canContinue = props.rootFolderLabel !== null;
  const kdriveConnected = props.connectedProviders.includes('kdrive');
  const gdriveConnected = props.connectedProviders.includes('gdrive');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <DayRootLogo size={52} />
        <Text style={styles.title}>Day Root</Text>
      </View>
      <Text style={styles.subtitle}>
        Une seconde par jour. Tes souvenirs restent dans le dossier de ton choix.
      </Text>

      <View style={styles.card}>
        <Text style={styles.stepTitle}>1. Choisis ton dossier local</Text>
        <Text style={styles.stepHint}>{props.rootFolderLabel ?? 'Aucun dossier sélectionné'}</Text>
        <Pressable style={styles.primaryButton} onPress={props.onPickRootFolder}>
          <Text style={[styles.buttonText, { color: colors.accentText }]}>
            {props.rootFolderLabel !== null ? 'Modifier le dossier' : 'Sélectionner un dossier'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.stepTitle}>2. Orientation du journal</Text>
        <Text style={styles.stepHint}>Ce format sera utilisé pour tes clips et tes films.</Text>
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
        <Text style={styles.stepTitle}>3. Sauvegarde en ligne (facultative)</Text>
        <Text style={styles.stepHint}>
          Si tu connectes les deux services, kDrive sera utilisé en priorité.
        </Text>
        <Pressable style={styles.secondaryButton} onPress={() => props.onConnectProvider('kdrive')}>
          <Text style={styles.buttonText}>
            {kdriveConnected ? 'kDrive connecté ✓' : 'Connecter kDrive'}
          </Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={() => props.onConnectProvider('gdrive')}>
          <Text style={styles.buttonText}>
            {gdriveConnected ? 'Google Drive connecté ✓' : 'Connecter Google Drive'}
          </Text>
        </Pressable>
      </View>

      <Pressable
        style={[styles.primaryButton, !canContinue && styles.disabled]}
        disabled={!canContinue}
        onPress={props.onComplete}
      >
        <Text style={[styles.buttonText, { color: colors.accentText }]}>Ouvrir le journal</Text>
      </Pressable>
    </ScrollView>
  );
}

const sheets = themedStyles((colors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { padding: SPACING.lg, gap: SPACING.md },
    title: { color: colors.textPrimary, fontSize: 32, fontWeight: '700' },
    subtitle: { color: colors.textSecondary, fontSize: 14 },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: RADII.md,
      padding: SPACING.md,
      gap: SPACING.sm,
    },
    stepTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
    stepHint: { color: colors.textSecondary, fontSize: 12 },
    row: { flexDirection: 'row', gap: SPACING.sm },
    optionButton: {
      flex: 1,
      alignItems: 'center',
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: RADII.sm,
      paddingVertical: SPACING.md,
      backgroundColor: colors.surfaceElevated,
    },
    optionActive: { borderColor: colors.accent, backgroundColor: colors.selected },
    primaryButton: {
      backgroundColor: colors.accent,
      borderRadius: RADII.md,
      paddingVertical: SPACING.md,
      alignItems: 'center',
    },
    secondaryButton: {
      backgroundColor: colors.surfaceElevated,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: RADII.sm,
      paddingVertical: SPACING.md,
      alignItems: 'center',
    },
    buttonText: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
    disabled: { opacity: 0.45 },
  }),
);
