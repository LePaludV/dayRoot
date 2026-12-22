import { Database } from 'bun:sqlite';

import type { SqlDriver, SqlParam } from './sqlDriver.ts';

/**
 * Implémentation `SqlDriver` s'appuyant sur `bun:sqlite` (SQLite 3.51 intégré à Bun 1.5).
 * Utilisée pour les tests d'intégration réels et scripts de vérification hors mobile.
 */
export class BunSqlDriver implements SqlDriver {
  private readonly db: Database;

  constructor(filename = ':memory:') {
    this.db = new Database(filename, { create: true });
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async run(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<{ readonly changes: number }> {
    const stmt = this.db.query(sql);
    const result = stmt.run(...params);
    return { changes: result.changes };
  }

  async get<T extends Record<string, SqlParam>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<T | null> {
    const stmt = this.db.query(sql);
    const row = stmt.get(...params) as T | null;
    return row ?? null;
  }

  async all<T extends Record<string, SqlParam>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<readonly T[]> {
    const stmt = this.db.query(sql);
    return stmt.all(...params) as T[];
  }

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    await this.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      const value = await fn();
      await this.exec('COMMIT;');
      return value;
    } catch (error) {
      await this.exec('ROLLBACK;');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
