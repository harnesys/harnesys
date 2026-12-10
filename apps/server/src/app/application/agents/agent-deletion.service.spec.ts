import { describe, expect, test } from 'bun:test';
import { RUN_NON_TERMINAL, type RunRecord } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import {
  AgentConflictException,
  AgentHasActiveRunException,
} from '../../domain/agent/agent.error.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { MemoryActorStore, NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { MemoryAgents, memoryAgent } from '../threads/agent.fakes.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { ThreadAudienceResolver } from '../threads/thread-audience.resolver.ts';
import { fakeThreadAutomations } from '../threads/thread-automation.fakes.ts';
import { stubThreadBroadcastNotifier } from '../threads/thread-broadcast.fakes.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';
import { AgentDeletionService } from './agent-deletion.service.ts';

const ORG = 'org-1';

const NOW = '2026-01-01T00:00:00.000Z';
class ActiveThreads extends MemoryThreads {
  readonly active = new Map<string, RunRecord>();
  onLock?: () => void;
  override async lockForDeletion(): Promise<void> {
    this.onLock?.();
  }
}
function actorOf(id: string, refId: string, parts: Partial<ActorRecord> = {}): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind: 'agent',
    refId,
    displayName: refId,
    handle: refId,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}
function runOf(agentId: string, threadId: string, parts: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: crypto.randomUUID(),
    threadId,
    agentId,
    status: 'running',
    attempt: 1,
    leaseEpoch: 0,
    lastSeq: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

interface BuildOptions {
  runs?: RunRecord[];
  stopOnCancel?: boolean;
  transactions?: OrgTransactionPort;
}
function build(options: BuildOptions = {}) {
  const agents = new MemoryAgents();
  agents.seed(memoryAgent({ id: 'agent-1' }));
  agents.seed(memoryAgent({ id: 'agent-2' }));
  const actors = new MemoryActorStore();
  actors.rows.set(`${ORG}:agent:agent-1`, actorOf('actor-1', 'agent-1'));
  actors.rows.set(`${ORG}:agent:agent-2`, actorOf('actor-2', 'agent-2'));
  const threads = new ActiveThreads();
  for (const run of options.runs ?? []) {
    threads.active.set(run.runId, run);
  }
  const members = new MemoryThreadMembers();
  const assignmentDepartures: string[] = [];
  const membershipRemovals: string[] = [];
  const cancelled: string[] = [];
  const lifecycle = {
    get: async (runId: string) => threads.active.get(runId) ?? null,
    listActiveByAgent: async (agentId: string) =>
      [...threads.active.values()].filter(
        (run) => run.agentId === agentId && RUN_NON_TERMINAL.includes(run.status),
      ),
    listActiveByThreads: async (threadIds: readonly string[]) => {
      const ids = new Set(threadIds);
      return [...threads.active.values()].filter(
        (run) => ids.has(run.threadId) && RUN_NON_TERMINAL.includes(run.status),
      );
    },
    childrenByParent: async (parentRunId: string) =>
      [...threads.active.values()].filter((run) => run.parentRunId === parentRunId),
  };
  const service = new AgentDeletionService(
    agents,
    actors,
    members,
    threads,
    {
      removeActor: async (_orgId: string, actorId: string) => {
        membershipRemovals.push(actorId);
        return 1;
      },
    } as never,
    options.transactions ?? directTransactions(),
    {
      departActor: async ({ actorId }: { actorId: string }) => {
        assignmentDepartures.push(actorId);
        return { actorId, issueIds: [] };
      },
    } as never,
    new ThreadDepartureService(
      threads,
      members,
      actors,
      new ThreadAudienceResolver(threads, members, new NullActorLogger()),
      stubThreadBroadcastNotifier(),
    ),
    fakeThreadAutomations(),
    {
      lifecycle: async () => lifecycle,
      cancel: async (_orgId: string, runId: string) => {
        cancelled.push(runId);
        if (options.stopOnCancel !== false) {
          stopRun(threads.active, runId);
        }
        return { ok: true };
      },
    } as never,
  );
  return {
    service,
    agents,
    actors,
    threads,
    members,
    assignmentDepartures,
    membershipRemovals,
    cancelled,
  };
}
function stopRun(active: Map<string, RunRecord>, runId: string): void {
  const removed = new Set([runId]);
  for (const run of active.values()) {
    if (run.parentRunId !== undefined && removed.has(run.parentRunId)) {
      removed.add(run.runId);
    }
  }
  for (const id of removed) {
    active.delete(id);
  }
}
async function addMember(
  members: MemoryThreadMembers,
  threadId: string,
  actorId: string,
): Promise<void> {
  await members.ensure({
    orgId: ORG,
    threadId,
    actorId,
    role: 'member',
    joinedAt: NOW,
  });
}

describe('AgentDeletionService', () => {
  test('deletes the full agent cascade', async () => {
    const h = build();
    h.threads.seed(
      memoryThread({ id: 'group-1', orgId: ORG, kind: 'group', autoReplyAgentId: 'agent-1' }),
    );
    await addMember(h.members, 'group-1', 'actor-1');
    await addMember(h.members, 'group-1', 'actor-2');
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' });
    expect(h.assignmentDepartures).toEqual(['actor-1']);
    expect(h.membershipRemovals).toEqual(['actor-1']);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeUndefined();
    expect(await h.actors.findByRef(ORG, 'agent', 'agent-1')).toMatchObject({
      status: 'departed',
    });
    expect(await h.threads.findById(ORG, 'chat-1')).toBeUndefined();
    expect(await h.threads.findById(ORG, 'group-1')).toMatchObject({
      autoReplyAgentId: 'agent-2',
    });
    expect((await h.members.listByThread(ORG, 'group-1')).map((row) => row.actorId)).toEqual([
      'actor-2',
    ]);
  });
  test('refuses to delete while the agent has an active run', async () => {
    const h = build({ runs: [runOf('agent-1', 'chat-1', { runId: 'run-1' })] });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' }),
    ).rejects.toBeInstanceOf(AgentHasActiveRunException);
    expect(h.assignmentDepartures).toEqual([]);
    expect(h.membershipRemovals).toEqual([]);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
    expect(await h.actors.findByRef(ORG, 'agent', 'agent-1')).toMatchObject({ status: 'active' });
    expect(await h.threads.findById(ORG, 'chat-1')).toBeDefined();
  });
  test('refuses to delete while an active child run has a terminal parent', async () => {
    const h = build({
      runs: [
        runOf('agent-2', 'group-1', { runId: 'run-parent', status: 'completed' }),
        runOf('agent-1', 'group-1', { runId: 'run-child', parentRunId: 'run-parent' }),
      ],
    });
    h.threads.seed(memoryThread({ id: 'group-1', orgId: ORG, kind: 'group' }));
    await addMember(h.members, 'group-1', 'actor-1');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' }),
    ).rejects.toBeInstanceOf(AgentHasActiveRunException);
    expect(h.cancelled).toEqual([]);
    expect(h.membershipRemovals).toEqual([]);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
    expect(await h.threads.findById(ORG, 'group-1')).toBeDefined();
  });
  test('refuses a non-group thread with a foreign active child under a terminal parent', async () => {
    const h = build({
      runs: [
        runOf('agent-2', 'chat-1', { runId: 'run-parent', status: 'completed' }),
        runOf('agent-2', 'chat-1', { runId: 'run-foreign-child', parentRunId: 'run-parent' }),
      ],
    });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await addMember(h.members, 'chat-1', 'actor-2');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' }),
    ).rejects.toBeInstanceOf(AgentConflictException);
    expect(h.cancelled).toEqual([]);
    expect(h.assignmentDepartures).toEqual([]);
    expect(h.membershipRemovals).toEqual([]);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
    expect(await h.threads.findById(ORG, 'chat-1')).toBeDefined();
  });
  test('refuses a non-group thread with another agent active run', async () => {
    const h = build({ runs: [runOf('agent-2', 'chat-1', { runId: 'run-other' })] });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await addMember(h.members, 'chat-1', 'actor-2');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' }),
    ).rejects.toBeInstanceOf(AgentConflictException);
    expect(h.cancelled).toEqual([]);
    expect(h.assignmentDepartures).toEqual([]);
    expect(h.membershipRemovals).toEqual([]);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
    expect(await h.threads.findById(ORG, 'chat-1')).toBeDefined();
  });
  test('re-checks active runs after locking the deletion scope', async () => {
    const h = build();
    h.threads.onLock = () => {
      h.threads.active.set('run-late', runOf('agent-1', 'chat-1', { runId: 'run-late' }));
    };
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' }),
    ).rejects.toBeInstanceOf(AgentHasActiveRunException);
    expect(h.membershipRemovals).toEqual([]);
    expect(h.assignmentDepartures).toEqual([]);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
    expect(await h.threads.findById(ORG, 'chat-1')).toBeDefined();
  });
  test('cancels a top-level run and proceeds only after it stopped', async () => {
    const h = build({ runs: [runOf('agent-1', 'chat-1', { runId: 'run-1' })] });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' });
    expect(h.cancelled).toEqual(['run-1']);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeUndefined();
  });
  test('cancels the whole own run tree including child runs', async () => {
    const h = build({
      runs: [
        runOf('agent-1', 'chat-1', { runId: 'run-parent' }),
        runOf('agent-2', 'chat-1', { runId: 'run-child', parentRunId: 'run-parent' }),
        runOf('agent-2', 'chat-1', { runId: 'run-grandchild', parentRunId: 'run-child' }),
      ],
    });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' });
    expect(h.cancelled.sort()).toEqual(['run-child', 'run-grandchild', 'run-parent']);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeUndefined();
  });
  test('refuses when cancel does not stop the run', async () => {
    const h = build({
      runs: [runOf('agent-1', 'chat-1')],
      stopOnCancel: false,
    });
    h.threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(h.members, 'chat-1', 'actor-1');
    await expect(
      h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' }),
    ).rejects.toBeInstanceOf(AgentHasActiveRunException);
    expect(await h.agents.findById(ORG, 'agent-1')).toBeDefined();
  });
  test('auto-reply replacement picks an active listed agent member or null', async () => {
    const h = build();
    h.agents.seed(memoryAgent({ id: 'agent-4' }));
    h.agents.seed(memoryAgent({ id: 'agent-5' }));
    h.actors.rows.set(
      `${ORG}:agent:agent-3`,
      actorOf('actor-3', 'agent-3', { status: 'inactive' }),
    );
    h.actors.rows.set(`${ORG}:agent:agent-4`, actorOf('actor-4', 'agent-4'));
    h.actors.rows.set(`${ORG}:agent:agent-5`, actorOf('actor-5', 'agent-5', { listed: false }));
    h.actors.rows.set(
      `${ORG}:agent:agent-2`,
      actorOf('actor-2', 'agent-2', { status: 'departed' }),
    );
    h.threads.seed(
      memoryThread({ id: 'group-1', orgId: ORG, kind: 'group', autoReplyAgentId: 'agent-1' }),
    );
    h.threads.seed(
      memoryThread({ id: 'group-2', orgId: ORG, kind: 'group', autoReplyAgentId: 'agent-1' }),
    );
    for (const actorId of ['actor-1', 'actor-2', 'actor-3', 'actor-4', 'actor-5']) {
      await addMember(h.members, 'group-1', actorId);
    }
    for (const actorId of ['actor-1', 'actor-2', 'actor-3']) {
      await addMember(h.members, 'group-2', actorId);
    }
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' });
    expect(await h.threads.findById(ORG, 'group-1')).toMatchObject({
      autoReplyAgentId: 'agent-4',
    });
    expect(await h.threads.findById(ORG, 'group-2')).toMatchObject({
      autoReplyAgentId: null,
    });
  });
  test('is idempotent when the agent row is gone but the actor remains', async () => {
    const h = build();
    await h.agents.delete(ORG, 'agent-1');
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' });
    await h.service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'refuse' });
    expect(await h.actors.findByRef(ORG, 'agent', 'agent-1')).toMatchObject({
      status: 'departed',
    });
    expect(h.membershipRemovals).toEqual(['actor-1']);
  });
});
