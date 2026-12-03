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
import {
  membersByThread,
  participantsByThread,
  type RunAttributionNames,
  toThreadSummary,
} from './thread.helpers.ts';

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
    const snapshot = await this.transactions.runInTransaction(request.orgId, async () => {
      const rows = await this.threads.listByOrg(request.orgId);
      const threadIds = rows.map((thread) => thread.id);
      const deps = {
        threadAgents: this.threadAgents,
        participants: this.participants,
        agents: this.agents,
      };
      const memberMap = await membersByThread(deps, request.orgId, threadIds);
      const participantMap = await participantsByThread(deps, request.orgId, threadIds);
      const activeByThread = new Map(
        (await this.threads.listActiveRuns(request.orgId)).map(
          (run) => [run.threadId, run] as const,
        ),
      );
      const ranThreadIds = await this.threads.threadIdsWithRuns(request.orgId);
      return { rows, memberMap, participantMap, activeByThread, ranThreadIds };
    });
    const names: RunAttributionNames = await runAttributionNamesOf(
      this.users,
      this.nodes,
      request.orgId,
      [...snapshot.activeByThread.values()],
    );
    return {
      items: snapshot.rows.map((thread) =>
        toThreadSummary({
          thread,
          members: snapshot.memberMap.get(thread.id) ?? [],
          participants: snapshot.participantMap.get(thread.id) ?? [],
          active: snapshot.activeByThread.get(thread.id) ?? null,
          names,
          bindingLocked: snapshot.ranThreadIds.has(thread.id),
          userId: request.userId ?? null,
        }),
      ),
    };
  }
}
