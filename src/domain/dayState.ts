import { assertDateIso } from './filename.ts';
import {
  DomainError,
  type ClipRecord,
  type DateIso,
  type DayBadgeState,
  type DayRecord,
} from './models.ts';

export interface DayResolution {
  readonly dateIso: DateIso;
  readonly state: DayBadgeState;
  readonly badgeLabel: string;
  readonly needsSelection: boolean;
  readonly clipCount: number;
  readonly localCount: number;
  readonly remoteCount: number;
  readonly activeClipId: string | null;
  readonly canDownloadFromCloud: boolean;
  readonly hasMetaConflict: boolean;
}

export function hasClipMetaConflict(clip: ClipRecord): boolean {
  if (clip.metaConflict) {
    return true;
  }
  if (!clip.isLocal || !clip.isRemote) {
    return false;
  }
  if (clip.sha256 !== null && clip.remoteSha256 !== null && clip.sha256 !== clip.remoteSha256) {
    return true;
  }
  if (
    clip.sizeBytes !== null &&
    clip.remoteSizeBytes !== null &&
    clip.sizeBytes !== clip.remoteSizeBytes
  ) {
    return true;
  }
  return false;
}

/**
 * Machine à états pure calculant le badge UI et l'état de sélection d'une journée.
 *
 * Priorité des états :
 * 1. Aucun clip -> EMPTY
 * 2. Conflit de métadonnées/hash sur au moins un clip -> CONFLICT_META
 * 3. Plusieurs clips (>= 2, local et/ou cloud) -> MULTI_VERSION
 * 4. 1 clip local + distant sans conflit -> SYNCED
 * 5. 1 clip uniquement distant -> CLOUD_ONLY
 * 6. 1 clip uniquement local -> LOCAL_ONLY
 */
export function resolveDayState(
  dateIso: DateIso,
  day: DayRecord | null,
  clips: readonly ClipRecord[],
): DayResolution {
  const dayClips = clips.filter((clip) => clip.dateIso === dateIso);
  const clipCount = dayClips.length;

  if (clipCount === 0) {
    return {
      dateIso,
      state: 'EMPTY',
      badgeLabel: 'Vide',
      needsSelection: false,
      clipCount: 0,
      localCount: 0,
      remoteCount: 0,
      activeClipId: null,
      canDownloadFromCloud: false,
      hasMetaConflict: false,
    };
  }

  let localCount = 0;
  let remoteCount = 0;
  let hasConflict = false;
  let hasCloudOnly = false;

  for (const clip of dayClips) {
    if (clip.isLocal) {
      localCount += 1;
    }
    if (clip.isRemote) {
      remoteCount += 1;
    }
    if (!clip.isLocal && clip.isRemote) {
      hasCloudOnly = true;
    }
    if (hasClipMetaConflict(clip)) {
      hasConflict = true;
    }
  }

  const selectedExists =
    day?.selectedClipId !== null &&
    day?.selectedClipId !== undefined &&
    dayClips.some((clip) => clip.id === day.selectedClipId);

  const activeClipId =
    selectedExists && day !== null
      ? day.selectedClipId
      : clipCount === 1
        ? (dayClips[0]?.id ?? null)
        : null;

  const needsSelection =
    clipCount >= 2 && (!selectedExists || (day?.needsSelection ?? true));

  if (hasConflict) {
    return {
      dateIso,
      state: 'CONFLICT_META',
      badgeLabel: 'Conflit',
      needsSelection,
      clipCount,
      localCount,
      remoteCount,
      activeClipId,
      canDownloadFromCloud: hasCloudOnly,
      hasMetaConflict: true,
    };
  }

  if (clipCount >= 2) {
    return {
      dateIso,
      state: 'MULTI_VERSION',
      badgeLabel: `${clipCount} versions`,
      needsSelection,
      clipCount,
      localCount,
      remoteCount,
      activeClipId,
      canDownloadFromCloud: hasCloudOnly,
      hasMetaConflict: false,
    };
  }

  const single = dayClips[0];
  if (single === undefined) {
    throw new DomainError('CLIP_NOT_FOUND', `Incohérence interne pour la date ${dateIso}.`);
  }

  if (single.isLocal && single.isRemote) {
    return {
      dateIso,
      state: 'SYNCED',
      badgeLabel: 'OK',
      needsSelection: false,
      clipCount: 1,
      localCount: 1,
      remoteCount: 1,
      activeClipId: single.id,
      canDownloadFromCloud: false,
      hasMetaConflict: false,
    };
  }

  if (!single.isLocal && single.isRemote) {
    return {
      dateIso,
      state: 'CLOUD_ONLY',
      badgeLabel: 'Cloud',
      needsSelection: false,
      clipCount: 1,
      localCount: 0,
      remoteCount: 1,
      activeClipId: single.id,
      canDownloadFromCloud: true,
      hasMetaConflict: false,
    };
  }

  return {
    dateIso,
    state: 'LOCAL_ONLY',
    badgeLabel: 'Local',
    needsSelection: false,
    clipCount: 1,
    localCount: 1,
    remoteCount: 0,
    activeClipId: single.id,
    canDownloadFromCloud: false,
    hasMetaConflict: false,
  };
}

