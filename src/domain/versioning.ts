import { formatClipFilename, parseClipFilename } from './filename.ts';
import { DomainError, type DateIso } from './models.ts';

/**
 * Calcule le prochain numéro de version sans perte :
 * - aucun clip existant -> 1
 * - sinon max(versions existantes) + 1 (ne réutilise jamais un trou inférieur).
 */
export function computeNextVersion(existingVersions: readonly number[]): number {
  if (existingVersions.length === 0) {
    return 1;
  }

  let maxVersion = 0;
  for (const version of existingVersions) {
    if (!Number.isInteger(version) || version < 1) {
      throw new DomainError(
        'INVALID_VERSION',
        `Version existante invalide : ${String(version)} (entier >= 1 attendu).`,
      );
    }
    if (version > maxVersion) {
      maxVersion = version;
    }
  }
  return maxVersion + 1;
}

export interface AllocatedClipName {
  readonly versionNum: number;
  readonly filename: string;
}

/**
 * Alloue un nom de fichier canonique unique pour une date donnée en tenant compte
 * de tous les fichiers connus (locaux et distants) afin d'éviter toute collision.
 */
export function allocateNextClipFilename(
  dateIso: DateIso,
  existingFilenames: readonly string[],
): AllocatedClipName {
  const existingVersions: number[] = [];

  for (const filename of existingFilenames) {
    const parsed = parseClipFilename(filename, { allowNonCanonicalVersion: true });
    if (parsed !== null && parsed.dateIso === dateIso) {
      existingVersions.push(parsed.versionNum);
    }
  }

  const versionNum = computeNextVersion(existingVersions);
  return {
    versionNum,
    filename: formatClipFilename(dateIso, versionNum),
  };
}
