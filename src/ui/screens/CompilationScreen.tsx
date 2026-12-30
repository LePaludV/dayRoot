import { useTheme } from '../ThemeProvider.tsx';
import { useState } from 'react';
import { assertDateIso } from '../../domain/filename.ts';
import { DateSelector } from '../DateSelector.tsx';
import { Preview, Cover } from '../Media.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { CompilationPolicy } from '../../domain/compileVideoUseCase.ts';
import type { DateIso } from '../../domain/models.ts';
import {
  changeFilmDate,
  type CompilationPreflightViewModel,
} from '../../presentation/compilationViewModel.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

export interface CompilationScreenProps {
  readonly model: CompilationPreflightViewModel | null;
  readonly range: readonly [DateIso, DateIso];
  readonly monthRange: readonly [DateIso, DateIso];
  readonly onRange: (range: readonly [DateIso, DateIso]) => void;
  readonly film: string | null;
  readonly onShare: () => void;
  readonly progress: number;
  readonly onCancel: () => void;
  readonly onSave: () => void;
  readonly saving: boolean;
  readonly isExporting: boolean;
  readonly onRunPreflight: () => void;
  readonly onDownloadMissing: (dates: readonly DateIso[]) => void;
  readonly onExport: (policy: CompilationPolicy) => void;
}

