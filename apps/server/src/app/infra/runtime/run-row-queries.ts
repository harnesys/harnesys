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
