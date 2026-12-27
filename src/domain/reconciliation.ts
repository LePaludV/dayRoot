import { formatClipFilename, parseClipFilename } from './filename.ts';
import type {
  ClipRecord,
  CloudProviderId,
  DateIso,
  DayRecord,
  LocalClipFileEntry,
  RemoteClipFile,
} from './models.ts';
import type { IdGenerator } from './ports.ts';

export type ReconciliationInput = {
  readonly existingDays: readonly DayRecord[];
  readonly existingClips: readonly ClipRecord[];
  readonly localFiles: readonly LocalClipFileEntry[];
  readonly now: number;
  readonly idGenerator: IdGenerator;
} & (
  | { readonly remoteProvider: CloudProviderId; readonly remoteFiles: readonly RemoteClipFile[] }
  | { readonly remoteProvider: null; readonly remoteFiles: readonly [] }
);

export interface ReconciliationOutput {
  readonly days: readonly DayRecord[];
  readonly clips: readonly ClipRecord[];
  readonly ignoredLocalFilenames: readonly string[];
  readonly ignoredRemoteFilenames: readonly string[];
}

function slotKey(dateIso: DateIso, versionNum: number): string {
  return `${dateIso}#${versionNum}`;
}

function detectConflict(
  localSha256: string | null,
  localSizeBytes: number | null,
  remoteSha256: string | null,
  remoteSizeBytes: number | null,
): boolean {
  if (localSha256 !== null && remoteSha256 !== null) {
    return localSha256 !== remoteSha256;
  }
  if (localSizeBytes !== null && remoteSizeBytes !== null) {
    return localSizeBytes !== remoteSizeBytes;
  }
  return false;
}

/**
 * Réconciliation pure et idempotente entre l'index SQLite existant,
 * le scan du dossier local et le scan d'un fournisseur cloud.
 *
 * Invariants :
 * - Ne télécharge jamais automatiquement les clips `CLOUD_ONLY`.
 * - Ne supprime jamais de clip ni de version `_vN`.
 * - Marque `days.needs_selection = true` dès qu'une date comporte >= 2 clips
 *   et qu'aucun clip actif n'est explicitement validé pour cet ensemble.
 */
