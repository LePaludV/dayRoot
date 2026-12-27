import type { SqlDriver, SqlParam } from './sqlDriver.ts';

/**
 * Sous-ensemble typé de l'API async de `expo-sqlite` (SDK Expo moderne).
 * Permet d'exécuter exactement les mêmes migrations et `SqliteIndexRepo` sur mobile
 * sans couplage dur ni import natif dans les tests unitaires Bun.
 */
export interface ExpoSqliteLikeDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlParam[]): Promise<{ readonly changes: number }>;
  getFirstAsync<T extends Record<string, SqlParam>>(
    source: string,
    params: SqlParam[],
  ): Promise<T | null>;
  getAllAsync<T extends Record<string, SqlParam>>(source: string, params: SqlParam[]): Promise<T[]>;
  withExclusiveTransactionAsync(
    task: (transaction: ExpoSqliteLikeDatabase) => Promise<void>,
  ): Promise<void>;
}

export class ExpoSqlDriver implements SqlDriver {
  private readonly db: ExpoSqliteLikeDatabase;

  constructor(db: ExpoSqliteLikeDatabase) {
    this.db = db;
  }

  async exec(sql: string): Promise<void> {
    await this.db.execAsync(sql);
  }

  async run(sql: string, params: readonly SqlParam[] = []): Promise<{ readonly changes: number }> {
    const result = await this.db.runAsync(sql, [...params]);
    return { changes: result.changes };
  }

  async get<T extends Record<string, SqlParam>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<T | null> {
    const row = await this.db.getFirstAsync<T>(sql, [...params]);
    return row ?? null;
  }

  async all<T extends Record<string, SqlParam>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<readonly T[]> {
    return this.db.getAllAsync<T>(sql, [...params]);
  }

  async withTransaction<T>(fn: (transaction: SqlDriver) => Promise<T>): Promise<T> {
    let hasValue = false;
    let capturedValue: T | undefined;
    await this.db.withExclusiveTransactionAsync(async (transaction) => {
      capturedValue = await fn(new ExpoSqlDriver(transaction));
      hasValue = true;
    });
    if (!hasValue) {
      throw new Error('Transaction terminée sans valeur de retour.');
    }
    return capturedValue as T;
  }
}
