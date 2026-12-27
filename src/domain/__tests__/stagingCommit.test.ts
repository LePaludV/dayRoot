import { beforeEach, describe, expect, it } from 'bun:test';

import { BunSqlDriver } from '../../infra/db/bunSqlDriver.ts';
import { runMigrations } from '../../infra/db/migrations.ts';
import { SqliteIndexRepo } from '../../infra/db/sqliteIndexRepo.ts';
import { InMemoryStorageAdapter } from '../../infra/storage/storageAdapter.ts';
import { assertDateIso } from '../filename.ts';
import type { ClipMediaMetadata } from '../models.ts';
import { commitStagedClip, deleteClipWithConfirmation } from '../stagingCommit.ts';

function makeMeta(overrides: Partial<ClipMediaMetadata> = {}): ClipMediaMetadata {
  return {
    sha256: overrides.sha256 ?? 'abc123sha',
    sizeBytes: overrides.sizeBytes ?? 512_000,
    durationMs: overrides.durationMs ?? 1000,
    width: overrides.width ?? 1080,
    height: overrides.height ?? 1920,
    hasAudio: overrides.hasAudio ?? true,
  };
}

describe('staging -> verify -> atomic commit', () => {
  let driver: BunSqlDriver;
  let repo: SqliteIndexRepo;
  let storage: InMemoryStorageAdapter;
  let counter = 0;

  beforeEach(async () => {
    counter = 0;
    driver = new BunSqlDriver(':memory:');
    await runMigrations(driver);
    repo = new SqliteIndexRepo(driver);
    storage = new InMemoryStorageAdapter();
  });

  const deps = () => ({
    storage,
    repo,
    clock: { now: () => 1_700_000_000_000 + counter * 1000 },
    idGenerator: { nextId: () => `id-${++counter}` },
  });

  it('écrit le premier clip en YYYY-MM-DD.mp4 puis le second en _v2 sans écrasement et marque needs_selection', async () => {
    const dateIso = assertDateIso('2026-12-22');

    storage.seedStagingFile('memory://staging/first.mp4', makeMeta({ sha256: 'hash-1' }));
    const first = await commitStagedClip(deps(), {
      dateIso,
      sourceType: 'video',
      stagingUri: 'memory://staging/first.mp4',
      expectedSha256: 'hash-1',
    });

    expect(first.clip.filename).toBe('2026-12-22.mp4');
    expect(first.clip.versionNum).toBe(1);
    expect(first.createdNewVersion).toBe(false);
    expect(storage.hasStagingFile('memory://staging/first.mp4')).toBe(false);

    const dayAfterFirst = await repo.getDay(dateIso);
    expect(dayAfterFirst?.needsSelection).toBe(false);
    expect(dayAfterFirst?.selectedClipId).toBe(first.clip.id);

    storage.seedStagingFile('memory://staging/second.mp4', makeMeta({ sha256: 'hash-2' }));
    const second = await commitStagedClip(deps(), {
      dateIso,
      sourceType: 'photo',
      stagingUri: 'memory://staging/second.mp4',
      expectedSha256: 'hash-2',
    });

    expect(second.clip.filename).toBe('2026-12-22_v2.mp4');
    expect(second.clip.versionNum).toBe(2);
    expect(second.createdNewVersion).toBe(true);
    expect(storage.getRootFile('2026-12-22.mp4')?.metadata.sha256).toBe('hash-1');
    expect(storage.getRootFile('2026-12-22_v2.mp4')?.metadata.sha256).toBe('hash-2');

    const dayAfterSecond = await repo.getDay(dateIso);
    expect(dayAfterSecond?.needsSelection).toBe(true);
  });

  it('accepte la sortie AAC 48 kHz de 1045 ms et refuse celle de 1280 ms mesurée sur Android', async () => {
    const input = {
      dateIso: assertDateIso('2026-12-23'),
      sourceType: 'video' as const,
      stagingUri: 'memory://staging/trim.mp4',
    };
    storage.seedStagingFile(input.stagingUri, makeMeta({ durationMs: 1280 }));
    await expect(commitStagedClip(deps(), input)).rejects.toThrow('Durée du clip hors tolérance');
    expect(await repo.listAllClips()).toHaveLength(0);
    storage.seedStagingFile(input.stagingUri, makeMeta({ durationMs: 1045 }));
    const result = await commitStagedClip(deps(), input);
    expect(result.clip.durationMs).toBe(1045);
    expect(result.clip.versionNum).toBe(1);
  });

  it('refuse le commit et nettoie le staging si la vérification échoue', async () => {
    const dateIso = assertDateIso('2026-12-22');
    storage.seedStagingFile('memory://staging/bad.mp4', makeMeta({ sha256: 'wrong', durationMs: 300 }));

    await expect(
      commitStagedClip(deps(), {
        dateIso,
        sourceType: 'video',
        stagingUri: 'memory://staging/bad.mp4',
        expectedSha256: 'expected',
      }),
    ).rejects.toThrow();

    expect(storage.hasStagingFile('memory://staging/bad.mp4')).toBe(false);
    expect(await repo.listAllClips()).toEqual([]);
  });

  it('exige une confirmation explicite avant toute suppression de fichier ou version', async () => {
    const dateIso = assertDateIso('2026-12-22');
    storage.seedStagingFile('memory://staging/one.mp4', makeMeta({ sha256: 'hash-1' }));
    const created = await commitStagedClip(deps(), {
      dateIso,
      sourceType: 'video',
      stagingUri: 'memory://staging/one.mp4',
    });

    await expect(
      deleteClipWithConfirmation(
        { storage, repo },
        {
          clipId: created.clip.id,
          filename: 'wrong-name.mp4',
          confirmedByUser: true,
          confirmedAt: 123,
        },
      ),
    ).rejects.toThrow();
    expect(storage.getRootFile('2026-12-22.mp4')).not.toBeNull();

    await deleteClipWithConfirmation(
      { storage, repo },
      {
        clipId: created.clip.id,
        filename: created.clip.filename,
        confirmedByUser: true,
        confirmedAt: 456,
      },
    );
    expect(storage.getRootFile('2026-12-22.mp4')).toBeNull();
    expect(await repo.getClipById(created.clip.id)).toBeNull();
  });
});
