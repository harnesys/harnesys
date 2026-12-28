import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { CREATE_RUNS_SQL, CREATE_THREADS_SQL } from '../org-sqlite/org-sql.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { PersistenceProvider, SqliteOrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { ThreadRepositoryAdapter } from '../thread/thread-repository.adapter.ts';
import { recoverOrphanedRunsOnBoot } from './recover-orphaned-runs-on-boot.ts';

test('boot recovery opens only orgs with non-terminal runs', async () => {
  const ensured: string[] = [];
  const warnings: unknown[] = [];
  await recoverOrphanedRunsOnBoot({
    orgs: {
      list: () => [
        { orgId: 'org-a', name: 'A', description: '', role: 'relay' as const },
        { orgId: 'org-b', name: 'B', description: '', role: 'relay' as const },
      ],
    },
    threads: {
      hasNonTerminalRuns: async (orgId: string) => orgId === 'org-a',
    },
    ensureRuntime: async (orgId) => {
      ensured.push(orgId);
    },
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(args);
      },
    },
  });
  expect(ensured).toEqual(['org-a']);
  expect(warnings).toEqual([]);
});

test('boot recovery keeps going when one org fails', async () => {
  const ensured: string[] = [];
  const warnings: unknown[] = [];
  await recoverOrphanedRunsOnBoot({
    orgs: {
      list: () => [
        { orgId: 'org-a', name: 'A', description: '', role: 'relay' as const },
        { orgId: 'org-b', name: 'B', description: '', role: 'relay' as const },
      ],
    },
    threads: {
      hasNonTerminalRuns: async () => true,
    },
    ensureRuntime: async (orgId) => {
      if (orgId === 'org-a') {
        throw new Error('boom');
      }
      ensured.push(orgId);
    },
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(args);
      },
    },
  });
  expect(ensured).toEqual(['org-b']);
  expect(warnings).toHaveLength(1);
});

test('boot recovery opens org when only an orphaned background child run is non-terminal', async () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES ('thread-1', 'org-child', 'T', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    .run();
  // Parent run is terminal (completed), but its background child run is still running.
  sqlite
    .prepare(
      `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, parent_run_id, created_at, updated_at)
       VALUES ('parent-run', 'org-child', 'thread-1', 'a1', 'Agent', 'completed', NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, parent_run_id, created_at, updated_at)
       VALUES ('child-run', 'org-child', 'thread-1', 'a2', 'Child', 'running', 'parent-run', '2026-01-01T00:00:01.000Z', '2026-01-01T00:00:01.000Z')`,
    )
    .run();

  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: SqliteOrgSession = {
    orgId: 'org-child',
    dialect: 'sqlite',
    db: drizzle(sqlite, { schema }),
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const provider: PersistenceProvider = {
    openOrg: async () => session,
  } as never;
  const threads = new ThreadRepositoryAdapter(provider);

  // UI listActiveRuns still excludes child runs (parent_run_id IS NOT NULL).
  expect(await threads.listActiveRuns('org-child')).toEqual([]);
  // Boot recovery sees the non-terminal child run and opens the org runtime.
  expect(await threads.hasNonTerminalRuns('org-child')).toBe(true);

  const ensured: string[] = [];
  await recoverOrphanedRunsOnBoot({
    orgs: {
      list: () => [
        { orgId: 'org-child', name: 'ChildOrg', description: '', role: 'relay' as const },
      ],
    },
    threads,
    ensureRuntime: async (orgId) => {
      ensured.push(orgId);
    },
    logger: { warn: () => {} },
  });
  expect(ensured).toEqual(['org-child']);
  sqlite.close();
});
