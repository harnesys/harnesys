import {
  backfillThreadsResponderMode,
  CREATE_THREAD_MEMBERS_SQL,
  CREATE_THREAD_PARTICIPANTS_SQL,
  CREATE_THREAD_READ_STATES_SQL,
  CREATE_THREADS_ACTIVE_UPDATED_IDX_SQL,
  CREATE_THREADS_ISSUE_IDX_SQL,
  CREATE_THREADS_SQL,
  migrateThreadsDmKeyIndex,
  migrateThreadsInheritedEventCount,
} from './org-sql.ts';
import {
  assertThreadsKindIsConversation,
  assertThreadsOwnMembership,
  assertThreadsThreadSeq,
} from './org-sql-guards.ts';
import {
  migrateThreadsBindingColumns,
  migrateThreadsWorkspaceRefColumn,
} from './org-sql-migrations.ts';
import { migrateThreadsArchiveColumn } from './org-sql-thread-archive-migration.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export function ensureThreadsSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  exec(CREATE_THREADS_SQL);
  migrateThreadsDmKeyIndex(exec, all);
  assertThreadsOwnMembership(all);
  assertThreadsKindIsConversation(all);
  migrateThreadsInheritedEventCount(exec, all);
  if (all) {
    migrateThreadsBindingColumns(exec, all);
    migrateThreadsWorkspaceRefColumn(exec, all);
    migrateThreadsArchiveColumn(exec, all);
  }
  exec(CREATE_THREADS_ACTIVE_UPDATED_IDX_SQL);
  assertThreadsThreadSeq(all);
  exec(CREATE_THREAD_MEMBERS_SQL);
  exec(CREATE_THREAD_READ_STATES_SQL);
  exec(CREATE_THREAD_PARTICIPANTS_SQL);
  exec(CREATE_THREADS_ISSUE_IDX_SQL);
  backfillThreadsResponderMode(exec);
}
