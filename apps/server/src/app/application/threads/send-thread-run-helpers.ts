import type { AcceptedRunResponse, SendThreadRunBody, ThreadKind } from '@harnesys/contracts';
import { primaryModelRefOfGraph } from 'harnesys';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import {
  memberIdByName,
  type ResponderMember,
  resolveResponders,
} from '../../domain/thread/responder-policy.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { allowsMentions, responderModeOf } from '../../domain/thread/thread-policy.ts';
import { agentMembersOf, type ThreadRoster } from '../../domain/thread/thread-roster.ts';
import { agentGraphOfConfig } from '../agents/agent-graph.ts';
import type { GetEffectiveSkillsUseCase } from '../skills/get-effective-skills.use-case.ts';
import { validateRequestedSkills } from '../skills/requested-skills.ts';
import type { RunStartAttribution } from './run-attribution.ts';
import type { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import type { ThreadAccessService } from './thread-access.service.ts';

export interface UnaddressedMessageDeps {
  sendMessage: SendThreadMessageUseCase;
  users: UserRepository;
  actors: ActorDirectoryPort;
}

export interface ResponderResolution {
  agentIds: string[];
  message?: string;
}

export async function resolveThreadResponders(input: {
  orgId: string;
  thread: ThreadRecord;
  body: SendThreadRunBody;
  roster: ThreadRoster;
  agents: AgentRegistryPort;
}): Promise<ResponderResolution> {
  const agentMembers = agentMembersOf(input.roster);
  const byAgentId = new Map(agentMembers.map((member) => [member.agentId, member] as const));
  const members: ResponderMember[] = agentMembers.map((member) => ({
    id: member.agentId,
    name: member.name,
  }));
  const explicitAgentIds = explicitAgentIdsOf(input.body, input.roster, byAgentId);
  const repliedToAgentId = repliedToAgentIdOf(input.body, members);
  const responderMode = responderModeOf(input.thread.policy, input.thread.kind as ThreadKind);
  const agentIds = resolveResponders({
    text: input.body.text ?? '',
    explicitAgentIds,
    parseTextMentions: input.body.mentionedActorIds === undefined,
    repliedToAgentId,
    members,
    autoReplyAgentId: input.thread.autoReplyAgentId,
    allowMentions: allowsMentions(input.thread.policy),
    autoFallback: responderMode === 'auto',
    singleAgentId:
      input.thread.kind === 'group' || agentMembers.length !== 1
        ? null
        : (agentMembers[0]?.agentId ?? null),
  });
  if (agentIds.length === 0) {
    return { agentIds };
  }
  const first = byAgentId.get(agentIds[0] ?? '');
  if (first === undefined) {
    return { agentIds: [] };
  }
  const unavailable = await unavailableAgentReason(input.orgId, first, input.agents);
  return unavailable === undefined ? { agentIds } : { agentIds, message: unavailable };
}

function explicitAgentIdsOf(
  body: SendThreadRunBody,
  roster: ThreadRoster,
  byAgentId: ReadonlyMap<string, { agentId: string }>,
): string[] {
  const ids = (body.mentionedActorIds ?? []).flatMap((actorId) => {
    const actor = roster.actorsById.get(actorId);
    return actor?.kind === 'agent' && byAgentId.has(actor.refId) ? [actor.refId] : [];
  });
  return body.agentId === undefined ? ids : [...ids, body.agentId];
}

function repliedToAgentIdOf(body: SendThreadRunBody, members: ResponderMember[]): string | null {
  return body.quote === undefined ? null : (memberIdByName(body.quote.author, members) ?? null);
}

async function unavailableAgentReason(
  orgId: string,
  member: { agentId: string; name: string; status: string },
  agents: AgentRegistryPort,
): Promise<string | undefined> {
  if (member.status !== 'active') {
    return `Agent ${member.name} is ${member.status}; reactivate it or pick another agent in thread settings.`;
  }
  const agent = await agents.findById(orgId, member.agentId);
  if (agent === undefined || agent.status !== 'active') {
    return `Agent ${member.name} is archived or deleted; reactivate it or pick another agent in thread settings.`;
  }
  return undefined;
}

export async function requireRunnableAgent(
  agents: AgentRegistryPort,
  orgId: string,
  agentId: string,
): Promise<AgentRecord> {
  const agent = await agents.findById(orgId, agentId);
  if (!agent) {
    throw new ThreadValidationException('agent not found for thread');
  }
  if (primaryModelRefOfGraph(agentGraphOfConfig(agent.config)) === undefined) {
    throw new ThreadValidationException(
      'agent has no default graph model; set a model on the graph default node',
    );
  }
  return agent;
}

export async function authorizeThreadSend(
  access: ThreadAccessService,
  request: { orgId: string; body: SendThreadRunBody; principal?: Principal },
  thread: ThreadRecord,
): Promise<void> {
  if (request.principal) {
    await access.assertWrite(request.orgId, thread, request.principal);
  }
  if (request.body.mentionedActorIds) {
    await access.assertMentionTargets(request.orgId, thread.id, request.body.mentionedActorIds);
  }
}

export async function storeUnaddressedMessage(
  deps: UnaddressedMessageDeps,
  request: {
    orgId: string;
    threadId: string;
    body: SendThreadRunBody;
    attribution: RunStartAttribution;
  },
  thread: ThreadRecord,
  message?: string,
): Promise<AcceptedRunResponse> {
  const author = await appUserAuthor(deps, request.orgId, request.attribution.startedByUserId);
  const stored = await deps.sendMessage.execute({
    orgId: request.orgId,
    threadId: thread.id,
    text: request.body.text ?? '',
    targetAgentIds: [],
    attribution: request.attribution,
    ...(request.body.origin ? { origin: request.body.origin } : {}),
    ...(request.body.clientEventId ? { clientEventId: request.body.clientEventId } : {}),
    ...(request.body.mode ? { mode: request.body.mode } : {}),
    ...(request.body.quote ? { quote: request.body.quote } : {}),
    ...(request.body.mentionedActorIds && request.body.mentionedActorIds.length > 0
      ? { mentionedActorIds: request.body.mentionedActorIds }
      : {}),
    ...(author ? { author } : {}),
  });
  return message === undefined || stored.status !== 'stored' ? stored : { ...stored, message };
}

export async function appUserAuthor(
  deps: Pick<UnaddressedMessageDeps, 'users' | 'actors'>,
  orgId: string,
  userId: string | null | undefined,
): Promise<{
  provider: string;
  providerUserId: string;
  actorId: string;
  displayName: string;
} | null> {
  if (userId === null || userId === undefined) {
    return null;
  }
  const actor = await deps.actors.findByRef(orgId, 'user', userId);
  if (actor === null) {
    return null;
  }
  return {
    provider: 'app',
    providerUserId: userId,
    actorId: actor.id,
    displayName: (await deps.users.findById(userId))?.name ?? actor.displayName,
  };
}

/** Rejects requested skills the thread agent does not actually have. */
export async function assertRequestedSkills(
  effectiveSkills: GetEffectiveSkillsUseCase,
  orgId: string,
  agentId: string,
  requested: string[],
): Promise<void> {
  if (requested.length === 0) {
    return;
  }
  const effective = await effectiveSkills.execute({ orgId, agentId });
  const check = validateRequestedSkills({ requested, catalog: effective.skills });
  if ('error' in check) {
    throw new ThreadValidationException(check.error);
  }
}
