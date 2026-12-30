import { MemoryPlayer } from '../MemoryPlayer.tsx';
import { Modal } from 'react-native';
import { DayRootLogo } from '../DayRootLogo.tsx';
import { useTheme } from '../ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { DateSelector } from '../DateSelector.tsx';
import { Cover } from '../Media.tsx';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CloudProviderId, DateIso } from '../../domain/models.ts';
import type { MonthCalendarViewModel } from '../../presentation/calendarViewModel.ts';
import type { SyncStatusSummary } from '../../presentation/journalController.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

export interface CalendarScreenProps {
  readonly model: MonthCalendarViewModel;
  readonly stats: { total: number; current: number; best: number };
  readonly connected: boolean;
  readonly syncSummary: SyncStatusSummary;
  readonly todayIso: DateIso;
  readonly onJump: (date: DateIso) => void;
  readonly onPrevMonth: () => void;
  readonly onNextMonth: () => void;
  readonly onPressDay: (dateIso: DateIso) => void;
  readonly onPressQuickAdd: (dateIso: DateIso) => void;
  readonly onFilm: () => void;
  readonly onSettings: () => void;
  readonly onPressReconnectProvider: (provider: CloudProviderId) => void;
}

export function CalendarScreen(props: CalendarScreenProps) {
  const { mode, colors } = useTheme();
  const s = sheets[mode];
  const [watch, setWatch] = useState(false);
  const [jump, setJump] = useState(false);
  const { model, syncSummary } = props;

  const current = model.cells.filter((c) => c.isCurrentMonth);
  const items = current.flatMap((cell) =>
    cell.previewUri && !cell.needsSelection && !cell.hasMetaConflict
      ? [{ date: cell.dateIso, uri: cell.previewUri }]
      : [],
  );
  const today = current.find((c) => c.isToday);
  const featured = today ?? current.filter((c) => c.clipCount).at(-1);
  const filled = model.stats.filledDays;
  const open = (cell: (typeof current)[number]) =>
    cell.clipCount ? props.onPressDay(cell.dateIso) : props.onPressQuickAdd(cell.dateIso);
  const pending = props.connected ? syncSummary.queuedCount + syncSummary.retryCount : 0;
  const issues = syncSummary.failedCount + syncSummary.authRequiredProviders.length;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.row}>
          <DayRootLogo size={34} />
          <Text style={s.brand}>Day Root</Text>
          <Pressable
            accessibilityLabel="Réglages de synchronisation"
            onPress={props.onSettings}
            style={s.pill}
          >
            <Icon
              name={
                issues ? 'cloud-alert-outline' : pending ? 'cloud-sync-outline' : 'cloud-outline'
              }
              size={22}
              color={issues ? colors.danger : colors.textPrimary}
            />
          </Pressable>
        </View>
        {syncSummary.authRequiredProviders.map((id) => (
          <Pressable key={id} onPress={() => props.onPressReconnectProvider(id)}>
            <Text style={{ color: colors.warning }}>
              Reconnecter {id === 'kdrive' ? 'kDrive' : 'Google Drive'} →
            </Text>
          </Pressable>
        ))}
        <View style={s.row}>
          <Pressable
            accessibilityLabel="Changer de mois"
            style={{ flex: 1 }}
            onPress={() => setJump(true)}
          >
            <Text style={s.title}>
              {model.monthLabel} <Icon name="chevron-down" size={18} />
            </Text>
          </Pressable>
          {jump && (
            <DateSelector
              title="Aller au mois"
              monthOnly
              value={current[0]?.dateIso ?? props.todayIso}
              onClose={() => setJump(false)}
              onChoose={(date) => {
                setJump(false);
                props.onJump(date);
              }}
            />
          )}
          <Pressable onPress={props.onFilm} style={s.pill} accessibilityLabel="Film du mois">
            <Icon name="movie-open-outline" size={19} color={colors.textPrimary} />
            <Text style={s.bold}>{filled} s</Text>
          </Pressable>
        </View>
        <View style={s.row}>
          <Text style={[s.sub, { flex: 1 }]}>
            {filled} {filled === 1 ? 'jour filmé' : 'jours filmés'} sur{' '}
            {Math.max(filled, today?.dayNumber ?? current.length)}
          </Text>
          <Pressable
            accessibilityLabel="Mois précédent"
            style={s.arrow}
            onPress={props.onPrevMonth}
          >
            <Icon name="chevron-left" color={colors.textPrimary} size={24} />
          </Pressable>
          <Pressable accessibilityLabel="Mois suivant" style={s.arrow} onPress={props.onNextMonth}>
            <Icon name="chevron-right" color={colors.textPrimary} size={24} />
          </Pressable>
        </View>
        <View style={s.week}>
          {model.weekdayLabels.map((l) => (
            <Text key={l} style={s.weekday}>
              {l[0]}
            </Text>
          ))}
        </View>
        {Array.from({ length: model.cells.length / 7 }, (_, week) =>
          model.cells.slice(week * 7, week * 7 + 7),
        ).map((row) => (
          <View style={s.week} key={row[0]?.dateIso}>
            {row.map((cell) => {
              if (!cell.isCurrentMonth) return <View key={cell.dateIso} style={{ flex: 1 }} />;
              const icon = (
                {
                  SYNCED: 'check',
                  MULTI_VERSION: 'layers-outline',
                  LOCAL_ONLY: 'cellphone',
                  CLOUD_ONLY: 'cloud-download-outline',
                  CONFLICT_META: 'alert-circle',
                  EMPTY: null,
                } as const
              )[cell.badgeState];
              return (
                <Pressable
                  key={cell.dateIso}
                  accessibilityRole="button"
                  accessibilityLabel={`${cell.dateIso}, ${cell.badgeLabel}, ${cell.ctaLabel}`}
                  style={[s.day, cell.isToday && s.today]}
                  onPress={() => open(cell)}
                >
                  {icon ? (
                    <View style={s.tile}>
                      {cell.previewUri && <Cover key={cell.previewUri} uri={cell.previewUri} />}
                      <View style={s.overlay}>
                        <Icon
                          name={icon}
                          color={cell.needsSelection || cell.hasMetaConflict ? '#ffda88' : 'white'}
                          size={14}
                          style={{ alignSelf: 'flex-end' }}
                        />
                        <Text style={{ fontWeight: '700', color: 'white', fontSize: 13 }}>
                          {cell.dayNumber}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <Text style={s.bold}>{cell.dayNumber}</Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
        {!today && (
          <Pressable
            onPress={() => props.onJump(props.todayIso)}
            style={[s.pill, { alignSelf: 'center', marginTop: 16 }]}
          >
            <Text style={s.bold}>Revenir à aujourd’hui</Text>
          </Pressable>
        )}
        {items.length > 0 && (
          <Pressable
            style={[s.pill, { marginTop: 15, alignSelf: 'center' }]}
            onPress={() => setWatch(true)}
          >
            <Icon name="play-circle-outline" size={21} color={colors.accent} />
            <Text style={s.bold}>Lire le mois · {items.length} s</Text>
          </Pressable>
        )}
        {watch && (
          <Modal visible onRequestClose={() => setWatch(false)}>
            <MemoryPlayer items={items} close={() => setWatch(false)} />
          </Modal>
        )}
        <View style={[s.row, { marginTop: 16 }]}>
          {(
            [
              ['Jours filmés', props.stats.total],
              ['Série actuelle', props.stats.current],
              ['Record', props.stats.best],
            ] as const
          ).map(([label, n]) => (
            <View key={label} style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ fontSize: 20, color: colors.accent, fontWeight: '700' }}>{n}</Text>
              <Text style={s.sub}>{label}</Text>
            </View>
          ))}
        </View>
        {featured && (
          <Pressable style={[s.row, { marginTop: 20 }]} onPress={() => open(featured)}>
            <View style={s.thumb}>
              <Icon
                name={featured.clipCount ? 'movie-outline' : 'plus'}
                size={24}
                color={colors.accent}
              />
              {featured.previewUri && <Cover key={featured.previewUri} uri={featured.previewUri} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.bold}>{featured.isToday ? 'Aujourd’hui' : 'Dernier souvenir'}</Text>
              <Text style={s.sub}>
                {featured.dayNumber} {model.monthLabel.split(' ')[0]?.toLowerCase()} ·{' '}
                {featured.clipCount > 1
                  ? `${featured.clipCount} versions`
                  : featured.clipCount
                    ? featured.badgeLabel
                    : 'Ajouter un souvenir'}
              </Text>
            </View>
            <Icon name="chevron-right" size={21} color={colors.textSecondary} />
          </Pressable>
        )}
        {pending + syncSummary.failedCount > 0 && (
          <Text style={[s.sub, { marginTop: 18 }]}>
            Synchronisation · {pending} en attente · {syncSummary.failedCount} en échec
          </Text>
        )}
      </ScrollView>
      {today && (
        <Pressable onPress={() => props.onPressQuickAdd(today.dateIso)} style={s.add}>
          <Icon name="plus" size={21} color={colors.accentText} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.accentText }}>
            Ajouter une seconde
          </Text>
        </Pressable>
      )}
    </View>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    content: { padding: SPACING.lg, paddingBottom: 24 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brand: {
      fontSize: 21,
      letterSpacing: -0.7,
      fontWeight: '700',
      color: colors.textPrimary,
      flex: 1,
    },
    title: {
      fontSize: 31,
      fontWeight: '700',
      letterSpacing: -1.3,
      color: colors.textPrimary,
      flex: 1,
      marginTop: 18,
      marginBottom: 6,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      minHeight: 42,
      backgroundColor: colors.surface,
      borderRadius: 30,
    },
    arrow: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
    bold: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    sub: { fontSize: 13, color: colors.textSecondary, marginTop: 3 },
    week: { flexDirection: 'row', gap: 5, marginTop: 5 },
    weekday: {
      flex: 1,
      textAlign: 'center',
      fontSize: 12,
      color: colors.textSecondary,
      fontWeight: '600',
      marginVertical: 5,
    },
    day: {
      flex: 1,
      aspectRatio: 0.84,
      minHeight: 46,
      backgroundColor: colors.surface,
      borderRadius: RADII.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    today: { outlineWidth: 2, outlineOffset: 1, outlineColor: colors.accent },
    tile: {
      ...StyleSheet.absoluteFill,
      backgroundColor: '#487e70',
      borderRadius: RADII.sm,
      overflow: 'hidden',
    },
    overlay: { flex: 1, backgroundColor: '#081a1844', padding: 4, justifyContent: 'space-between' },
    thumb: {
      width: 60,
      height: 54,
      backgroundColor: colors.surface,
      borderRadius: 11,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 4,
    },
    add: {
      margin: 16,
      marginTop: 8,
      borderRadius: 16,
      backgroundColor: colors.accent,
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
  }),
);
