import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { CloudProviderId } from '../../domain/models.ts';
import type { SettingsViewModel } from '../../presentation/settingsViewModel.ts';
import { COLORS, RADII, SPACING } from '../theme.ts';

export interface SettingsScreenProps {
  readonly model: SettingsViewModel;
  readonly onChangeOrientation: (mode: OrientationMode) => void;
  readonly onSelectRootFolder: () => void;
  readonly onConnectProvider: (provider: CloudProviderId) => void;
}

export function SettingsScreen(props: SettingsScreenProps) {
  const { model } = props;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Dossier local souverain</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          {model.hasRootFolder
            ? (model.rootFolderLabel ?? 'Dossier local autorisé')
            : 'Aucun dossier configuré'}
        </Text>
        <Text style={styles.cardSubtitle}>
          Android SAF (permission persistante) · iOS Security-Scoped Bookmark
        </Text>
        <Pressable style={styles.primaryButton} onPress={props.onSelectRootFolder}>
          <Text style={styles.buttonText}>
            {model.hasRootFolder ? 'Changer de dossier' : 'Choisir un dossier'}
          </Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Orientation & format vidéo</Text>
      <View style={styles.card}>
        <Text style={styles.cardSubtitle}>
          Profil actif : {model.resolutionLabel} · {model.fps} fps · H.264 / AAC 48 kHz
        </Text>
        <View style={styles.row}>
          <Pressable
            style={[
              styles.optionButton,
              model.orientationMode === 'portrait' && styles.optionButtonActive,
            ]}
            onPress={() => props.onChangeOrientation('portrait')}
          >
            <Text style={styles.buttonText}>Portrait (9:16)</Text>
          </Pressable>
          <Pressable
            style={[
              styles.optionButton,
              model.orientationMode === 'landscape' && styles.optionButtonActive,
            ]}
            onPress={() => props.onChangeOrientation('landscape')}
          >
            <Text style={styles.buttonText}>Paysage (16:9)</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Synchronisation cloud (API + OAuth PKCE)</Text>
      {model.providers.map((provider) => (
        <View key={provider.id} style={styles.card}>
          <View style={styles.providerHeader}>
            <Text style={styles.cardTitle}>{provider.displayName}</Text>
            <Text
              style={[
                styles.statusBadge,
                provider.needsReconnect && styles.statusWarning,
              ]}
            >
              {provider.statusLabel}
            </Text>
          </View>
          <Text style={styles.cardSubtitle}>
            {provider.priorityLabel} · {provider.scopeNote}
          </Text>
          {provider.accountEmail !== null ? (
            <Text style={styles.cardSubtitle}>Compte : {provider.accountEmail}</Text>
          ) : null}
          <Pressable
            style={provider.needsReconnect ? styles.warningButton : styles.secondaryButton}
            onPress={() => props.onConnectProvider(provider.id)}
          >
            <Text style={provider.needsReconnect ? styles.warningButtonText : styles.buttonText}>
              {provider.needsReconnect
                ? 'Reconnecter'
                : provider.status === 'ok'
                  ? 'Gérer la connexion'
                  : 'Connecter'}
            </Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.lg, gap: SPACING.md },
  sectionTitle: { color: COLORS.textPrimary, fontSize: 16, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  providerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '600' },
  cardSubtitle: { color: COLORS.textSecondary, fontSize: 12 },
  statusBadge: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '600' },
  statusWarning: { color: COLORS.warning },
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
  optionButtonActive: { borderColor: COLORS.accent, backgroundColor: '#102A43' },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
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
  warningButton: {
    backgroundColor: COLORS.warning,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  warningButtonText: { color: '#111827', fontSize: 13, fontWeight: '700' },
  buttonText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '600' },
});
