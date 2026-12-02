import { Injectable } from '@harnesys/brix';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { requireAgent } from './agent.helpers.ts';

export interface DeleteAgentRequest {
  orgId: string;
  agentId: string;
}

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async execute(request: DeleteAgentRequest): Promise<void> {
    await requireAgent(this.agents, request.orgId, request.agentId);
    const threadIds = await this.threadAgents.listThreadIdsByAgent(request.orgId, request.agentId);
    const ownThreadIds: string[] = [];
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(request.orgId, threadId);
      if (!thread) {
        continue;
      }
      await this.cancelLiveRuns(request.orgId, threadId, request.agentId, thread.kind === 'group');
      if (thread.kind !== 'group') {
        ownThreadIds.push(threadId);
        continue;
      }
      const remaining = (await this.threadAgents.listByThread(request.orgId, threadId)).filter(
        (row) => row.agentId !== request.agentId,
      );
      if (remaining.length === 0) {
        ownThreadIds.push(threadId);
        continue;
      }
      if (thread.autoReplyAgentId === request.agentId) {
        await this.threads.patch(request.orgId, threadId, {
          autoReplyAgentId: remaining[0]?.agentId ?? null,
        });
      }
      await this.threadAgents.remove(request.orgId, threadId, request.agentId);
    }
    await this.threads.deleteMany(request.orgId, ownThreadIds);
    await this.clearDepartmentLead(request.orgId, request.agentId);
    await this.agents.delete(request.orgId, request.agentId);
  }

  private async clearDepartmentLead(orgId: string, agentId: string): Promise<void> {
    for (const department of await this.departments.list(orgId)) {
      if (department.leadAgentId === agentId) {
        await this.departments.update(orgId, department.id, { leadAgentId: null });
      }
    }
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
