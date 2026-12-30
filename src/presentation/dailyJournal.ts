import type { DateIso } from '../domain/models.ts';

export function dailyStats(dates: readonly DateIso[], today: DateIso) {
  const past = [...new Set(dates.filter((d) => d <= today))].sort();
  let best = 0,
    run = 0,
    previous = -Infinity;
  for (const day of past) {
    const n = Date.parse(day) / 86400000;
    run = n === previous + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = n;
  }
  return {
    total: past.length,
    best,
    current: Date.parse(today) / 86400000 - previous <= 1 ? run : 0,
  };
}

export function reminderMinute(value: string | null) {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return -1;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function friendlyError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/ENOSPC|disk is full|no space left/i.test(message))
    return 'Espace insuffisant. Libère de la place dans les réglages puis réessaie.';
  if (/permission denied|EACCES|security-scoped|SecurityException/i.test(message))
    return 'Accès au dossier perdu. Sélectionne à nouveau ton dossier dans les réglages.';
  if (/network request failed|timeout|timed out/i.test(message))
    return 'Connexion interrompue. Vérifie le réseau puis réessaie.';
  if (/codec|muxer|transformer|video format/i.test(message))
    return 'Impossible de traiter cette vidéo. Essaie un autre extrait ou un fichier MP4 compatible.';
  return error instanceof Error ? message : 'Opération impossible. Réessaie dans un instant.';
}
