import Icon from '@expo/vector-icons/MaterialCommunityIcons';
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
      <Text style={styles.title}>Réglages</Text>
      <Text style={styles.label}>Dossier local</Text>
      <Pressable style={styles.row} onPress={props.onSelectRootFolder}>
        <Icon name="folder-outline" color={COLORS.accent} size={26} />
        <View style={{ flex: 1 }}>
          <Text style={styles.bold}>{model.rootFolderLabel ?? 'Sur cet appareil'}</Text>
          <Text style={styles.sub}>
            {model.hasRootFolder ? 'Changer de dossier' : 'Choisir un dossier'}
          </Text>
        </View>
        <Icon name="chevron-right" color={COLORS.textSecondary} size={22} />
      </Pressable>
      <Text style={styles.label}>Format des vidéos</Text>
      <View style={[styles.row, { padding: 5, gap: 4 }]}>
        {(['portrait', 'landscape'] as const).map((mode) => {
          const selected = model.orientationMode === mode;
          return (
            <Pressable
              key={mode}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={[styles.option, selected && { backgroundColor: COLORS.surfaceElevated }]}
              onPress={() => props.onChangeOrientation(mode)}
            >
              <Icon
                name={mode === 'portrait' ? 'cellphone' : 'rectangle-outline'}
                color={selected ? COLORS.accent : COLORS.textSecondary}
                size={21}
              />
              <Text style={styles.bold}>{mode === 'portrait' ? 'Portrait' : 'Paysage'}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.sub}>
        {model.resolutionLabel} · {model.fps} images par seconde
      </Text>
      <Text style={styles.label}>Synchronisation</Text>
      {model.providers.map((provider) => (
        <Pressable
          key={provider.id}
          style={styles.row}
          onPress={() => props.onConnectProvider(provider.id)}
        >
          <Icon
            name={provider.id === 'kdrive' ? 'cloud-outline' : 'google-drive'}
            size={25}
            color={COLORS.accent}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.bold}>{provider.displayName}</Text>
            <Text style={[styles.sub, provider.needsReconnect && { color: COLORS.warning }]}>
              {provider.statusLabel}
              {provider.accountEmail ? ` · ${provider.accountEmail}` : ''}
            </Text>
          </View>
          <Text style={{ color: COLORS.accent, fontWeight: '600' }}>
            {provider.needsReconnect
              ? 'Reconnecter'
              : provider.status === 'ok'
                ? 'Gérer'
                : 'Connecter'}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, gap: 12 },
  title: { fontSize: 32, fontWeight: '700', letterSpacing: -1.2, color: COLORS.textPrimary },
  label: {
    marginTop: 15,
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
  },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 45,
    gap: 6,
    borderRadius: 12,
  },
  sub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 3 },
  bold: { fontSize: 15, fontWeight: '600', color: COLORS.textPrimary },
});
