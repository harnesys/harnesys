import type { DelegateSpawnInput } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  SUBAGENT_THREAD_KIND,
  type ThreadInsert,
  type ThreadRecord,
} from '../../domain/thread/thread.ts';
import type { DelegationControlDeps } from './org-runtime-delegate.ts';
import type { DelegationMeta } from './org-runtime-delegate-report.ts';

export interface SpawnPrepared {
  parent: ThreadRecord;
  target: AgentRecord;
  parentAgentName?: string;
  environmentJson?: string;
}

export async function prepareSpawn(
  deps: DelegationControlDeps,
  input: DelegateSpawnInput,
): Promise<SpawnPrepared | { error: string }> {
  const parent = await deps.threads.findById(deps.orgId, input.threadId);
  if (!parent) {
    return { error: `thread not found: "${input.threadId}"` };
  }
  const target = await deps.agents.findById(deps.orgId, input.targetAgentId);
  if (!target) {
    return { error: `unknown agent: "${input.targetAgentId}"` };
  }
  if (target.parentId !== null && target.parentId !== input.agentId) {
    return { error: `agent "${target.name}" belongs to another agent and cannot be delegated` };
  }
  const parentAgent = await deps.agents.findById(deps.orgId, input.agentId);
  const parentRun =
    input.runId === undefined ? null : await deps.lifecycle.get(input.runId).catch(() => null);
  return {
    parent,
    target,
    ...(parentAgent === undefined ? {} : { parentAgentName: parentAgent.name }),
    ...(parentRun?.environmentJson === undefined
      ? {}
      : { environmentJson: parentRun.environmentJson }),
  };
}

export async function createChildThread(
  deps: DelegationControlDeps,
  input: DelegateSpawnInput,
  prepared: SpawnPrepared,
): Promise<string> {
  const now = new Date().toISOString();
  const threadId = crypto.randomUUID();
  const meta: DelegationMeta = {
    parentThreadId: prepared.parent.id,
    parentAgentId: input.agentId,
    ...(prepared.parentAgentName === undefined
      ? {}
      : { parentAgentName: prepared.parentAgentName }),
    ...(input.runId === undefined ? {} : { parentRunId: input.runId }),
    agentId: prepared.target.id,
    agentName: prepared.target.name,
    ...(prepared.environmentJson === undefined
      ? {}
      : { environmentJson: prepared.environmentJson }),
  };
  await deps.threads.insert({
    id: threadId,
    orgId: deps.orgId,
    title: `${prepared.target.name}: ${input.text.replace(/\s+/g, ' ').trim().slice(0, 80)}`,
    kind: SUBAGENT_THREAD_KIND,
    visibility: 'members',
    autoReplyAgentId: prepared.target.id,
    policy: { version: 2, historyMode: 'full', responderMode: 'mention' },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: prepared.parent.id,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {
      hidden: true,
      delegation: { ...meta },
      ...(input.modeId === undefined ? {} : { runMode: input.modeId }),
    },
    runProfileId: null,
    workspaceRef: prepared.parent.workspaceRef ?? null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  } satisfies ThreadInsert);
  let actor = await deps.actors.findByRef(deps.orgId, 'agent', prepared.target.id);
  if (actor === null) {
    actor = await deps.actors.create({
      orgId: deps.orgId,
      kind: 'agent',
      refId: prepared.target.id,
      displayName: prepared.target.name,
      handle: null,
      avatar: null,
      color: null,
      status: 'active',
      listed: true,
    });
  }
  await deps.threadMembers.ensure({
    orgId: deps.orgId,
    threadId,
    actorId: actor.id,
    role: 'member',
    joinedAt: now,
  });
  return threadId;
}
