import config from '../../../app.config.ts';
import { useTheme } from '../ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { OrientationMode } from '../../domain/mediaProfile.ts';
import type { CloudProviderId } from '../../domain/models.ts';
import type { SettingsViewModel } from '../../presentation/settingsViewModel.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

export interface SettingsScreenProps {
  readonly children: React.ReactNode;
  readonly busy: boolean;
  readonly model: SettingsViewModel;
  readonly onChangeOrientation: (mode: OrientationMode) => void;
  readonly onSelectRootFolder: () => void;
  readonly onConnectProvider: (provider: CloudProviderId) => void;
}

export function SettingsScreen(props: SettingsScreenProps) {
  const { mode, colors, preference, choose } = useTheme();
  const styles = sheets[mode];
  const { model } = props;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Réglages</Text>
      <Text style={styles.label}>Apparence</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Thème"
        style={[styles.row, { padding: 5, gap: 4 }]}
      >
        {(
          [
            ['system', 'Système', 'theme-light-dark'],
            ['light', 'Clair', 'white-balance-sunny'],
            ['dark', 'Sombre', 'moon-waning-crescent'],
          ] as const
        ).map(([value, label, icon]) => {
          const selected = preference === value;
          const color = selected ? colors.accent : colors.textSecondary;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected }}
              onPress={() => choose(value)}
              style={[
                styles.option,
                { flexDirection: 'column', paddingVertical: 10, gap: 5 },
                selected && { backgroundColor: colors.surfaceElevated },
              ]}
            >
              <Icon name={icon} size={20} color={color} />
              <Text style={[styles.bold, { color }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.label}>Dossier local</Text>
      <Pressable disabled={props.busy} style={styles.row} onPress={props.onSelectRootFolder}>
        <Icon name="folder-outline" color={colors.accent} size={26} />
        <View style={{ flex: 1 }}>
          <Text style={styles.bold}>{model.rootFolderLabel ?? 'Sur cet appareil'}</Text>
          <Text style={styles.sub}>
            {model.hasRootFolder ? 'Changer de dossier' : 'Choisir un dossier'}
          </Text>
        </View>
        <Icon name="chevron-right" color={colors.textSecondary} size={22} />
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
              style={[styles.option, selected && { backgroundColor: colors.surfaceElevated }]}
              onPress={() => props.onChangeOrientation(mode)}
            >
              <Icon
                name={mode === 'portrait' ? 'cellphone' : 'rectangle-outline'}
                color={selected ? colors.accent : colors.textSecondary}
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
          disabled={props.busy}
          key={provider.id}
          style={styles.row}
          onPress={() => props.onConnectProvider(provider.id)}
        >
          <Icon
            name={provider.id === 'kdrive' ? 'cloud-outline' : 'google-drive'}
            size={25}
            color={colors.accent}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.bold}>{provider.displayName}</Text>
            <Text style={[styles.sub, provider.needsReconnect && { color: colors.warning }]}>
              {provider.statusLabel}
              {provider.accountEmail ? ` · ${provider.accountEmail}` : ''}
            </Text>
          </View>
          <Text style={{ color: colors.accent, fontWeight: '600' }}>
            {provider.status === 'ok'
              ? 'Déconnecter'
              : provider.needsReconnect
                ? 'Reconnecter'
                : 'Connecter'}
          </Text>
        </Pressable>
      ))}
      {props.children}
      <Text style={[styles.sub, { textAlign: 'center' }]}>Day Root · v{config.version}</Text>
    </ScrollView>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    container: { flex: 1 },
    content: { padding: 20, gap: 12 },
    title: { fontSize: 32, fontWeight: '700', letterSpacing: -1.2, color: colors.textPrimary },
    label: {
      marginTop: 15,
      textTransform: 'uppercase',
      letterSpacing: 1.4,
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: SPACING.lg,
      backgroundColor: colors.surface,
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
    sub: { fontSize: 13, color: colors.textSecondary, marginTop: 3 },
    bold: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  }),
);