export function reconcileStorageIndex(input: ReconciliationInput): ReconciliationOutput {
  const existingDayByDate = new Map<DateIso, DayRecord>();
  for (const day of input.existingDays) {
    existingDayByDate.set(day.dateIso, day);
  }

  const existingCountByDate = new Map<DateIso, number>();
  const clipsBySlot = new Map<string, ClipRecord>();
  for (const clip of input.existingClips) {
    clipsBySlot.set(slotKey(clip.dateIso, clip.versionNum), clip);
    existingCountByDate.set(clip.dateIso, (existingCountByDate.get(clip.dateIso) ?? 0) + 1);
  }

  const ignoredLocalFilenames: string[] = [];
  const ignoredRemoteFilenames: string[] = [];
  const seenLocalSlots = new Set<string>();
  const seenRemoteSlots = new Set<string>();

  for (const localFile of input.localFiles) {
    const parsed = parseClipFilename(localFile.name, { allowNonCanonicalVersion: true });
    if (parsed === null) {
      ignoredLocalFilenames.push(localFile.name);
      continue;
    }

    const key = slotKey(parsed.dateIso, parsed.versionNum);
    seenLocalSlots.add(key);

    const existing = clipsBySlot.get(key);
    if (existing !== undefined) {
      const metaConflict = existing.isRemote
        ? detectConflict(
            localFile.sha256 ?? existing.sha256,
            localFile.sizeBytes,
            existing.remoteSha256,
            existing.remoteSizeBytes,
          )
        : false;

      clipsBySlot.set(key, {
        ...existing,
        filename: localFile.name,
        durationMs: localFile.durationMs > 0 ? localFile.durationMs : existing.durationMs,
        sha256: localFile.sha256 ?? existing.sha256,
        sizeBytes: localFile.sizeBytes,
        localUri: localFile.uri,
        isLocal: true,
        metaConflict,
        updatedAt: input.now,
      });
    } else {
      clipsBySlot.set(key, {
        id: input.idGenerator.nextId(),
        dateIso: parsed.dateIso,
        versionNum: parsed.versionNum,
        filename: localFile.name,
        sourceType: 'video',
        durationMs: localFile.durationMs > 0 ? localFile.durationMs : 1000,
        sha256: localFile.sha256,
        remoteSha256: null,
        sizeBytes: localFile.sizeBytes,
        remoteSizeBytes: null,
        localUri: localFile.uri,
        isLocal: true,
        remoteProvider: null,
        remoteFileId: null,
        remotePath: null,
        remoteEtag: null,
        isRemote: false,
        metaConflict: false,
        createdAt: input.now,
        updatedAt: input.now,
      });
    }
  }

  for (const remoteFile of input.remoteFiles) {
    const parsed = parseClipFilename(remoteFile.name, { allowNonCanonicalVersion: true });
    if (parsed === null) {
      ignoredRemoteFilenames.push(remoteFile.name);
      continue;
    }

    const key = slotKey(parsed.dateIso, parsed.versionNum);
    seenRemoteSlots.add(key);

    const existing = clipsBySlot.get(key);
    const remoteSha256 = remoteFile.sha256 ?? null;
    if (existing !== undefined) {
      const metaConflict = existing.isLocal
        ? detectConflict(
            existing.sha256,
            existing.sizeBytes,
            remoteSha256 ?? existing.remoteSha256,
            remoteFile.sizeBytes,
          )
        : false;

      clipsBySlot.set(key, {
        ...existing,
        remoteProvider: input.remoteProvider,
        remoteFileId: remoteFile.fileId,
        remotePath: remoteFile.path ?? existing.remotePath,
        remoteEtag: remoteFile.etag ?? existing.remoteEtag,
        remoteSha256: remoteSha256 ?? existing.remoteSha256,
        remoteSizeBytes: remoteFile.sizeBytes,
        isRemote: true,
        metaConflict,
        updatedAt: input.now,
      });
    } else {
      clipsBySlot.set(key, {
        id: input.idGenerator.nextId(),
        dateIso: parsed.dateIso,
        versionNum: parsed.versionNum,
        filename: formatClipFilename(parsed.dateIso, parsed.versionNum),
        sourceType: 'video',
        durationMs: 1000,
        sha256: null,
        remoteSha256,
        sizeBytes: null,
        remoteSizeBytes: remoteFile.sizeBytes,
        localUri: null,
        isLocal: false,
        remoteProvider: input.remoteProvider,
        remoteFileId: remoteFile.fileId,
        remotePath: remoteFile.path ?? null,
        remoteEtag: remoteFile.etag ?? null,
        isRemote: true,
        metaConflict: false,
        createdAt: input.now,
        updatedAt: input.now,
      });
    }
  }

  // Met à jour la présence locale / distante si un fichier a disparu d'une source
  // sans jamais supprimer la ligne d'index.
  for (const [key, clip] of clipsBySlot.entries()) {
    const isLocalNow = seenLocalSlots.has(key);
    const isRemoteNow =
      input.remoteProvider !== null && (clip.remoteProvider === input.remoteProvider || clip.remoteProvider === null)
        ? seenRemoteSlots.has(key)
        : clip.isRemote;

    if (isLocalNow !== clip.isLocal || isRemoteNow !== clip.isRemote) {
      const metaConflict =
        isLocalNow && isRemoteNow
          ? detectConflict(clip.sha256, clip.sizeBytes, clip.remoteSha256, clip.remoteSizeBytes)
          : false;
      clipsBySlot.set(key, {
        ...clip,
        isLocal: isLocalNow,
        localUri: isLocalNow ? clip.localUri : null,
        isRemote: isRemoteNow,
        metaConflict,
        updatedAt: input.now,
      });
    }
  }

  const mergedClips = [...clipsBySlot.values()].sort((a, b) => {
    if (a.dateIso !== b.dateIso) {
      return a.dateIso < b.dateIso ? -1 : 1;
    }
    return a.versionNum - b.versionNum;
  });

  const clipsByDate = new Map<DateIso, ClipRecord[]>();
  for (const clip of mergedClips) {
    const bucket = clipsByDate.get(clip.dateIso);
    if (bucket !== undefined) {
      bucket.push(clip);
    } else {
      clipsByDate.set(clip.dateIso, [clip]);
    }
  }

  const days: DayRecord[] = [];
  for (const [dateIso, dateClips] of clipsByDate.entries()) {
    const existingDay = existingDayByDate.get(dateIso);
    const previousCount = existingCountByDate.get(dateIso) ?? 0;
    const hasNewClipVersion = dateClips.length > previousCount;

    const selectedStillValid =
      existingDay?.selectedClipId !== null &&
      existingDay?.selectedClipId !== undefined &&
      dateClips.some((clip) => clip.id === existingDay.selectedClipId);

    if (dateClips.length === 1) {
      const onlyClip = dateClips[0];
      days.push({
        dateIso,
        selectedClipId: onlyClip?.id ?? null,
        needsSelection: false,
        selectionConfirmedAt: existingDay?.selectionConfirmedAt ?? null,
        updatedAt: input.now,
      });
    } else {
      const needsSelection =
        !selectedStillValid ||
        hasNewClipVersion ||
        (existingDay?.needsSelection ?? true) ||
        existingDay?.selectionConfirmedAt === null;

      days.push({
        dateIso,
        selectedClipId: selectedStillValid ? (existingDay?.selectedClipId ?? null) : null,
        needsSelection,
        selectionConfirmedAt: needsSelection ? null : (existingDay?.selectionConfirmedAt ?? null),
        updatedAt: input.now,
      });
    }
  }

  days.sort((a, b) => (a.dateIso < b.dateIso ? -1 : 1));

  return {
    days,
    clips: mergedClips,
    ignoredLocalFilenames,
    ignoredRemoteFilenames,
  };
}
