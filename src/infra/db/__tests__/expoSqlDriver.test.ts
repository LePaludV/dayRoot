import { describe, expect, it } from 'bun:test';

import { assertDateIso } from '../../../domain/filename.ts';
import { BunSqlDriver } from '../bunSqlDriver.ts';
import { ExpoSqlDriver, type ExpoSqliteLikeDatabase } from '../expoSqlDriver.ts';
import { runMigrations } from '../migrations.ts';
import type { SqlParam } from '../sqlDriver.ts';
import { SqliteIndexRepo } from '../sqliteIndexRepo.ts';

function createExpoSqliteMock(): { db: ExpoSqliteLikeDatabase; close: () => void } {
  const backing = new BunSqlDriver(':memory:');
  const db: ExpoSqliteLikeDatabase = {
    execAsync: (source: string) => backing.exec(source),
    runAsync: (source: string, params: readonly SqlParam[]) => backing.run(source, params),
    getFirstAsync: <T extends Record<string, SqlParam>>(
      source: string,
      params: readonly SqlParam[],
    ) => backing.get<T>(source, params),
    getAllAsync: async <T extends Record<string, SqlParam>>(
      source: string,
      params: readonly SqlParam[],
    ) => [...(await backing.all<T>(source, params))],
    withExclusiveTransactionAsync: async (task) => {
      await backing.withTransaction(() => task(db));
    },
  };
  return { db, close: () => backing.close() };
}

describe('ExpoSqlDriver', () => {
  it('exécute les migrations v1+v2 et le repo complet via le contrat expo-sqlite', async () => {
    const mock = createExpoSqliteMock();
    try {
      const driver = new ExpoSqlDriver(mock.db);
      const migrationResult = await runMigrations(driver);
      expect(migrationResult.appliedVersions).toEqual([1, 2]);
      expect(migrationResult.currentVersion).toBe(2);

      const repo = new SqliteIndexRepo(driver);
      const settings = await repo.updateOrientation('landscape', 1000);
      expect(settings.orientationMode).toBe('landscape');
      expect(settings.targetWidth).toBe(1920);
      expect(settings.targetHeight).toBe(1080);

      const dateIso = assertDateIso('2026-12-22');
      await repo.upsertDay({
        dateIso,
        selectedClipId: 'clip-1',
        needsSelection: false,
        selectionConfirmedAt: null,
        updatedAt: 1000,
      });
      expect((await repo.getDay(dateIso))?.dateIso).toBe(dateIso);
    } finally {
      mock.close();
    }
  });
});

it('utilise la connexion exclusive pour les migrations et annule une opération en échec', async () => {
  const mock = createExpoSqliteMock();
  try {
    const refuse = async (): Promise<never> => {
      throw new Error('Connexion principale utilisée');
    };
    const driver = new ExpoSqlDriver({
      ...mock.db,
      runAsync: refuse,
      execAsync: async (sql) => {
        if (sql.includes('CREATE TABLE IF NOT EXISTS days')) return refuse();
        return mock.db.execAsync(sql);
      },
    });
    await runMigrations(driver);
    const repo = new SqliteIndexRepo(driver);
    const day = {
      dateIso: assertDateIso('2026-12-22'),
      selectedClipId: null,
      needsSelection: false,
      selectionConfirmedAt: null,
      updatedAt: 1000,
    };
    await repo.applyReconciliation([day], []);
    await expect(
      driver.withTransaction(async (tx) => {
        await tx.run('DELETE FROM days');
        throw new Error('Interruption');
      }),
    ).rejects.toThrow('Interruption');
    expect(await repo.getDay(day.dateIso)).toEqual(day);
  } finally {
    mock.close();
  }
});
