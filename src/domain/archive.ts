import { Zip, ZipPassThrough, Unzip, strToU8, strFromU8 } from 'fflate';
import { parseClipFilename } from './filename.ts';
import type { ClipRecord, DayRecord, SourceType } from './models.ts';
import type { OrientationMode } from './mediaProfile.ts';
import { allocateNextClipFilename } from './versioning.ts';

export type Preferences = {
  orientation: OrientationMode;
  theme: 'system' | 'light' | 'dark';
  reminder: string | null;
};
export type Entry = {
  name: string;
  sha256: string;
  size: number;
  active: boolean;
  source: SourceType;
};
export type Manifest = {
  format: 'DayRoot-1';
  preferences: Preferences;
  clips: Entry[];
  remoteOnly: number;
};
const MAX_SIZE = 4_000_000_000;
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Archive Day Root invalide, incomplète ou incompatible.');
}
function validate(m: Manifest) {
  check(m?.format === 'DayRoot-1' && Array.isArray(m.clips) && m.clips.length <= 30000);
  check(Number.isSafeInteger(m.remoteOnly) && m.remoteOnly >= 0);
  const p = m.preferences;
  check(
    p &&
      ['portrait', 'landscape'].includes(p.orientation) &&
      ['system', 'light', 'dark'].includes(p.theme) &&
      (p.reminder === null ||
        (typeof p.reminder === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.reminder))),
  );
  const names = new Set<string>(),
    selected = new Set<string>();
  let bytes = 0;
  for (const entry of m.clips) {
    check(entry && typeof entry.name === 'string');
    const parsed = parseClipFilename(entry.name, { allowNonCanonicalVersion: true });
    check(
      parsed &&
        !names.has(parsed.canonicalFilename) &&
        typeof entry.active === 'boolean' &&
        ['video', 'photo'].includes(entry.source),
    );
    check(
      typeof entry.sha256 === 'string' &&
        /^[a-f0-9]{64}$/i.test(entry.sha256) &&
        Number.isSafeInteger(entry.size) &&
        entry.size > 0 &&
        entry.size <= 128 * 1024 * 1024,
    );
    if (entry.active) {
      check(!selected.has(parsed.dateIso));
      selected.add(parsed.dateIso);
    }
    names.add(parsed.canonicalFilename);
    bytes += entry.size;
  }
  if (bytes > MAX_SIZE) throw new Error('Les vidéos dépassent la limite de 4 Go par archive.');
  return m;
}

export function manifest(
  clips: readonly ClipRecord[],
  days: readonly DayRecord[],
  preferences: Preferences,
): Manifest {
  const active = new Set(days.filter((d) => !d.needsSelection).map((d) => d.selectedClipId));
  return validate({
    format: 'DayRoot-1',
    preferences,
    remoteOnly: clips.filter((c) => !c.isLocal && c.isRemote).length,
    clips: clips
      .filter((c) => c.isLocal)
      .map((c) => ({
        name: c.filename,
        sha256: c.sha256 ?? '',
        size: c.sizeBytes ?? 0,
        active: active.has(c.id),
        source: c.sourceType,
      })),
  });
}

// Les MP4 sont déjà compressés. Un seul clip transite en mémoire à la fois.
export async function writeArchive(
  m: Manifest,
  read: (entry: Entry) => Promise<Uint8Array>,
  write: (part: Uint8Array) => void,
) {
  validate(m);
  const zip = new Zip((err, bytes) => {
    if (err) throw err;
    write(bytes);
  });
  function add(name: string, data: Uint8Array) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  add('journal.json', strToU8(JSON.stringify(m)));
  for (const entry of m.clips) {
    const data = await read(entry);
    check(data.length === entry.size);
    add(entry.name, data);
  }
  zip.end();
}

export async function readArchive(
  chunks: AsyncIterable<Uint8Array>,
  stage: (entry: Entry, data: Uint8Array) => Promise<void>,
) {
  let manifest: Manifest | undefined;
  let count = 0,
    finished = 0,
    total = 0;
  const ready: { entry: Entry; data: Uint8Array }[] = [];
  let tail = new Uint8Array(0);
  const unzip = new Unzip((file) => {
    check(file.compression === 0);
    const entry = manifest?.clips[count - 1];
    check(count === 0 ? file.name === 'journal.json' : entry && file.name === entry.name);
    count++;
    let length = 0;
    const parts: Uint8Array[] = [];
    file.ondata = (error, data, last) => {
      if (error) throw error;
      length += data.length;
      check(length <= (entry?.size ?? 8_000_000));
      parts.push(data);
      if (!last) return;
      const bytes = new Uint8Array(length);
      let i = 0;
      for (const part of parts) {
        bytes.set(part, i);
        i += part.length;
      }
      if (!entry) manifest = validate(JSON.parse(strFromU8(bytes)));
      else {
        check(length === entry.size);
        ready.push({ entry, data: bytes });
      }
      finished++;
    };
    file.start();
  });
  for await (const chunk of chunks) {
    total += chunk.length;
    check(total < MAX_SIZE + 16000000);
    const end = new Uint8Array(tail.length + Math.min(22, chunk.length));
    end.set(tail);
    end.set(chunk.subarray(-22), tail.length);
    tail = end.slice(-22);
    unzip.push(chunk);
    for (const item of ready.splice(0)) await stage(item.entry, item.data);
  }
  unzip.push(new Uint8Array(), true);
  const footer = new DataView(tail.buffer);
  check(
    manifest &&
      tail.length === 22 &&
      footer.getUint32(0, true) === 0x06054b50 &&
      footer.getUint16(10, true) === count &&
      count === finished &&
      count === 1 + manifest.clips.length,
  );
  return manifest;
}

export function restorePlan(entries: Entry[], existing: readonly ClipRecord[]) {
  const names = [...existing.map((c) => c.filename), ...entries.map((e) => e.name)];
  const byDay = new Map<string, ClipRecord[]>();
  for (const clip of existing) {
    const day = byDay.get(clip.dateIso) ?? [];
    day.push(clip);
    byDay.set(clip.dateIso, day);
  }
  // Réserver les versions de l’archive avant de chercher les copies déjà renommées.
  const reserved = new Set(
    entries.map(
      (e) => parseClipFilename(e.name, { allowNonCanonicalVersion: true })?.canonicalFilename,
    ),
  );
  const used = new Set<ClipRecord>();
  return entries.map((entry) => {
    const parsed = parseClipFilename(entry.name, { allowNonCanonicalVersion: true });
    check(parsed);
    const sameDay = byDay.get(parsed.dateIso) ?? [];
    const slot = sameDay.find((c) => c.versionNum === parsed.versionNum);
    if (slot?.isLocal && slot.sha256 === entry.sha256)
      return { entry, name: slot.filename, skip: true };
    if (!slot || (!slot.isLocal && (!slot.isRemote || slot.remoteSha256 === entry.sha256)))
      return { entry, name: entry.name, skip: false };
    const copy = sameDay.find(
      (c) =>
        c.isLocal &&
        c.sha256 === entry.sha256 &&
        !used.has(c) &&
        !reserved.has(
          parseClipFilename(c.filename, { allowNonCanonicalVersion: true })?.canonicalFilename,
        ),
    );
    if (copy) {
      used.add(copy);
      return { entry, name: copy.filename, skip: true };
    }
    const name = allocateNextClipFilename(parsed.dateIso, names).filename;
    names.push(name);
    return { entry, name, skip: false };
  });
}
