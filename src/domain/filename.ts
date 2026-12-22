import { DomainError, type DateIso } from './models.ts';

/**
 * Regex canonique de la spécification :
 * - `YYYY-MM-DD.mp4` (version 1)
 * - `YYYY-MM-DD_v2.mp4`, `YYYY-MM-DD_v3.mp4`, ..., `YYYY-MM-DD_v10.mp4`
 */
export const CLIP_FILENAME_REGEX = /^(\d{4}-\d{2}-\d{2})(?:_v(\d+))?\.mp4$/;

const DATE_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ParsedClipFilename {
  readonly dateIso: DateIso;
  readonly versionNum: number;
  readonly rawFilename: string;
  readonly canonicalFilename: string;
  readonly isCanonical: boolean;
  readonly isLegacyExplicitV1: boolean;
  readonly hasLeadingZeroVersion: boolean;
}

export interface ParseClipFilenameOptions {
  /**
   * Si `false` (défaut), rejette `_v1` explicite et les zéros initiaux (`_v02`).
   * Si `true`, les accepte lors d'un scan d'import existant en marquant `isCanonical = false`.
   */
  readonly allowNonCanonicalVersion?: boolean | undefined;
}

export function isValidDateIso(value: string): value is DateIso {
  const match = DATE_ISO_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  if (yearStr === undefined || monthStr === undefined || dayStr === undefined) {
    return false;
  }

  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

export function assertDateIso(value: string): DateIso {
  if (!isValidDateIso(value)) {
    throw new DomainError(
      'INVALID_DATE_ISO',
      `Date ISO invalide : "${value}" (attendu YYYY-MM-DD calendaire valide).`,
    );
  }
  return value;
}

export function formatClipFilename(dateIso: DateIso, versionNum: number): string {
  assertDateIso(dateIso);
  if (!Number.isInteger(versionNum) || versionNum < 1) {
    throw new DomainError(
      'INVALID_VERSION',
      `Numéro de version invalide : ${String(versionNum)} (entier >= 1 attendu).`,
    );
  }
  return versionNum === 1 ? `${dateIso}.mp4` : `${dateIso}_v${versionNum}.mp4`;
}

export function parseClipFilename(
  filename: string,
  options: ParseClipFilenameOptions = {},
): ParsedClipFilename | null {
  if (filename.includes('/') || filename.includes('\\')) {
    return null;
  }

  const match = CLIP_FILENAME_REGEX.exec(filename);
  if (!match) {
    return null;
  }

  const datePart = match[1];
  const versionPart = match[2];
  if (datePart === undefined || !isValidDateIso(datePart)) {
    return null;
  }

  if (versionPart === undefined) {
    return {
      dateIso: datePart,
      versionNum: 1,
      rawFilename: filename,
      canonicalFilename: `${datePart}.mp4`,
      isCanonical: true,
      isLegacyExplicitV1: false,
      hasLeadingZeroVersion: false,
    };
  }

  const hasLeadingZeroVersion = versionPart.length > 1 && versionPart.startsWith('0');
  const parsedVersion = Number(versionPart);
  if (!Number.isSafeInteger(parsedVersion) || parsedVersion < 1) {
    return null;
  }

  const isLegacyExplicitV1 = parsedVersion === 1;
  const isCanonical = !isLegacyExplicitV1 && !hasLeadingZeroVersion;

  if (!isCanonical && !options.allowNonCanonicalVersion) {
    return null;
  }

  return {
    dateIso: datePart,
    versionNum: parsedVersion,
    rawFilename: filename,
    canonicalFilename: formatClipFilename(datePart, parsedVersion),
    isCanonical,
    isLegacyExplicitV1,
    hasLeadingZeroVersion,
  };
}

export function formatCompilationFilename(startDate: DateIso, endDate: DateIso): string {
  assertDateIso(startDate);
  assertDateIso(endDate);
  if (startDate > endDate) {
    throw new DomainError(
      'INVALID_DATE_RANGE',
      `Plage de dates invalide : ${startDate} > ${endDate}.`,
    );
  }
  return `compilation_${startDate}_to_${endDate}.mp4`;
}