export interface CompilationPreflightResult {
  readonly startDate: DateIso;
  readonly endDate: DateIso;
  readonly readyLocalClips: readonly ClipRecord[];
  readonly missingDates: readonly DateIso[];
  readonly cloudOnlyDates: readonly DateIso[];
  readonly unresolvedMultiVersionDates: readonly DateIso[];
  readonly conflictDates: readonly DateIso[];
  readonly canExportWithoutIntervention: boolean;
}

function enumerateDatesInclusive(startDate: DateIso, endDate: DateIso): DateIso[] {
  assertDateIso(startDate);
  assertDateIso(endDate);
  if (startDate > endDate) {
    throw new DomainError(
      'INVALID_DATE_RANGE',
      `Plage de compilation invalide : ${startDate} > ${endDate}.`,
    );
  }

  const dates: DateIso[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);

  while (cursor.getTime() <= end.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10) as DateIso);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function buildCompilationPreflight(
  startDate: DateIso,
  endDate: DateIso,
  days: readonly DayRecord[],
  clips: readonly ClipRecord[],
): CompilationPreflightResult {
  const dates = enumerateDatesInclusive(startDate, endDate);
  const dayByDate = new Map<DateIso, DayRecord>();
  for (const day of days) {
    dayByDate.set(day.dateIso, day);
  }

  const clipsByDate = new Map<DateIso, ClipRecord[]>();
  for (const clip of clips) {
    const existing = clipsByDate.get(clip.dateIso);
    if (existing !== undefined) {
      existing.push(clip);
    } else {
      clipsByDate.set(clip.dateIso, [clip]);
    }
  }

  const readyLocalClips: ClipRecord[] = [];
  const missingDates: DateIso[] = [];
  const cloudOnlyDates: DateIso[] = [];
  const unresolvedMultiVersionDates: DateIso[] = [];
  const conflictDates: DateIso[] = [];

  for (const dateIso of dates) {
    const day = dayByDate.get(dateIso) ?? null;
    const dayClips = clipsByDate.get(dateIso) ?? [];
    const resolution = resolveDayState(dateIso, day, dayClips);

    if (resolution.state === 'EMPTY') {
      missingDates.push(dateIso);
      continue;
    }

    if (resolution.state === 'CONFLICT_META') {
      conflictDates.push(dateIso);
      continue;
    }

    if (resolution.state === 'MULTI_VERSION' && resolution.needsSelection) {
      unresolvedMultiVersionDates.push(dateIso);
      continue;
    }

    if (resolution.state === 'CLOUD_ONLY') {
      cloudOnlyDates.push(dateIso);
      continue;
    }

    const activeClip = dayClips.find((clip) => clip.id === resolution.activeClipId);
    if (activeClip !== undefined && activeClip.isLocal) {
      readyLocalClips.push(activeClip);
    } else if (activeClip !== undefined && activeClip.isRemote) {
      cloudOnlyDates.push(dateIso);
    } else {
      missingDates.push(dateIso);
    }
  }

  return {
    startDate,
    endDate,
    readyLocalClips,
    missingDates,
    cloudOnlyDates,
    unresolvedMultiVersionDates,
    conflictDates,
    canExportWithoutIntervention:
      cloudOnlyDates.length === 0 &&
      unresolvedMultiVersionDates.length === 0 &&
      conflictDates.length === 0,
  };
}
