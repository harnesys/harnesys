import type { Database } from 'bun:sqlite';
import { tableHasColumns } from './org-migrations.columns.ts';

export const ARCHIVE_ORPHAN_EVAL_THREADS_MIGRATION_VERSION = '0090_archive_orphan_eval_threads';

function tableExists(sqlite: Database, table: string): boolean {
  return (
    sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    null
  );
}

export function applyArchiveOrphanEvalThreadsMigration(sqlite: Database): void {
  if (
    !tableExists(sqlite, 'threads') ||
    !tableExists(sqlite, 'thread_members') ||
    !tableExists(sqlite, 'actors')
  ) {
    return;
  }
  if (
    !tableHasColumns(sqlite, 'threads', ['org_id', 'title', 'kind', 'metadata', 'archived_at']) ||
    !tableHasColumns(sqlite, 'thread_members', ['org_id', 'thread_id', 'actor_id']) ||
    !tableHasColumns(sqlite, 'actors', ['org_id', 'id', 'kind', 'status'])
  ) {
    return;
  }
  sqlite.run(
    `UPDATE threads
       SET archived_at = ?
     WHERE archived_at IS NULL
       AND kind != 'group'
       AND (title LIKE 'Eval:%' OR metadata LIKE '%"origin":"eval"%')
       AND EXISTS (
         SELECT 1
           FROM thread_members tm
           JOIN actors a ON a.org_id = tm.org_id AND a.id = tm.actor_id
          WHERE tm.org_id = threads.org_id
            AND tm.thread_id = threads.id
            AND a.kind = 'agent'
            AND a.status = 'departed'
       )
       AND NOT EXISTS (
         SELECT 1
           FROM thread_members tm
           JOIN actors a ON a.org_id = tm.org_id AND a.id = tm.actor_id
          WHERE tm.org_id = threads.org_id
            AND tm.thread_id = threads.id
            AND a.kind = 'agent'
            AND a.status = 'active'
       )`,
    [new Date().toISOString()],
  );
}
