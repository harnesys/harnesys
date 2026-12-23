import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

export async function runStatusOf(
  provider: PersistenceProvider,
  orgId: string,
  runId: string,
): Promise<string | undefined> {
  const session = await provider.openOrg(orgId);
  const row = await kyselyExecutorFor(orgId, session)
    .selectFrom('runs')
    .select('status')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.status;
}

export async function threadKindOf(
  provider: PersistenceProvider,
  orgId: string,
  threadId: string,
): Promise<string | undefined> {
  const session = await provider.openOrg(orgId);
  const row = await kyselyExecutorFor(orgId, session)
    .selectFrom('threads')
    .select('kind')
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .executeTakeFirst();
  return row?.kind;
}

export async function runAgentIdOf(
  provider: PersistenceProvider,
  orgId: string,
  runId: string,
): Promise<string | undefined> {
  const session = await provider.openOrg(orgId);
  const row = await kyselyExecutorFor(orgId, session)
    .selectFrom('runs')
    .select('agent_id')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.agent_id ?? undefined;
}

export async function runAnswerDelivered(
  provider: PersistenceProvider,
  orgId: string,
  runId: string,
  interruptId: string,
): Promise<boolean> {
  const session = await provider.openOrg(orgId);
  const rows = await kyselyExecutorFor(orgId, session)
    .selectFrom('run_events')
    .select('metadata')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('type', '=', 'hitl.answer')
    .execute();
  return rows.some((row) => interruptIdOf(row.metadata) === interruptId);
}

function interruptIdOf(metadata: string | null): string | undefined {
  if (metadata === null) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(metadata) as { interruptId?: unknown };
    return typeof parsed.interruptId === 'string' ? parsed.interruptId : undefined;
  } catch {
    return undefined;
  }
}
