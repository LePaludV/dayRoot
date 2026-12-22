import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CloudProviderId, DateIso } from '../../domain/models.ts';
import type { MonthCalendarViewModel } from '../../presentation/calendarViewModel.ts';
import type { SyncStatusSummary } from '../../presentation/journalController.ts';
import { BADGE_TONE_COLORS, COLORS, RADII, SPACING } from '../theme.ts';

export interface CalendarScreenProps {
  readonly model: MonthCalendarViewModel;
  readonly syncSummary: SyncStatusSummary;
  readonly onPrevMonth: () => void;
  readonly onNextMonth: () => void;
  readonly onPressDay: (dateIso: DateIso) => void;
  readonly onPressQuickAdd: (dateIso: DateIso) => void;
  readonly onRequestDownload: (clipId: string) => void;
  readonly onPressReconnectProvider: (provider: CloudProviderId) => void;
}

export function CalendarScreen(props: CalendarScreenProps) {
  const { model, syncSummary } = props;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {syncSummary.authRequiredProviders.length > 0 ? (
        <View style={styles.alertBanner}>
          <Text style={styles.alertTitle}>Authentification cloud requise</Text>
          <View style={styles.alertActions}>
            {syncSummary.authRequiredProviders.map((provider) => (
              <Pressable
                key={provider}
                style={styles.alertButton}
                onPress={() => props.onPressReconnectProvider(provider)}
              >
                <Text style={styles.alertButtonText}>
                  Reconnecter {provider === 'kdrive' ? 'kDrive' : 'Google Drive'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.header}>
        <Pressable style={styles.navButton} onPress={props.onPrevMonth} accessibilityLabel="Mois précédent">
          <Text style={styles.navButtonText}>‹</Text>
        </Pressable>
        <View style={styles.titleBlock}>
          <Text style={styles.monthTitle}>{model.monthLabel}</Text>
          <Text style={styles.monthSubtitle}>
            {model.stats.filledDays} jour(s) · {model.stats.cloudOnlyDays} cloud ·{' '}
            {model.stats.unresolvedDays} à choisir
          </Text>
        </View>
        <Pressable style={styles.navButton} onPress={props.onNextMonth} accessibilityLabel="Mois suivant">
          <Text style={styles.navButtonText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.weekdaysRow}>
        {model.weekdayLabels.map((label, index) => (
          <View key={`${label}-${index}`} style={styles.weekdayCell}>
            <Text style={styles.weekdayText}>{label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {model.cells.map((cell) => {
          const tone = BADGE_TONE_COLORS[cell.badgeTone];
          return (
            <Pressable
              key={cell.dateIso}
              style={[
                styles.dayCell,
                !cell.isCurrentMonth && styles.dayCellMuted,
                cell.isToday && styles.dayCellToday,
              ]}
              onPress={() => {
                if (cell.badgeState === 'EMPTY') {
                  props.onPressQuickAdd(cell.dateIso);
                } else {
                  props.onPressDay(cell.dateIso);
                }
              }}
            >
              <Text style={styles.dayNumber}>{cell.dayNumber}</Text>
              <View style={[styles.badge, { backgroundColor: tone.bg }]}>
                <Text style={[styles.badgeText, { color: tone.fg }]} numberOfLines={1}>
                  {cell.badgeState === 'EMPTY' ? '+' : cell.badgeLabel}
                </Text>
              </View>
              {cell.canDownloadFromCloud && cell.activeClipId !== null ? (
                <Pressable
                  style={styles.downloadChip}
                  onPress={() => props.onRequestDownload(cell.activeClipId ?? '')}
                >
                  <Text style={styles.downloadChipText}>Télécharger</Text>
                </Pressable>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <View style={styles.syncFooter}>
        <Text style={styles.syncFooterText}>
          Queue sync : {syncSummary.queuedCount} en attente · {syncSummary.retryCount} retry ·{' '}
          {syncSummary.failedCount} échec(s)
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.md, gap: SPACING.md },
  alertBanner: {
    backgroundColor: '#3B2806',
    borderColor: COLORS.warning,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  alertTitle: { color: '#FDE68A', fontSize: 13, fontWeight: '600' },
  alertActions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  alertButton: {
    backgroundColor: COLORS.warning,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
  },
  alertButtonText: { color: '#111827', fontSize: 12, fontWeight: '600' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navButton: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  navButtonText: { color: COLORS.textPrimary, fontSize: 20, fontWeight: '600' },
  titleBlock: { alignItems: 'center' },
  monthTitle: { color: COLORS.textPrimary, fontSize: 18, fontWeight: '700' },
  monthSubtitle: { color: COLORS.textSecondary, fontSize: 12 },
  weekdaysRow: { flexDirection: 'row' },
  weekdayCell: { width: '14.28%', alignItems: 'center', paddingVertical: SPACING.xs },
  weekdayText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.28%',
    minHeight: 74,
    padding: SPACING.xs,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    gap: SPACING.xs,
  },
  dayCellMuted: { opacity: 0.45 },
  dayCellToday: { borderColor: COLORS.accent },
  dayNumber: { color: COLORS.textPrimary, fontSize: 12, fontWeight: '600' },
  badge: {
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    alignItems: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '600' },
  downloadChip: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.sm,
    paddingVertical: 2,
    alignItems: 'center',
  },
  downloadChipText: { color: COLORS.accentText, fontSize: 9, fontWeight: '600' },
  syncFooter: {
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  syncFooterText: { color: COLORS.textSecondary, fontSize: 12 },
});
