import { sql } from 'kysely';
import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ARCHIVE_ORPHAN_EVAL_MIGRATION: PostgresMigration = {
  version: '0090_archive_orphan_eval_threads',
  statements: [],
  run: async (database) => {
    const relations = await sql<{
      threads: string | null;
      members: string | null;
      actors: string | null;
    }>`
      SELECT
        to_regclass('threads')::text AS threads,
        to_regclass('thread_members')::text AS members,
        to_regclass('actors')::text AS actors
    `.execute(database);
    const relation = relations.rows[0];
    if (!relation?.threads || !relation.members || !relation.actors) {
      return;
    }
    const archivedAt = new Date().toISOString();
    await sql`
      UPDATE threads t
         SET archived_at = ${archivedAt}
       WHERE t.archived_at IS NULL
         AND t.kind <> 'group'
         AND (t.title LIKE 'Eval:%' OR t.metadata LIKE '%"origin":"eval"%')
         AND EXISTS (
           SELECT 1
             FROM thread_members tm
             JOIN actors a ON a.org_id = tm.org_id AND a.id = tm.actor_id
            WHERE tm.org_id = t.org_id
              AND tm.thread_id = t.id
              AND a.kind = 'agent'
              AND a.status = 'departed'
         )
         AND NOT EXISTS (
           SELECT 1
             FROM thread_members tm
             JOIN actors a ON a.org_id = tm.org_id AND a.id = tm.actor_id
            WHERE tm.org_id = t.org_id
              AND tm.thread_id = t.id
              AND a.kind = 'agent'
              AND a.status = 'active'
         )
    `.execute(database);
  },
};
