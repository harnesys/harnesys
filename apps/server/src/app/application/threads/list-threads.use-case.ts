import { Injectable } from '@harnesys/brix';
import type { ListThreadsResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { runAttributionNamesOf } from './run-attribution.ts';
import { membersByThread, participantsOf, toThreadSummary } from './thread.helpers.ts';

export interface ListThreadsRequest {
  orgId: string;
  userId?: string;
}

@Injectable()
export class ListThreadsUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly users: UserRepository,
    private readonly nodes: NodeRepository,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: ListThreadsRequest): Promise<ListThreadsResponse> {
    return this.transactions.runInTransaction(request.orgId, async () => {
      const rows = await this.threads.listByOrg(request.orgId);
      const deps = {
        threadAgents: this.threadAgents,
        participants: this.participants,
        agents: this.agents,
      };
      const memberMap = await membersByThread(
        deps,
        request.orgId,
        rows.map((thread) => thread.id),
      );
      const activeByThread = new Map(
        (await this.threads.listActiveRuns(request.orgId)).map(
          (run) => [run.threadId, run] as const,
        ),
      );
      const names = await runAttributionNamesOf(this.users, this.nodes, request.orgId, [
        ...activeByThread.values(),
      ]);
      const ranThreadIds = await this.threads.threadIdsWithRuns(request.orgId);
      return {
        items: await Promise.all(
          rows.map(async (thread) =>
            toThreadSummary({
              thread,
              members: memberMap.get(thread.id) ?? [],
              participants: await participantsOf(deps, request.orgId, thread.id),
              active: activeByThread.get(thread.id) ?? null,
              names,
              bindingLocked: ranThreadIds.has(thread.id),
              userId: request.userId ?? null,
            }),
          ),
        ),
      };
    });
  }
}