export function CompilationScreen(props: CompilationScreenProps) {
  const { mode, colors } = useTheme();
  const styles = sheets[mode];
  const { model, range, monthRange } = props;
  const [picker, setPicker] = useState<0 | 1 | null>(null);
  const covers = model?.covers ?? [];
  const year = range[0].slice(0, 4);
  const yearRange = [assertDateIso(`${year}-01-01`), assertDateIso(`${year}-12-31`)] as const;
  const date = (d: DateIso) =>
    new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const same = (other: readonly [DateIso, DateIso]) =>
    range[0] === other[0] && range[1] === other[1];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.row}>
        <Text style={styles.title}>Mon film</Text>
        <Pressable
          accessibilityLabel="Vérifier les clips"
          disabled={props.isExporting || props.saving}
          onPress={props.onRunPreflight}
          style={{ padding: 12 }}
        >
          <Icon name="refresh" color={colors.accent} size={24} />
        </Pressable>
      </View>
      <View style={styles.row}>
        {(
          [
            ['Mois', monthRange],
            [`Année ${year}`, yearRange],
          ] as const
        ).map(([label, period]) => (
          <Pressable
            key={label}
            disabled={props.isExporting || props.saving}
            style={[styles.period, same(period) && { backgroundColor: colors.accent }]}
            onPress={() => props.onRange(period)}
          >
            <Text style={[styles.bold, same(period) && { color: colors.accentText }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        {([0, 1] as const).map((index) => (
          <Pressable
            key={index}
            disabled={props.isExporting || props.saving}
            onPress={() => setPicker(index)}
            style={[styles.period, { alignItems: 'flex-start', gap: 4 }]}
          >
            <Text style={styles.detail}>{index === 0 ? 'Du' : 'Au'}</Text>
            <Text style={styles.bold}>{date(range[index])}</Text>
          </Pressable>
        ))}
      </View>
      {picker !== null && (
        <DateSelector
          value={range[picker]}
          title={picker === 0 ? 'Premier jour' : 'Dernier jour'}
          onClose={() => setPicker(null)}
          onChoose={(value) => {
            props.onRange(changeFilmDate(range, picker, value));
            setPicker(null);
          }}
        />
      )}
      {props.film ? (
        <Preview film uri={props.film} />
      ) : (
        <View style={styles.poster}>
          {covers.slice(-4).map((uri) => (
            <View key={uri} style={{ flex: 1 }}>
              <Cover uri={uri} />
            </View>
          ))}
          {!covers.length && (
            <Icon
              name="movie-open-outline"
              style={{ alignSelf: 'center' }}
              size={54}
              color={colors.accent}
            />
          )}
        </View>
      )}
      <View style={styles.row}>
        <Text style={styles.month}>{props.film ? 'Mon aperçu' : 'Durée estimée'}</Text>
        <Text style={styles.month}>{model?.readyLocalCount ?? 0} s</Text>
      </View>
      {model ? (
        <>
          <View style={styles.card}>
            {(
              [
                ['filmstrip', 'Clips locaux prêts', model.readyLocalCount],
                ['calendar-blank-outline', 'Jours sans clip', model.missingCount],
                ['cloud-outline', 'En ligne uniquement', model.cloudOnlyDates.length],
                ['layers-outline', 'Versions à choisir', model.unresolvedMultiVersionDates.length],
                ['alert-circle-outline', 'Conflits', model.conflictDates.length],
              ] as const
            ).map(
              ([icon, title, n], i) =>
                (i < 2 || n > 0) && (
                  <View key={title} style={styles.row}>
                    <Icon name={icon} color={i < 2 ? colors.accent : colors.warning} size={21} />
                    <Text style={[styles.detail, { flex: 1 }]}>{title}</Text>
                    <Text style={styles.bold}>{n}</Text>
                  </View>
                ),
            )}
          </View>
          {(model.unresolvedMultiVersionDates.length > 0 || model.conflictDates.length > 0) && (
            <Text style={styles.detail}>
              Vérifie les versions et les conflits dans le journal avant l’export.
            </Text>
          )}
          {model.cloudOnlyDates.length > 0 && (
            <Pressable
              style={styles.card}
              onPress={() => props.onDownloadMissing(model.cloudOnlyDates)}
            >
              <Text style={styles.bold}>Télécharger les clips manquants</Text>
            </Pressable>
          )}
          {!model.readyLocalCount && !model.cloudOnlyDates.length && (
            <Text style={styles.detail}>
              Ajoute une seconde au journal pour créer ton premier film.
            </Text>
          )}
          <View style={{ flex: 1 }} />
          {props.isExporting ? (
            <View style={styles.card}>
              <View style={styles.row}>
                <ActivityIndicator color={colors.accent} />
                <Text style={styles.bold}>
                  {props.progress < 0 ? 'Montage en cours…' : `Export · ${props.progress} %`}
                </Text>
                <Pressable onPress={props.onCancel} hitSlop={12}>
                  <Text style={[styles.bold, { color: colors.danger }]}>Annuler</Text>
                </Pressable>
              </View>
              {props.progress >= 0 && (
                <View style={{ height: 6, backgroundColor: colors.border, borderRadius: 3 }}>
                  <View
                    style={{
                      borderRadius: 3,
                      height: 6,
                      width: `${props.progress}%`,
                      backgroundColor: colors.accent,
                    }}
                  />
                </View>
              )}
            </View>
          ) : props.film ? (
            <>
              {(Platform.OS !== 'android' || Number(Platform.Version) >= 29) && (
                <Pressable
                  disabled={props.saving}
                  style={[styles.button, { backgroundColor: colors.surface }]}
                  onPress={props.onSave}
                >
                  <Icon name="download-outline" color={colors.accent} size={21} />
                  <Text style={styles.bold}>
                    {props.saving ? 'Enregistrement…' : 'Enregistrer dans la galerie'}
                  </Text>
                </Pressable>
              )}
              <Pressable style={styles.button} onPress={props.onShare}>
                <Icon name="share-variant-outline" color={colors.accentText} size={21} />
                <Text style={[styles.bold, { color: colors.accentText }]}>Partager le film</Text>
              </Pressable>
            </>
          ) : (
            (model.canExportDirectly || model.canExcludeCloudAndExport) && (
              <Pressable
                disabled={props.isExporting || props.saving}
                style={styles.button}
                onPress={() =>
                  props.onExport(model.canExportDirectly ? 'strict' : 'exclude_cloud_only')
                }
              >
                <Icon name="movie-open-outline" color={colors.accentText} size={21} />
                <Text style={[styles.bold, { color: colors.accentText }]}>
                  {model.canExportDirectly ? 'Créer le film' : 'Exporter les clips locaux'}
                </Text>
              </Pressable>
            )
          )}
        </>
      ) : (
        <Text style={styles.detail}>Vérification des clips…</Text>
      )}
    </ScrollView>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    container: { flex: 1 },
    period: {
      flex: 1,
      alignItems: 'center',
      padding: 12,
      backgroundColor: colors.surface,
      borderRadius: RADII.md,
    },
    content: { padding: 20, gap: 18, flexGrow: 1 },
    title: { fontSize: 32, fontWeight: '700', letterSpacing: -1.2, color: colors.textPrimary },
    month: { fontSize: 21, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    row: { flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'space-between' },
    poster: {
      height: 210,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'stretch',
      borderRadius: RADII.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      gap: 2,
      paddingTop: 0,
    },
    card: { padding: SPACING.lg, borderRadius: RADII.md, backgroundColor: colors.surface, gap: 18 },
    detail: { color: colors.textSecondary, fontSize: 15 },
    bold: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
      borderRadius: RADII.md,
      minHeight: 52,
      gap: 9,
    },
  }),
);
