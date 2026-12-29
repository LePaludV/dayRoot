import { resolveDayState } from '../domain/dayState.ts';
import { assertDateIso } from '../domain/filename.ts';
import type { ClipRecord, DateIso, DayBadgeState, DayRecord } from '../domain/models.ts';

export type BadgeTone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

export interface DayCellViewModel {
  readonly dateIso: DateIso;
  readonly dayNumber: number;
  readonly isCurrentMonth: boolean;
  readonly isToday: boolean;
  readonly badgeState: DayBadgeState;
  readonly badgeLabel: string;
  readonly badgeTone: BadgeTone;
  readonly needsSelection: boolean;
  readonly clipCount: number;
  readonly localCount: number;
  readonly remoteCount: number;
  readonly canDownloadFromCloud: boolean;
  readonly hasMetaConflict: boolean;
  readonly activeClipId: string | null;
  readonly previewUri: string | null;
  readonly ctaLabel: string;
}

export interface MonthCalendarViewModel {
  readonly year: number;
  /** Mois 1..12. */
  readonly month: number;
  readonly monthLabel: string;
  readonly weekdayLabels: readonly string[];
  readonly cells: readonly DayCellViewModel[];
  readonly stats: {
    readonly filledDays: number;
    readonly syncedDays: number;
    readonly localOnlyDays: number;
    readonly cloudOnlyDays: number;
    readonly multiVersionDays: number;
    readonly unresolvedDays: number;
    readonly conflictDays: number;
  };
}

const MONTH_LABELS_FR: readonly string[] = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const WEEKDAY_LABELS_FR: readonly string[] = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

export function badgeStateToTone(state: DayBadgeState, needsSelection: boolean): BadgeTone {
  switch (state) {
    case 'EMPTY':
      return 'neutral';
    case 'LOCAL_ONLY':
      return 'info';
    case 'CLOUD_ONLY':
      return 'info';
    case 'SYNCED':
      return 'success';
    case 'MULTI_VERSION':
      return needsSelection ? 'warning' : 'success';
    case 'CONFLICT_META':
      return 'danger';
  }
}

export function badgeStateToCta(state: DayBadgeState, needsSelection: boolean): string {
  switch (state) {
    case 'EMPTY':
      return '+';
    case 'LOCAL_ONLY':
      return 'En attente sync';
    case 'CLOUD_ONLY':
      return 'Télécharger';
    case 'SYNCED':
      return 'OK';
    case 'MULTI_VERSION':
      return needsSelection ? 'Choisir un clip' : 'Versions';
    case 'CONFLICT_META':
      return 'Résoudre';
  }
}

function toDateIso(date: Date): DateIso {
  return assertDateIso(date.toISOString().slice(0, 10));
}

/**
 * Construit la grille mensuelle (semaines commençant le lundi, 35 ou 42 cellules)
 * purement à partir des données de domaine déjà chargées.
 */
export function buildMonthCalendarViewModel(
  year: number,
  month: number,
  todayIso: DateIso,
  days: readonly DayRecord[],
  clips: readonly ClipRecord[],
): MonthCalendarViewModel {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Mois invalide : ${String(month)} (attendu 1..12).`);
  }

  const dayByDate = new Map<DateIso, DayRecord>();
  for (const day of days) {
    dayByDate.set(day.dateIso, day);
  }

  const clipsByDate = new Map<DateIso, ClipRecord[]>();
  for (const clip of clips) {
    const bucket = clipsByDate.get(clip.dateIso);
    if (bucket !== undefined) {
      bucket.push(clip);
    } else {
      clipsByDate.set(clip.dateIso, [clip]);
    }
  }

  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastOfMonth = new Date(Date.UTC(year, month, 0));
  // Convertit dimanche=0..samedi=6 en lundi=0..dimanche=6
  const startOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const totalDaysInMonth = lastOfMonth.getUTCDate();
  const totalCells = Math.ceil((startOffset + totalDaysInMonth) / 7) * 7;

  const gridStart = new Date(Date.UTC(year, month - 1, 1 - startOffset));
  const cells: DayCellViewModel[] = [];

  let filledDays = 0;
  let syncedDays = 0;
  let localOnlyDays = 0;
  let cloudOnlyDays = 0;
  let multiVersionDays = 0;
  let unresolvedDays = 0;
  let conflictDays = 0;

  for (let i = 0; i < totalCells; i += 1) {
    const cursor = new Date(gridStart.getTime());
    cursor.setUTCDate(gridStart.getUTCDate() + i);
    const dateIso = toDateIso(cursor);
    const isCurrentMonth = cursor.getUTCFullYear() === year && cursor.getUTCMonth() === month - 1;
    const resolution = resolveDayState(
      dateIso,
      dayByDate.get(dateIso) ?? null,
      clipsByDate.get(dateIso) ?? [],
    );

    if (isCurrentMonth) {
      if (resolution.state !== 'EMPTY') {
        filledDays += 1;
      }
      if (resolution.state === 'SYNCED') {
        syncedDays += 1;
      } else if (resolution.state === 'LOCAL_ONLY') {
        localOnlyDays += 1;
      } else if (resolution.state === 'CLOUD_ONLY') {
        cloudOnlyDays += 1;
      } else if (resolution.state === 'MULTI_VERSION') {
        multiVersionDays += 1;
        if (resolution.needsSelection) {
          unresolvedDays += 1;
        }
      } else if (resolution.state === 'CONFLICT_META') {
        conflictDays += 1;
        if (resolution.needsSelection) {
          unresolvedDays += 1;
        }
      }
    }

    const active = clipsByDate.get(dateIso)?.find((clip) => clip.id === resolution.activeClipId);
    cells.push({
      previewUri: active?.isLocal ? active.localUri : null,
      dateIso,
      dayNumber: cursor.getUTCDate(),
      isCurrentMonth,
      isToday: dateIso === todayIso,
      badgeState: resolution.state,
      badgeLabel: resolution.badgeLabel,
      badgeTone: badgeStateToTone(resolution.state, resolution.needsSelection),
      needsSelection: resolution.needsSelection,
      clipCount: resolution.clipCount,
      localCount: resolution.localCount,
      remoteCount: resolution.remoteCount,
      canDownloadFromCloud: resolution.canDownloadFromCloud,
      hasMetaConflict: resolution.hasMetaConflict,
      activeClipId: resolution.activeClipId,
      ctaLabel: badgeStateToCta(resolution.state, resolution.needsSelection),
    });
  }

  const monthName = MONTH_LABELS_FR[month - 1] ?? String(month);

  return {
    year,
    month,
    monthLabel: `${monthName} ${year}`,
    weekdayLabels: WEEKDAY_LABELS_FR,
    cells,
    stats: {
      filledDays,
      syncedDays,
      localOnlyDays,
      cloudOnlyDays,
      multiVersionDays,
      unresolvedDays,
      conflictDays,
    },
  };
}

export function shiftYearMonth(
  year: number,
  month: number,
  deltaMonths: number,
): { readonly year: number; readonly month: number } {
  const index = year * 12 + (month - 1) + deltaMonths;
  return {
    year: Math.floor(index / 12),
    month: (((index % 12) + 12) % 12) + 1,
  };
}
