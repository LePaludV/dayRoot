import { expect, it } from 'bun:test';
import { readArchive, writeArchive, restorePlan, type Manifest } from '../archive.ts';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import type { ClipRecord } from '../models.ts';
const m: Manifest = {
  format: 'DayRoot-1',
  preferences: { theme: 'dark', orientation: 'portrait', reminder: '21:30' },
  remoteOnly: 1,
  clips: [1, 2].map((v) => ({
    name: v === 1 ? '2026-12-29.mp4' : '2026-12-29_v2.mp4',
    size: 1000,
    sha256: 'a'.repeat(64),
    active: v === 2,
    source: 'video',
  })),
};
async function encode() {
  const chunks: Uint8Array[] = [];
  await writeArchive(
    m,
    async () => new Uint8Array(1000),
    (b) => chunks.push(b),
  );
  return Buffer.concat(chunks);
}
async function* parts(data: Uint8Array) {
  for (let i = 0; i < data.length; i += 97) yield data.slice(i, i + 97);
}
it('relit un ZIP par blocs et conserve préférences et sélections', async () => {
  const data = await encode();
  expect(Object.keys(unzipSync(data))).toEqual(['journal.json', ...m.clips.map((c) => c.name)]);
  const sizes: number[] = [];
  expect(
    await readArchive(parts(data), async (_, bytes) => {
      sizes.push(bytes.length);
    }),
  ).toEqual(m);
  expect(sizes).toEqual([1000, 1000]);
});
it('refuse une archive tronquée ou un chemin hors dossier', async () => {
  await expect(
    readArchive(parts((await encode()).subarray(0, -15)), async () => {}),
  ).rejects.toThrow();
  const bad = zipSync(
    {
      'journal.json': strToU8(
        JSON.stringify({ ...m, clips: [{ ...m.clips[0], name: '../bad.mp4' }] }),
      ),
    },
    { level: 0 },
  );
  await expect(readArchive(parts(bad), async () => {})).rejects.toThrow();
});
it('préserve les versions en collision et évite les doublons', () => {
  const existing = {
    filename: '2026-12-29.mp4',
    dateIso: '2026-12-29',
    versionNum: 1,
    isLocal: true,
    sha256: 'b'.repeat(64),
  } as ClipRecord;
  expect(restorePlan(m.clips, [existing]).map((c) => c.name)).toEqual([
    '2026-12-29_v3.mp4',
    '2026-12-29_v2.mp4',
  ]);
  const version = (v: number) => ({
    ...existing,
    filename: `2026-12-29_v${v}.mp4`,
    versionNum: v,
    sha256: 'a'.repeat(64),
  });
  const retry = restorePlan(m.clips, [existing, version(2), version(3)]);
  expect(retry.map((c) => c.name)).toEqual([version(3).filename, version(2).filename]);
  expect(retry.every((c) => c.skip)).toBe(true);
  expect(restorePlan(m.clips, [existing, version(2)])[0]?.skip).toBe(false);
  expect(restorePlan(m.clips, [{ ...existing, sha256: 'a'.repeat(64) }])[0]?.skip).toBe(true);
});
