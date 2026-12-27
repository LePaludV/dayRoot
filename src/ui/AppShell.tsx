import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { assertDateIso } from '../domain/filename.ts';
import type { CloudProviderId, DateIso, SourceType } from '../domain/models.ts';
import {
  shiftYearMonth,
  type MonthCalendarViewModel,
} from '../presentation/calendarViewModel.ts';
import type { CompilationPreflightViewModel } from '../presentation/compilationViewModel.ts';
import type { DayDetailViewModel } from '../presentation/dayDetailViewModel.ts';
import type {
  JournalController,
  SyncStatusSummary,
} from '../presentation/journalController.ts';
import type { SettingsViewModel } from '../presentation/settingsViewModel.ts';
import { CalendarScreen } from './screens/CalendarScreen.tsx';
import { ClipEditorScreen, type PickedMedia } from './screens/ClipEditorScreen.tsx';
import { CompilationScreen } from './screens/CompilationScreen.tsx';
import { DayDetailModal } from './screens/DayDetailModal.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { COLORS, SPACING } from './theme.ts';

type ActiveTab = 'calendar' | 'compile' | 'settings';

export interface AppShellProps {
  readonly revision: number;
  readonly onJobsQueued: () => void;
  readonly controller: JournalController;
  readonly todayIso: DateIso;
  readonly onPickMedia: (sourceType: SourceType) => Promise<PickedMedia | null>;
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
  const initialYear = Number(props.todayIso.slice(0, 4));
  const initialMonth = Number(props.todayIso.slice(5, 7));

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
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const monthStart = assertDateIso(
    `${yearMonth.year}-${String(yearMonth.month).padStart(2, '0')}-01`,
  );
  const lastDay = new Date(Date.UTC(yearMonth.year, yearMonth.month, 0)).getUTCDate();
  const monthEnd = assertDateIso(
    `${yearMonth.year}-${String(yearMonth.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  );

  const refresh = useCallback(async () => {
    const [nextCalendar, nextSync, nextSettings] = await Promise.all([
      props.controller.loadMonth(yearMonth.year, yearMonth.month, props.todayIso),
      props.controller.getSyncStatusSummary(),
      props.controller.loadSettings(),
    ]);
    setCalendarModel(nextCalendar);
    setSyncSummary(nextSync);
    setSettingsModel(nextSettings);
  }, [props.controller, props.todayIso, yearMonth.month, yearMonth.year]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: la révision signale une écriture SQLite externe à cet écran.
  useEffect(() => {
    void refresh();
  }, [refresh, props.revision]);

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
            model={calendarModel}
            syncSummary={syncSummary}
            onPrevMonth={() => setYearMonth((prev) => shiftYearMonth(prev.year, prev.month, -1))}
            onNextMonth={() => setYearMonth((prev) => shiftYearMonth(prev.year, prev.month, 1))}
            onPressDay={(dateIso) => {
              void props.controller.openDay(dateIso).then(setSelectedDay);
            }}
            onPressQuickAdd={(dateIso) => setEditingDate(dateIso)}
            onRequestDownload={(clipId) => {
              void props.controller.requestCloudDownload(clipId).then(refreshAfterQueue);
            }}
            onPressReconnectProvider={props.onConnectProvider}
          />
        ) : null}

        {tab === 'compile' ? (
          <CompilationScreen
            model={preflightModel}
            startDate={monthStart}
            endDate={monthEnd}
            isExporting={isExporting}
            onRunPreflight={() => {
              void props.controller
                .runCompilationPreflight(monthStart, monthEnd)
                .then(setPreflightModel);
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
              })();
            }}
            onExport={(policy) => {
              setIsExporting(true);
              void props.controller
                .runCompilation(monthStart, monthEnd, policy)
                .then((result) => {
                  props.onShareCompilation(result.outputStagingUri, result.outputFilename);
                })
                .finally(() => setIsExporting(false));
            }}
          />
        ) : null}

        {tab === 'settings' && settingsModel !== null ? (
          <SettingsScreen
            model={settingsModel}
            onChangeOrientation={(mode) => {
              void props.controller.setOrientation(mode).then(setSettingsModel);
            }}
            onSelectRootFolder={props.onSelectRootFolder}
            onConnectProvider={props.onConnectProvider}
          />
        ) : null}
      </View>

      <View style={styles.tabBar}>
        <Pressable style={styles.tabItem} onPress={() => setTab('calendar')}>
          <Text style={tab === 'calendar' ? styles.tabTextActive : styles.tabText}>Journal</Text>
        </Pressable>
        <Pressable style={styles.tabItem} onPress={() => setTab('compile')}>
          <Text style={tab === 'compile' ? styles.tabTextActive : styles.tabText}>Compiler</Text>
        </Pressable>
        <Pressable style={styles.tabItem} onPress={() => setTab('settings')}>
          <Text style={tab === 'settings' ? styles.tabTextActive : styles.tabText}>Réglages</Text>
        </Pressable>
      </View>

      <DayDetailModal
        visible={selectedDay !== null}
        model={selectedDay}
        onClose={() => setSelectedDay(null)}
        onSelectActive={(dateIso, clipId) => {
          void props.controller
            .selectActiveClip(dateIso, clipId)
            .then((nextDetail) => {
              setSelectedDay(nextDetail);
              return refresh();
            });
        }}
        onRequestDownload={(clipId) => {
          void props.controller.requestCloudDownload(clipId).then(refreshAfterQueue);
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
            });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    paddingVertical: SPACING.sm,
  },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: SPACING.xs },
  tabText: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: COLORS.accent, fontSize: 13, fontWeight: '700' },
});
