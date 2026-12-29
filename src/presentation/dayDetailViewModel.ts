import { hasClipMetaConflict, resolveDayState } from '../domain/dayState.ts';
import type {
  ClipRecord,
  CloudProviderId,
  DateIso,
  DayBadgeState,
  DayRecord,
  SourceType,
} from '../domain/models.ts';
import { badgeStateToTone, type BadgeTone } from './calendarViewModel.ts';

export interface ClipVersionItemViewModel {
  readonly id: string;
  readonly versionNum: number;
  readonly versionLabel: string;
  readonly filename: string;
  readonly sourceType: SourceType;
  readonly durationMs: number;
  readonly sizeBytes: number | null;
  readonly previewUri: string | null;
  readonly isLocal: boolean;
  readonly isRemote: boolean;
  readonly remoteProvider: CloudProviderId | null;
  readonly isActive: boolean;
  readonly hasMetaConflict: boolean;
  readonly canSelectAsActive: boolean;
  readonly canDownloadFromCloud: boolean;
  readonly canDelete: boolean;
  readonly locationLabel: string;
}

export interface DayDetailViewModel {
  readonly dateIso: DateIso;
  readonly badgeState: DayBadgeState;
  readonly badgeLabel: string;
  readonly badgeTone: BadgeTone;
  readonly needsSelection: boolean;
  readonly headerMessage: string;
  readonly versions: readonly ClipVersionItemViewModel[];
  readonly canAddVersion: boolean;
}

function formatLocationLabel(clip: ClipRecord): string {
  if (clip.isLocal && clip.isRemote) {
    return clip.remoteProvider !== null
      ? `Local + ${clip.remoteProvider === 'kdrive' ? 'kDrive' : 'Google Drive'}`
      : 'Local + Cloud';
  }
  if (clip.isLocal) {
    return 'Local uniquement';
  }
  if (clip.isRemote) {
    return clip.remoteProvider === 'gdrive' ? 'Cloud (Google Drive)' : 'Cloud (kDrive)';
  }
  return 'Inconnu';
}

export function buildDayDetailViewModel(
  dateIso: DateIso,
  day: DayRecord | null,
  clips: readonly ClipRecord[],
): DayDetailViewModel {
  const resolution = resolveDayState(dateIso, day, clips);
  const sortedClips = [...clips]
    .filter((clip) => clip.dateIso === dateIso && (clip.isLocal || clip.isRemote))
    .sort((a, b) => a.versionNum - b.versionNum);

  let headerMessage = 'Aucun clip enregistré pour cette journée.';
  if (resolution.state === 'CONFLICT_META') {
    headerMessage =
      'Conflit détecté entre les métadonnées locales et cloud. Vérifie avant d’exporter.';
  } else if (resolution.state === 'MULTI_VERSION' && resolution.needsSelection) {
    headerMessage = `${resolution.clipCount} versions disponibles — sélectionne le clip actif.`;
  } else if (resolution.state === 'MULTI_VERSION') {
    headerMessage = `${resolution.clipCount} versions disponibles (clip actif confirmé).`;
  } else if (resolution.state === 'CLOUD_ONLY') {
    headerMessage = 'Présent uniquement sur le cloud. Télécharge-le pour l’inclure localement.';
  } else if (resolution.state === 'LOCAL_ONLY') {
    headerMessage = 'Sauvegardé en local, en attente de synchronisation cloud.';
  } else if (resolution.state === 'SYNCED') {
    headerMessage = 'Clip local synchronisé avec le cloud.';
  }

  const versions: ClipVersionItemViewModel[] = sortedClips.map((clip) => {
    const isActive = resolution.activeClipId === clip.id;
    const conflict = hasClipMetaConflict(clip);
    return {
      id: clip.id,
      versionNum: clip.versionNum,
      versionLabel: clip.versionNum === 1 ? 'v1 (principale)' : `v${clip.versionNum}`,
      filename: clip.filename,
      sourceType: clip.sourceType,
      durationMs: clip.durationMs,
      sizeBytes: clip.sizeBytes ?? clip.remoteSizeBytes,
      previewUri: clip.isLocal ? clip.localUri : null,
      isLocal: clip.isLocal,
      isRemote: clip.isRemote,
      remoteProvider: clip.remoteProvider,
      isActive,
      hasMetaConflict: conflict,
      canSelectAsActive: sortedClips.length >= 2 && !isActive,
      canDownloadFromCloud: !clip.isLocal && clip.isRemote,
      canDelete: true,
      locationLabel: formatLocationLabel(clip),
    };
  });

  return {
    dateIso,
    badgeState: resolution.state,
    badgeLabel: resolution.badgeLabel,
    badgeTone: badgeStateToTone(resolution.state, resolution.needsSelection),
    needsSelection: resolution.needsSelection,
    headerMessage,
    versions,
    canAddVersion: true,
  };
}
