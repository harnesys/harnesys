import { Kysely } from 'kysely';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

export function configWith(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

export function providerAt(databaseUrl: string): PostgresPersistenceProvider {
  return new PostgresPersistenceProvider(configWith(databaseUrl));
}

export function now(): string {
  return new Date().toISOString();
}

export function uniqueId(label: string): string {
  return `p3c2-${label}-${crypto.randomUUID()}`;
}

export async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

export async function insertThread(
  kysely: Kysely<OrgDB>,
  orgId: string,
  threadId: string,
): Promise<void> {
  await kysely
    .insertInto('threads')
    .values({
      id: threadId,
      org_id: orgId,
      title: 'P3c2 thread',
      created_at: now(),
      updated_at: now(),
      last_read_at: now(),
    })
    .execute();
}

export async function insertRun(
  kysely: Kysely<OrgDB>,
  orgId: string,
  threadId: string,
  runId: string,
): Promise<void> {
  await kysely
    .insertInto('runs')
    .values({
      run_id: runId,
      org_id: orgId,
      thread_id: threadId,
      agent_name: 'P3c2 agent',
      status: 'queued',
      wait_fire_at: 1_700_000_000_123,
      created_at: now(),
      updated_at: now(),
    })
    .execute();
}

export async function insertEvent(
  kysely: Kysely<OrgDB>,
  orgId: string,
  threadId: string,
  runId: string,
  timestamp: number,
): Promise<void> {
  await kysely
    .insertInto('run_events')
    .values({
      org_id: orgId,
      thread_id: threadId,
      thread_seq: 1,
      run_id: runId,
      seq: 1,
      type: 'message',
      timestamp,
    })
    .execute();
}
