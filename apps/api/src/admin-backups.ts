import { randomUUID } from 'node:crypto';
import { readdir, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';

export type BackupArchive = { name: string; size: number; modifiedAt: string };
export type BackupJob = { id: string; source: string; status: string; requestedAt: string; completedAt: string | null; fileName: string | null; error: string | null };
export type RestoreJob = { id: string; status: string; requestedAt: string; completedAt: string | null; archiveName: string; targetDatabase: string; error: string | null };
export type CleanupJob = { id: string; status: string; requestedAt: string; archiveName: string; error: string | null };
export interface AdminBackups {
  listArchives(): Promise<BackupArchive[]>;
  listJobs(): Promise<BackupJob[]>;
  requestBackup(userId: string): Promise<boolean>;
  listRestores(): Promise<RestoreJob[]>;
  requestRestore(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'>;
  listCleanups(): Promise<CleanupJob[]>;
  requestCleanup(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'>;
}

export class PostgresAdminBackups implements AdminBackups {
  private readonly pool: Pool;
  constructor(connectionString: string, private readonly directory: string) {
    this.pool = new Pool({ connectionString });
  }

  async listArchives(): Promise<BackupArchive[]> {
    const names = await readdir(this.directory);
    const archives: BackupArchive[] = [];
    for (const name of names) {
      if (!/^cloud-notes-[A-Za-z0-9-]+\.dump$/.test(name)) continue;
      try {
        const file = await lstat(join(this.directory, name));
        if (file.isFile()) archives.push({ name, size: file.size, modifiedAt: file.mtime.toISOString() });
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return archives.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  async listJobs(): Promise<BackupJob[]> {
    const result = await this.pool.query<{ id: string; source: string; status: string; requested_at: Date; completed_at: Date | null; file_name: string | null; error_message: string | null }>(
      'SELECT id, source, status, requested_at, completed_at, file_name, error_message FROM backup_jobs ORDER BY requested_at DESC LIMIT 50',
    );
    return result.rows.map((row) => ({ id: row.id, source: row.source, status: row.status, requestedAt: row.requested_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null, fileName: row.file_name, error: row.error_message }));
  }

  async requestBackup(userId: string): Promise<boolean> {
    const result = await this.pool.query("INSERT INTO backup_jobs (id, source, status, requested_by) VALUES ($1, 'manual', 'pending', $2) ON CONFLICT DO NOTHING RETURNING id", [randomUUID(), userId]);
    return (result.rowCount ?? 0) === 1;
  }

  async listRestores(): Promise<RestoreJob[]> {
    const result = await this.pool.query<{ id: string; status: string; requested_at: Date; completed_at: Date | null; archive_name: string; target_database: string; error_message: string | null }>(
      'SELECT id, status, requested_at, completed_at, archive_name, target_database, error_message FROM restore_jobs ORDER BY requested_at DESC LIMIT 50',
    );
    return result.rows.map((row) => ({ id: row.id, status: row.status, requestedAt: row.requested_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null, archiveName: row.archive_name, targetDatabase: row.target_database, error: row.error_message }));
  }

  async requestRestore(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'> {
    if (!(await this.listArchives()).some((archive) => archive.name === archiveName)) return 'missing';
    const id = randomUUID();
    const target = `restore_${id.replaceAll('-', '')}`;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(42683219)');
      const active = await client.query("SELECT 1 FROM backup_cleanup_jobs WHERE status IN ('pending', 'running')");
      if (active.rowCount) { await client.query('ROLLBACK'); return 'busy'; }
      const result = await client.query("INSERT INTO restore_jobs (id, status, requested_by, archive_name, target_database) VALUES ($1, 'pending', $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id", [id, userId, archiveName, target]);
      await client.query('COMMIT');
      return result.rowCount === 1 ? 'queued' : 'busy';
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async listCleanups(): Promise<CleanupJob[]> {
    const result = await this.pool.query<{ id: string; status: string; requested_at: Date; archive_name: string; error_message: string | null }>('SELECT id, status, requested_at, archive_name, error_message FROM backup_cleanup_jobs ORDER BY requested_at DESC LIMIT 50');
    return result.rows.map((row) => ({ id: row.id, status: row.status, requestedAt: row.requested_at.toISOString(), archiveName: row.archive_name, error: row.error_message }));
  }

  async requestCleanup(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'> {
    if (!(await this.listArchives()).some((archive) => archive.name === archiveName)) return 'missing';
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(42683219)');
      const active = await client.query("SELECT 1 FROM restore_jobs WHERE status IN ('pending', 'running')");
      if (active.rowCount) { await client.query('ROLLBACK'); return 'busy'; }
      const result = await client.query("INSERT INTO backup_cleanup_jobs (id, status, requested_by, archive_name) VALUES ($1, 'pending', $2, $3) ON CONFLICT DO NOTHING RETURNING id", [randomUUID(), userId, archiveName]);
      await client.query('COMMIT');
      return result.rowCount === 1 ? 'queued' : 'busy';
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  close(): Promise<void> { return this.pool.end(); }
}
