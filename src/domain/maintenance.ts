/** Seuls les exports temporaires et les travaux abandonnés du cache privé sont éligibles. */
export function canClearStaging(name: string, modified: number | null, now: number) {
  if (/^compilation_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.mp4$/.test(name)) return true;
  if (!modified || now - modified < 86400000) return false;
  const match = /^(?:\d{4}-\d{2}-\d{2}_([\w-]+)|([\w-]+)_\d{4}-\d{2}-\d{2}(?:_v\d+)?)\.mp4$/.exec(
    name,
  );
  const token = match?.[1] ?? match?.[2] ?? '';
  return /^(?:id-[a-z0-9]+-[a-z0-9]+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.test(token);
}

export function formatSize(bytes: number) {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let n = bytes,
    i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${units[i]}`;
}
