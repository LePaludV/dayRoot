import type { MediaChoice } from './DayMedia.tsx';
import { dailyStats, friendlyError } from '../presentation/dailyJournal.ts';
import { Reminders, useReminder } from './Reminders.tsx';
import { Backups } from './Backups.tsx';
import { useTheme } from './ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { JournalMaintenance, type MaintenanceProps } from './JournalMaintenance.tsx';
import { useRef, useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { assertDateIso } from '../domain/filename.ts';
import type { CloudProviderId, DateIso } from '../domain/models.ts';
import { shiftYearMonth, type MonthCalendarViewModel } from '../presentation/calendarViewModel.ts';
import type { CompilationPreflightViewModel } from '../presentation/compilationViewModel.ts';
import type { DayDetailViewModel } from '../presentation/dayDetailViewModel.ts';
import type { JournalController, SyncStatusSummary } from '../presentation/journalController.ts';
import type { SettingsViewModel } from '../presentation/settingsViewModel.ts';
import { CalendarScreen } from './screens/CalendarScreen.tsx';
import { ClipEditorScreen, type PickedMedia } from './screens/ClipEditorScreen.tsx';
import { CompilationScreen } from './screens/CompilationScreen.tsx';
import { DayDetailModal } from './screens/DayDetailModal.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { themedStyles, SPACING } from './theme.ts';

function report(error: unknown) {
  Alert.alert('Day Root', friendlyError(error));
}

type ActiveTab = 'calendar' | 'compile' | 'settings';

export interface FilmControls {
  prepareFilm(): void;
  filmProgress(): number;
  cancelFilm(): void;
  saveFilm(path: string): Promise<void>;
}
export interface AppShellProps {
  readonly app: import('../app/bootstrap.ts').BootstrappedApp;
  readonly root: string;
  readonly filmControls: FilmControls;
  readonly maintenance: Omit<MaintenanceProps, 'summary'>;
  readonly foreground: number;
  readonly revision: number;
  readonly onJobsQueued: () => void;
  readonly controller: JournalController;
  readonly todayIso: DateIso;
  readonly onPickMedia: (choice: MediaChoice) => Promise<PickedMedia | null>;
  readonly onSelectRootFolder: () => void;
  readonly onConnectProvider: (provider: CloudProviderId) => void;
  readonly onShareCompilation: (stagingUri: string, filename: string) => void;
}

const EMPTY_SYNC_SUMMARY: SyncStatusSummary = {
  queuedCount: 0,
  retryCount: 0,
  failedCount: 0,
  doneCount: 0,
  authRequiredProviders: [],
};

export function AppShell(props: AppShellProps) {
  const { mode, colors } = useTheme();
  const styles = sheets[mode];
  const initialYear = Number(props.todayIso.slice(0, 4));
  const initialMonth = Number(props.todayIso.slice(5, 7));

  const [locked, lock] = useState(false);
  const [tab, setTab] = useState<ActiveTab>('calendar');
  const [yearMonth, setYearMonth] = useState<{ year: number; month: number }>({
    year: initialYear,
    month: initialMonth,
  });
  const [calendarModel, setCalendarModel] = useState<MonthCalendarViewModel | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncStatusSummary>(EMPTY_SYNC_SUMMARY);
  const [selectedDay, setSelectedDay] = useState<DayDetailViewModel | null>(null);
  const [editingDate, setEditingDate] = useState<DateIso | null>(null);
  const [settingsModel, setSettingsModel] = useState<SettingsViewModel | null>(null);
  const [preflightModel, setPreflightModel] = useState<CompilationPreflightViewModel | null>(null);
  const [progress, setProgress] = useState(-1);
  const cancelled = useRef(false);
  const [saving, setSaving] = useState(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const monthStart = assertDateIso(
    `${yearMonth.year}-${String(yearMonth.month).padStart(2, '0')}-01`,
  );
  const lastDay = new Date(Date.UTC(yearMonth.year, yearMonth.month, 0)).getUTCDate();
  const monthEnd = assertDateIso(
    `${yearMonth.year}-${String(yearMonth.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  );

  const [customRange, setRange] = useState<readonly [DateIso, DateIso] | null>(null);
  const [start, end] = customRange ?? [monthStart, monthEnd];
  const [film, setFilm] = useState<{ uri: string; filename: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [dates, setDates] = useState<readonly DateIso[] | null>(null);
  const reminder = useReminder(dates, props.todayIso, props.foreground);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    const [nextCalendar, nextSync, nextSettings, filled] = await Promise.all([
      props.controller.loadMonth(yearMonth.year, yearMonth.month, props.todayIso),
      props.controller.getSyncStatusSummary(),
      props.controller.loadSettings(),
      props.controller.filledDates(),
    ]);
    if (current !== generation.current) return;
    setDates(filled);
    setCalendarModel(nextCalendar);
    setSyncSummary(nextSync);
    setSettingsModel(nextSettings);
  }, [props.controller, props.todayIso, yearMonth.month, yearMonth.year]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: la révision signale une écriture SQLite externe à cet écran.
  useEffect(() => {
    void refresh().catch(report);
  }, [refresh, props.revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: vérification manuelle du film
  useEffect(() => {
    if (film || isExporting || !calendarModel || tab !== 'compile') return;
    let current = true;
    setPreflightModel(null);
    setFilm(null);
    void props.controller
      .runCompilationPreflight(start, end)
      .then((next) => {
        if (current) setPreflightModel(next);
      })
      .catch((error) => {
        if (current) report(error);
      });
    return () => {
      current = false;
    };
  }, [tab, props.controller, start, end, calendarModel, retry, film, isExporting]);
  useEffect(() => {
    if (!isExporting) return;
    const timer = setInterval(() => setProgress(props.filmControls.filmProgress()), 200);
    return () => clearInterval(timer);
  }, [isExporting, props.filmControls]);

  const refreshAfterQueue = async () => {
    props.onJobsQueued();
    await refresh();
  };

  if (editingDate !== null) {
    return (
      <ClipEditorScreen
        dateIso={editingDate}
        orientationMode={settingsModel?.orientationMode ?? 'portrait'}
        onCancel={() => setEditingDate(null)}
        onPickMedia={props.onPickMedia}
        onSubmitClip={async (params) => {
          await props.controller.createClip(params);
          setEditingDate(null);
          await refreshAfterQueue();
        }}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.body}>
        {tab === 'calendar' && calendarModel !== null ? (
          <CalendarScreen
            stats={dailyStats(dates ?? [], props.todayIso)}
            model={calendarModel}
            connected={props.maintenance.connected}
            syncSummary={syncSummary}
            onPrevMonth={() => setYearMonth((prev) => shiftYearMonth(prev.year, prev.month, -1))}
            onNextMonth={() => setYearMonth((prev) => shiftYearMonth(prev.year, prev.month, 1))}
            onPressDay={(dateIso) => {
              void props.controller.openDay(dateIso).then(setSelectedDay).catch(report);
            }}
            onPressQuickAdd={(dateIso) => setEditingDate(dateIso)}
            onFilm={() => {
              setRange(null);
              setTab('compile');
            }}
            onJump={(date) =>
              setYearMonth({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) })
            }
            todayIso={props.todayIso}
            onSettings={() => setTab('settings')}
            onPressReconnectProvider={props.onConnectProvider}
          />
        ) : null}

        {tab === 'compile' ? (
          <CompilationScreen
            range={[start, end]}
            monthRange={[monthStart, monthEnd]}
            onRange={(range) => {
              setFilm(null);
              setPreflightModel(null);
              setRange(range);
              setRetry((n) => n + 1);
            }}
            model={preflightModel}
            progress={progress}
            onCancel={() => {
              cancelled.current = true;
              props.filmControls.cancelFilm();
            }}
            saving={saving}
            onSave={() => {
              if (!film || saving) return;
              setSaving(true);
              void props.filmControls
                .saveFilm(film.uri)
                .then(() => Alert.alert('Day Root', 'Film enregistré dans la galerie.'))
                .catch(report)
                .finally(() => setSaving(false));
            }}
            isExporting={isExporting}
            film={film?.uri ?? null}
            onShare={() => {
              if (film) props.onShareCompilation(film.uri, film.filename);
            }}
            onRunPreflight={() => {
              setFilm(null);
              setRetry((n) => n + 1);
            }}
            onDownloadMissing={(dates) => {
              void (async () => {
                for (const dateIso of dates) {
                  const detail = await props.controller.openDay(dateIso);
                  for (const version of detail.versions) {
                    if (version.canDownloadFromCloud) {
                      await props.controller.requestCloudDownload(version.id);
                    }
                  }
                }
                await refreshAfterQueue();
              })().catch(report);
            }}
            onExport={(policy) => {
              if (!props.filmControls.prepareFilm) {
                report(new Error('Installe la version native 0.3 pour exporter.'));
                return;
              }
              cancelled.current = false;
              props.filmControls.prepareFilm();
              setProgress(-1);
              setIsExporting(true);
              void props.controller
                .runCompilation(start, end, policy)
                .then((result) => {
                  if (!cancelled.current)
                    setFilm({ uri: result.outputStagingUri, filename: result.outputFilename });
                })
                .catch((error) => {
                  if (!cancelled.current) report(error);
                })
                .finally(() => setIsExporting(false));
            }}
          />
        ) : null}

        {tab === 'settings' && settingsModel !== null ? (
          <SettingsScreen
            busy={locked || props.maintenance.busy}
            model={settingsModel}
            onChangeOrientation={(mode) => {
              void props.controller.setOrientation(mode).then(setSettingsModel).catch(report);
            }}
            onSelectRootFolder={props.onSelectRootFolder}
            onConnectProvider={props.onConnectProvider}
          >
            <Backups
              revision={props.revision}
              app={props.app}
              root={props.root}
              refresh={refresh}
              reminder={reminder}
              disabled={locked || props.maintenance.busy}
              lock={lock}
              connected={props.maintenance.connected}
            />
            <Reminders key={reminder.saved} {...reminder} />
            <JournalMaintenance
              {...props.maintenance}
              busy={locked || props.maintenance.busy}
              summary={syncSummary}
            />
          </SettingsScreen>
        ) : null}
      </View>

      <View style={styles.tabBar}>
        {(
          [
            ['calendar', 'calendar-month-outline', 'Journal'],
            ['compile', 'movie-open-outline', 'Film'],
            ['settings', 'tune-variant', 'Réglages'],
          ] as const
        ).map(([key, icon, label]) => (
          <Pressable
            key={key}
            disabled={locked || isExporting || saving}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
            style={styles.tabItem}
            onPress={() => {
              if (key !== tab) setFilm(null);
              if (key === 'compile' && tab !== 'compile') setRange(null);
              setTab(key);
            }}
          >
            <Icon
              name={icon}
              size={23}
              color={tab === key ? colors.accent : colors.textSecondary}
            />
            <Text style={tab === key ? styles.tabTextActive : styles.tabText}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <DayDetailModal
        key={selectedDay?.dateIso ?? 'closed'}
        visible={selectedDay !== null}
        model={selectedDay}
        onClose={() => setSelectedDay(null)}
        onSelectActive={(dateIso, clipId) => {
          void props.controller
            .selectActiveClip(dateIso, clipId)
            .then((nextDetail) => {
              setSelectedDay(nextDetail);
              return refresh();
            })
            .catch(report);
        }}
        onRequestDownload={(clipId) => {
          void props.controller.requestCloudDownload(clipId).then(refreshAfterQueue).catch(report);
        }}
        onAddVersion={(dateIso) => {
          setSelectedDay(null);
          setEditingDate(dateIso);
        }}
        onConfirmDelete={(clipId, filename) => {
          void props.controller
            .deleteClip({
              clipId,
              filename,
              confirmedByUser: true,
              confirmedAt: Date.now(),
            })
            .then(() => {
              setSelectedDay(null);
              return refresh();
            })
            .catch(report);
        }}
      />
    </View>
  );
}

const sheets = themedStyles((colors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    body: { flex: 1 },
    tabBar: {
      flexDirection: 'row',
      backgroundColor: colors.bg,
      borderColor: colors.border,
      borderTopWidth: 1,
      paddingVertical: SPACING.sm,
    },
    tabItem: { flex: 1, gap: 4, alignItems: 'center', paddingVertical: SPACING.xs },
    tabText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
    tabTextActive: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  }),
);
