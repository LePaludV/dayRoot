import type { CompilationPreflightResult } from '../domain/dayState.ts';
import type { DateIso } from '../domain/models.ts';

export interface CompilationPreflightViewModel {
  readonly startDate: DateIso;
  readonly endDate: DateIso;
  readonly readyLocalCount: number;
  readonly missingCount: number;
  readonly cloudOnlyDates: readonly DateIso[];
  readonly unresolvedMultiVersionDates: readonly DateIso[];
  readonly conflictDates: readonly DateIso[];
  readonly canExportDirectly: boolean;
  readonly canExcludeCloudAndExport: boolean;
  readonly summaryMessage: string;
}

export function buildCompilationPreflightViewModel(
  preflight: CompilationPreflightResult,
): CompilationPreflightViewModel {
  const readyLocalCount = preflight.readyLocalClips.length;
  const missingCount = preflight.missingDates.length;
  const hasBlockers =
    preflight.unresolvedMultiVersionDates.length > 0 || preflight.conflictDates.length > 0;
  const canExcludeCloudAndExport = readyLocalCount > 0 && !hasBlockers;

  let summaryMessage = `${readyLocalCount} clip(s) local/locaux prêt(s) à compiler.`;
  if (hasBlockers) {
    summaryMessage =
      'Résous d’abord les journées multi-versions et conflits avant de lancer l’export.';
  } else if (preflight.cloudOnlyDates.length > 0) {
    summaryMessage = `${preflight.cloudOnlyDates.length} jour(s) uniquement sur le cloud : télécharge-les ou exclus-les de la compilation.`;
  } else if (readyLocalCount === 0) {
    summaryMessage = 'Aucun clip local sur la plage sélectionnée.';
  }

  return {
    startDate: preflight.startDate,
    endDate: preflight.endDate,
    readyLocalCount,
    missingCount,
    cloudOnlyDates: preflight.cloudOnlyDates,
    unresolvedMultiVersionDates: preflight.unresolvedMultiVersionDates,
    conflictDates: preflight.conflictDates,
    canExportDirectly: preflight.canExportWithoutIntervention && readyLocalCount > 0,
    canExcludeCloudAndExport,
    summaryMessage,
  };
}
