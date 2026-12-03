import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { assertAgentWriteAccess, requireAgent } from './agent.helpers.ts';

export interface DeleteAgentRequest {
  orgId: string;
  agentId: string;
  principal?: Principal | null;
}

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly actorPort: ActorDirectoryPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly transactions: OrgTransactionPort,
    private readonly assignments: AssignmentService,
  ) {}

  async execute(request: DeleteAgentRequest): Promise<void> {
    assertAgentWriteAccess(request.principal, request.orgId);
    await requireAgent(this.agents, request.orgId, request.agentId);
    const agentActor = await this.actorPort.findByRef(request.orgId, 'agent', request.agentId);
    if (agentActor !== null) {
      await this.assignments.departActor({
        orgId: request.orgId,
        actorId: agentActor.id,
      });
    }
    const allActors = await this.actorPort.listAll(request.orgId);
    const actorById = new Map(allActors.map((actor) => [actor.id, actor] as const));
    const threadIds =
      agentActor === null
        ? []
        : await this.threadMembers.listThreadIdsByActor(request.orgId, agentActor.id);
    const ownThreadIds: string[] = [];
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(request.orgId, threadId);
      if (!thread) {
        continue;
      }
      await this.cancelLiveRuns(request.orgId, threadId, request.agentId, thread.kind === 'group');
      if (thread.kind !== 'group' || agentActor === null) {
        ownThreadIds.push(threadId);
        continue;
      }
      const remaining = (await this.threadMembers.listByThread(request.orgId, threadId)).filter(
        (row) => row.actorId !== agentActor.id,
      );
      const remainingAgents = remaining.flatMap((row) => {
        const actor = actorById.get(row.actorId);
        return actor?.kind === 'agent' ? [actor] : [];
      });
      if (thread.autoReplyAgentId === request.agentId) {
        await this.threads.patch(request.orgId, threadId, {
          autoReplyAgentId: remainingAgents[0]?.refId ?? null,
        });
      }
      await this.threadMembers.remove(request.orgId, threadId, agentActor.id);
    }
    await this.threads.deleteMany(request.orgId, ownThreadIds);
    await this.transactions.runInTransaction(request.orgId, async () => {
      const actor = await this.actorPort.findByRef(request.orgId, 'agent', request.agentId);
      if (actor !== null) {
        await this.memberships.removeActor(request.orgId, actor.id);
      }
      await this.agents.delete(request.orgId, request.agentId);
      await this.actorDirectory.afterAgentRemoval(request.orgId, request.agentId);
    });
  }

  private async cancelLiveRuns(
    orgId: string,
    threadId: string,
    agentId: string,
    onlyOwnRun: boolean,
  ): Promise<void> {
    const lifecycle = await this.executor.lifecycle(orgId);
    const active = await lifecycle.activeByThread(threadId);
    if (!active) {
      return;
    }
    if (onlyOwnRun && active.agentId !== agentId) {
      return;
    }
    try {
      await this.executor.cancel(orgId, active.runId);
    } catch {
      // best-effort: deletion must proceed even if the run is already gone
    }
  }
}
