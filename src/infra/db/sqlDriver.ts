export type SqlParam = string | number | null;

/**
 * Abstraction asynchrone minimale d'un pilote SQLite.
 * Permet d'exécuter le même schéma et le même repository sur :
 * - `bun:sqlite` (tests d'intégration locaux, CI)
 * - `expo-sqlite` ou `op-sqlite` (mobile iOS / Android).
 */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlParam[]): Promise<{ readonly changes: number }>;
  get<T extends Record<string, SqlParam>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<T | null>;
  all<T extends Record<string, SqlParam>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<readonly T[]>;
  withTransaction<T>(fn: (transaction: SqlDriver) => Promise<T>): Promise<T>;
}
