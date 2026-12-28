import { Injectable } from '@harnesys/brix';
import { RUN_NON_TERMINAL, type RunLifecycleStore, type RunRecord } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { TriggerInstanceRow } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import {
  AgentConflictException,
  AgentHasActiveRunException,
} from '../../domain/agent/agent.error.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { departAgentActor } from '../actors/agent-actor-sync.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { ThreadAutomationService } from '../threads/thread-automation.service.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';

export type AgentDeletionActiveRuns = 'cancel' | 'refuse';

export interface AgentActorThreads {
  ownThreadIds: string[];
  groupThreadIds: string[];
}

export interface AgentDeletionImpact {
  ownThreads: number;
  groupThreads: number;
  activeRuns: number;
}

export interface DeleteAgentInput {
  orgId: string;
  agentId: string;
  activeRuns: AgentDeletionActiveRuns;
}

@Injectable()
export class AgentDeletionService {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly transactions: OrgTransactionPort,
    private readonly assignments: AssignmentService,
    private readonly threadDepartures: ThreadDepartureService,
    private readonly threadAutomations: ThreadAutomationService,
    private readonly executor: LocalExecutorPort,
  ) {}

  async delete(input: DeleteAgentInput): Promise<void> {
    const agent = await this.agents.findById(input.orgId, input.agentId);
    const actor = await this.actors.findByRef(input.orgId, 'agent', input.agentId);
    if (agent === undefined && (actor === null || actor.status === 'departed')) {
      return;
    }
    const actorThreads =
      actor === null
        ? { ownThreadIds: [], groupThreadIds: [] }
        : await this.classifyThreads(
            input.orgId,
            await this.threadMembers.listThreadIdsByActor(input.orgId, actor.id),
          );
    const lifecycle = await this.executor.lifecycle(input.orgId);
    await this.guardActiveRuns(input, actorThreads.ownThreadIds, lifecycle);
    const pausedAutomations = await this.transactions.runInTransaction(input.orgId, async () => {
      await this.threads.lockForDeletion(input.orgId, input.agentId, actorThreads.ownThreadIds);
      await this.assertNoBlockingRuns(input.agentId, actorThreads.ownThreadIds, lifecycle);
      if (actor !== null) {
        await this.assignments.departActor({ orgId: input.orgId, actorId: actor.id });
      }
      const paused = await this.cleanThreads(
        input.orgId,
        input.agentId,
        actor?.id ?? null,
        actorThreads,
      );
      const currentActor = await this.actors.findByRef(input.orgId, 'agent', input.agentId);
      if (currentActor !== null) {
        await this.memberships.removeActor(input.orgId, currentActor.id);
      }
      const currentAgent = await this.agents.findById(input.orgId, input.agentId);
      if (currentAgent !== undefined) {
        await this.agents.delete(input.orgId, input.agentId);
      }
      await departAgentActor(this.actors, input.orgId, input.agentId);
      return paused;
    });
    await this.threadAutomations.stopPaused(input.orgId, pausedAutomations);
  }

  async impact(orgId: string, agentId: string): Promise<AgentDeletionImpact> {
    const actor = await this.actors.findByRef(orgId, 'agent', agentId);
    const actorThreads =
      actor === null
        ? { ownThreadIds: [], groupThreadIds: [] }
        : await this.classifyThreads(
            orgId,
            await this.threadMembers.listThreadIdsByActor(orgId, actor.id),
          );
    const lifecycle = await this.executor.lifecycle(orgId);
    const activeRuns = await this.ownActiveRunTree(lifecycle, agentId);
    return {
      ownThreads: actorThreads.ownThreadIds.length,
      groupThreads: actorThreads.groupThreadIds.length,
      activeRuns: activeRuns.size,
    };
  }

  private async classifyThreads(
    orgId: string,
    threadIds: readonly string[],
  ): Promise<AgentActorThreads> {
    const ownThreadIds: string[] = [];
    const groupThreadIds: string[] = [];
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined) {
        continue;
      }
      if (thread.kind === 'group') {
        groupThreadIds.push(threadId);
      } else {
        ownThreadIds.push(threadId);
      }
    }
    return { ownThreadIds, groupThreadIds };
  }

  private async guardActiveRuns(
    input: DeleteAgentInput,
    ownThreadIds: readonly string[],
    lifecycle: RunLifecycleStore,
  ): Promise<void> {
    const ownTree = await this.ownActiveRunTree(lifecycle, input.agentId);
    await this.assertNoForeignRuns(lifecycle, ownThreadIds, ownTree, input.agentId);
    if (ownTree.size === 0) {
      return;
    }
    if (input.activeRuns === 'refuse') {
      throw new AgentHasActiveRunException(input.agentId, [...ownTree.keys()]);
    }
    for (const run of ownTree.values()) {
      try {
        await this.executor.cancel(input.orgId, run.runId);
      } catch {
        // best-effort: the retry below decides whether the run is really gone
      }
    }
    const remainingTree = await this.ownActiveRunTree(lifecycle, input.agentId);
    for (const runId of ownTree.keys()) {
      const run = await lifecycle.get(runId);
      if (run !== null && RUN_NON_TERMINAL.includes(run.status)) {
        remainingTree.set(runId, run);
      }
    }
    await this.assertNoForeignRuns(lifecycle, ownThreadIds, remainingTree, input.agentId);
    if (remainingTree.size > 0) {
      throw new AgentHasActiveRunException(input.agentId, [...remainingTree.keys()]);
    }
  }

  private async assertNoBlockingRuns(
    agentId: string,
    ownThreadIds: readonly string[],
    lifecycle: RunLifecycleStore,
  ): Promise<void> {
    const ownTree = await this.ownActiveRunTree(lifecycle, agentId);
    await this.assertNoForeignRuns(lifecycle, ownThreadIds, ownTree, agentId);
    if (ownTree.size > 0) {
      throw new AgentHasActiveRunException(agentId, [...ownTree.keys()]);
    }
  }

  private async ownActiveRunTree(
    lifecycle: RunLifecycleStore,
    agentId: string,
  ): Promise<Map<string, RunRecord>> {
    const tree = new Map<string, RunRecord>();
    for (const run of await lifecycle.listActiveByAgent(agentId)) {
      await this.collectActiveRunTree(lifecycle, run.runId, tree);
    }
    return tree;
  }

  private async collectActiveRunTree(
    lifecycle: RunLifecycleStore,
    runId: string,
    tree: Map<string, RunRecord>,
  ): Promise<void> {
    if (tree.has(runId)) {
      return;
    }
    const run = await lifecycle.get(runId);
    if (run === null || !RUN_NON_TERMINAL.includes(run.status)) {
      return;
    }
    tree.set(runId, run);
    for (const child of await lifecycle.childrenByParent(runId)) {
      await this.collectActiveRunTree(lifecycle, child.runId, tree);
    }
  }

  private async assertNoForeignRuns(
    lifecycle: RunLifecycleStore,
    ownThreadIds: readonly string[],
    ownTree: ReadonlyMap<string, RunRecord>,
    agentId: string,
  ): Promise<void> {
    if (ownThreadIds.length === 0) {
      return;
    }
    const active = await lifecycle.listActiveByThreads(ownThreadIds);
    const conflict = active.find((run) => !ownTree.has(run.runId));
    if (conflict !== undefined) {
      throw new AgentConflictException(
        `Cannot delete agent ${agentId}: thread ${conflict.threadId} has an active run ${conflict.runId} that is not part of the agent run tree; stop that run in its thread and retry`,
      );
    }
  }

  private async cleanThreads(
    orgId: string,
    agentId: string,
    actorId: string | null,
    actorThreads: AgentActorThreads,
  ): Promise<TriggerInstanceRow[]> {
    if (actorId !== null) {
      await this.threadDepartures.departActor(orgId, actorId);
    }
    for (const threadId of actorThreads.groupThreadIds) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread !== undefined && thread.autoReplyAgentId === agentId) {
        await this.threads.patch(orgId, threadId, {
          autoReplyAgentId: await this.nextAutoReplyAgent(orgId, threadId, agentId),
        });
        await this.threadDepartures.publishCurrent(orgId, threadId);
      }
    }
    await this.threads.deleteMany(orgId, [...actorThreads.ownThreadIds]);
    return await this.threadAutomations.disableForAgentDeletion(orgId, {
      removedThreadIds: actorThreads.ownThreadIds,
      groupThreadIds: actorThreads.groupThreadIds,
      deletedAgentId: agentId,
    });
  }

  private async nextAutoReplyAgent(
    orgId: string,
    threadId: string,
    departingAgentId: string,
  ): Promise<string | null> {
    const members = await this.threadMembers.listByThread(orgId, threadId);
    const actorIds = new Set(members.map((member) => member.actorId));
    for (const actor of await this.actors.listAll(orgId)) {
      if (actor.kind !== 'agent' || actor.status !== 'active' || !actor.listed) {
        continue;
      }
      if (actor.refId === departingAgentId || !actorIds.has(actor.id)) {
        continue;
      }
      const agent = await this.agents.findById(orgId, actor.refId);
      if (agent?.status === 'active') {
        return actor.refId;
      }
    }
    return null;
  }
}
