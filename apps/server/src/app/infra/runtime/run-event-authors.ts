import type { PendingSessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface EventAuthor {
  provider: string;
  providerUserId: string;
  displayName: string;
  actorId?: string;
}

interface RunAuthorRow {
  agent_id: string | null;
  agent_name: string | null;
  started_by_user_id: string | null;
}

export async function prepareRunEventAuthors(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
  events: PendingSessionEvent[],
): Promise<PendingSessionEvent[]> {
  if (!events.some((event) => event.type === 'user' || event.type === 'run.completed')) {
    return events;
  }
  const run = await executor
    .selectFrom('runs')
    .select(['agent_id', 'agent_name', 'started_by_user_id'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  if (run === undefined) {
    return events;
  }
  const agentActor =
    run.agent_id === null
      ? undefined
      : await executor
          .selectFrom('actors')
          .select(['id'])
          .where('org_id', '=', orgId)
          .where('kind', '=', 'agent')
          .where('ref_id', '=', run.agent_id)
          .executeTakeFirst();
  const userActor =
    run.started_by_user_id === null
      ? undefined
      : await executor
          .selectFrom('actors')
          .select(['id', 'display_name'])
          .where('org_id', '=', orgId)
          .where('kind', '=', 'user')
          .where('ref_id', '=', run.started_by_user_id)
          .executeTakeFirst();
  return events.map((event) => withAuthor(event, run, agentActor?.id, userActor));
}

function withAuthor(
  event: PendingSessionEvent,
  run: RunAuthorRow,
  agentActorId: string | undefined,
  userActor: { id: string; display_name: string } | undefined,
): PendingSessionEvent {
  if ('author' in event && event.author !== undefined) {
    return event;
  }
  if (event.type === 'user' && run.started_by_user_id !== null) {
    const author: EventAuthor = {
      provider: 'app',
      providerUserId: run.started_by_user_id,
      displayName: userActor?.display_name ?? run.started_by_user_id,
      ...(userActor === undefined ? {} : { actorId: userActor.id }),
    };
    return { ...event, author };
  }
  if (event.type === 'run.completed' && run.agent_id !== null && run.agent_name !== null) {
    const author: EventAuthor = {
      provider: 'agent',
      providerUserId: run.agent_id,
      displayName: run.agent_name,
      ...(agentActorId === undefined ? {} : { actorId: agentActorId }),
    };
    return { ...event, author };
  }
  return event;
}
