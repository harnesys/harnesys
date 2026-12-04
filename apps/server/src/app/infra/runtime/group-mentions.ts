import type { SessionEvent } from 'harnesys';
import { sql } from 'kysely';
import { loadThreadRoster } from '../../application/threads/thread-roster.helpers.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  type ResponderMember,
  resolveMentionedAgentIds,
} from '../../domain/thread/responder-policy.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { allowsMentions } from '../../domain/thread/thread-policy.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import {
  enqueueThreadMessage,
  listUndeliveredThreadMessages,
} from '../org-sqlite/thread-message-queue.store.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';

export const AGENT_MENTION_ORIGIN = 'agent-mention';

export interface AgentMentionDeps {
  orgId: string;
  transactions: OrgTransactionPort;
  persistence: PersistenceProvider;
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
}

export interface AgentMentionRun {
  runId: string;
  threadId: string;
}

interface RunSender {
  agentId: string | null;
  parentRunId: string | null;
}

export interface MentionTargetState {
  pending: ReadonlySet<string>;
  hasTakenTurn: (agentId: string) => boolean;
}

export function selectMentionTarget(
  mentioned: readonly string[],
  senderAgentId: string,
  state: MentionTargetState,
): string | undefined {
  return mentioned.find(
    (agentId) =>
      agentId !== senderAgentId && !state.pending.has(agentId) && !state.hasTakenTurn(agentId),
  );
}

export async function handleAgentMentions(
  deps: AgentMentionDeps,
  run: AgentMentionRun,
  events: readonly SessionEvent[],
): Promise<boolean> {
  const session = await deps.persistence.openOrg(deps.orgId);
  const sender = await runSender(deps, session, run.runId);
  if (sender === undefined || sender.agentId === null || sender.parentRunId !== null) {
    return false;
  }
  const answer = lastCompletedAnswer(events);
  if (answer === undefined) {
    return false;
  }
  const thread = await deps.threads.findById(deps.orgId, run.threadId);
  if (thread?.kind !== 'group' || !allowsMentions(thread.policy)) {
    return false;
  }
  const mentioned = resolveMentionedAgentIds(
    answer.text,
    await agentThreadMembers(deps, thread.id),
  ).filter((agentId) => agentId !== sender.agentId);
  if (mentioned.length === 0) {
    return false;
  }
  const afterSeq = await lastHumanMessageSeq(deps, session, thread.id);
  const pending = await pendingReplyTargets(deps.persistence, deps.orgId, thread.id);
  const taken = new Set<string>();
  for (const agentId of mentioned) {
    if (await spokeSince(deps, session, thread.id, agentId, afterSeq)) {
      taken.add(agentId);
    }
  }
  const target = selectMentionTarget(mentioned, sender.agentId, {
    pending,
    hasTakenTurn: (agentId) => taken.has(agentId),
  });
  if (target === undefined) {
    return false;
  }
  const enqueued = await enqueueThreadMessage(deps.transactions, deps.persistence, deps.orgId, {
    threadId: thread.id,
    threadSeq: answer.threadSeq,
    text: answer.text,
    threadScoped: false,
    targetAgentIds: [target],
    origin: AGENT_MENTION_ORIGIN,
    clientEventId: `${AGENT_MENTION_ORIGIN}:${thread.id}:${answer.threadSeq}:${target}`,
  });
  return enqueued.itemIds.length > 0;
}

export async function agentThreadMembers(
  deps: Pick<AgentMentionDeps, 'orgId' | 'threadMembers' | 'actors'>,
  threadId: string,
): Promise<ResponderMember[]> {
  const roster = await loadThreadRoster(
    { members: deps.threadMembers, actors: deps.actors },
    deps.orgId,
    threadId,
  );
  return agentMembersOf(roster).map((member) => ({ id: member.agentId, name: member.name }));
}

async function runSender(
  deps: AgentMentionDeps,
  session: OrgSession,
  runId: string,
): Promise<RunSender | undefined> {
  return kyselyExecutorFor(deps.orgId, session)
    .selectFrom('runs')
    .select(['agent_id', 'parent_run_id'])
    .where('org_id', '=', deps.orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst()
    .then((row) =>
      row === undefined ? undefined : { agentId: row.agent_id, parentRunId: row.parent_run_id },
    );
}

function lastCompletedAnswer(
  events: readonly SessionEvent[],
): { text: string; threadSeq: number } | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== 'run.completed' || event.threadSeq === undefined) {
      continue;
    }
    const text = typeof event.text === 'string' ? event.text.trim() : '';
    if (text.length === 0) {
      return undefined;
    }
    return { text, threadSeq: event.threadSeq };
  }
  return undefined;
}

async function lastHumanMessageSeq(
  deps: AgentMentionDeps,
  session: OrgSession,
  threadId: string,
): Promise<number> {
  const row = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('run_events')
    .select(sql<number | null>`MAX(thread_seq)`.as('value'))
    .where('org_id', '=', deps.orgId)
    .where('thread_id', '=', threadId)
    .where('type', '=', 'user')
    .executeTakeFirst();
  return row?.value ?? 0;
}

async function pendingReplyTargets(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
): Promise<Set<string>> {
  const targets = new Set<string>();
  for (const item of await listUndeliveredThreadMessages(persistence, orgId, threadId)) {
    if (item.targetAgentId !== null) {
      targets.add(item.targetAgentId);
    }
  }
  return targets;
}

async function spokeSince(
  deps: AgentMentionDeps,
  session: OrgSession,
  threadId: string,
  agentId: string,
  afterThreadSeq: number,
): Promise<boolean> {
  const row = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('run_events')
    .innerJoin('runs', 'runs.run_id', 'run_events.run_id')
    .select('run_events.run_id')
    .where('run_events.org_id', '=', deps.orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.type', '=', 'run.started')
    .where('run_events.thread_seq', '>', afterThreadSeq)
    .where('runs.org_id', '=', deps.orgId)
    .where('runs.parent_run_id', 'is', null)
    .where('runs.agent_id', '=', agentId)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
