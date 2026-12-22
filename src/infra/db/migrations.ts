import type { SqlDriver } from './sqlDriver.ts';

export interface SqlMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export const SQLITE_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE IF NOT EXISTS cloud_providers (
  id TEXT PRIMARY KEY CHECK (id IN ('kdrive', 'gdrive')),
  priority INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  root_folder_id TEXT,
  root_folder_path TEXT,
  account_email TEXT,
  connected_at INTEGER,
  last_sync_at INTEGER,
  status TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (status IN ('disconnected', 'ok', 'error', 'auth_required'))
);

CREATE TABLE IF NOT EXISTS days (
  date_iso TEXT PRIMARY KEY,
  selected_clip_id TEXT,
  needs_selection INTEGER NOT NULL DEFAULT 0 CHECK (needs_selection IN (0, 1)),
  selection_confirmed_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY,
  date_iso TEXT NOT NULL,
  version_num INTEGER NOT NULL CHECK (version_num >= 1),
  filename TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('video', 'photo')),
  duration_ms INTEGER NOT NULL DEFAULT 1000 CHECK (duration_ms > 0),
  sha256 TEXT,
  remote_sha256 TEXT,
  size_bytes INTEGER,
  remote_size_bytes INTEGER,
  local_uri TEXT,
  is_local INTEGER NOT NULL DEFAULT 0 CHECK (is_local IN (0, 1)),
  remote_provider TEXT CHECK (remote_provider IS NULL OR remote_provider IN ('kdrive', 'gdrive')),
  remote_file_id TEXT,
  remote_path TEXT,
  remote_etag TEXT,
  is_remote INTEGER NOT NULL DEFAULT 0 CHECK (is_remote IN (0, 1)),
  meta_conflict INTEGER NOT NULL DEFAULT 0 CHECK (meta_conflict IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (date_iso, version_num),
  FOREIGN KEY (date_iso) REFERENCES days(date_iso) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_clips_date ON clips(date_iso);

CREATE TABLE IF NOT EXISTS sync_jobs (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('UPLOAD', 'DOWNLOAD', 'SCAN_REMOTE')),
  clip_id TEXT,
  date_iso TEXT,
  primary_provider TEXT NOT NULL CHECK (primary_provider IN ('kdrive', 'gdrive')),
  fallback_provider TEXT CHECK (fallback_provider IS NULL OR fallback_provider IN ('kdrive', 'gdrive')),
  active_provider TEXT CHECK (active_provider IS NULL OR active_provider IN ('kdrive', 'gdrive')),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'retry', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_run_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_jobs_status_run ON sync_jobs(status, next_run_at);
`,
  },
  {
    version: 2,
    name: 'journal_settings',
    sql: `
CREATE TABLE IF NOT EXISTS journal_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  orientation_mode TEXT NOT NULL DEFAULT 'portrait'
    CHECK (orientation_mode IN ('portrait', 'landscape')),
  target_width INTEGER NOT NULL DEFAULT 1080 CHECK (target_width > 0),
  target_height INTEGER NOT NULL DEFAULT 1920 CHECK (target_height > 0),
  fps INTEGER NOT NULL DEFAULT 30 CHECK (fps > 0),
  audio_sample_rate INTEGER NOT NULL DEFAULT 48000 CHECK (audio_sample_rate > 0),
  audio_channels INTEGER NOT NULL DEFAULT 2 CHECK (audio_channels > 0),
  root_folder_label TEXT,
  updated_at INTEGER NOT NULL
);
`,
  },
];

export interface RunMigrationsResult {
  readonly appliedVersions: readonly number[];
  readonly currentVersion: number;
}

export async function runMigrations(
  driver: SqlDriver,
  migrations: readonly SqlMigration[] = SQLITE_MIGRATIONS,
): Promise<RunMigrationsResult> {
  await driver.exec('PRAGMA foreign_keys = ON;');
  await driver.exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);
`);

  const rows = await driver.all<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC',
  );
  const appliedSet = new Set<number>(rows.map((row) => row.version));
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const appliedVersions: number[] = [];

  for (const migration of sorted) {
    if (appliedSet.has(migration.version)) {
      continue;
    }

    await driver.withTransaction(async () => {
      await driver.exec(migration.sql);
      await driver.run(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, Date.now()],
      );
    });
    appliedVersions.push(migration.version);
  }

  const latestVersion =
    sorted.length > 0 ? (sorted[sorted.length - 1]?.version ?? 0) : 0;

  return {
    appliedVersions,
    currentVersion: latestVersion,
  };
}
