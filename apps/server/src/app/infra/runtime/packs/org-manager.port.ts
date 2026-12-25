import type {
  CapabilityScope,
  IssueExportQuery,
  IssueExportResponse,
  ManagerPulse,
  ManagerUsageQuery,
  ManagerUsageReport,
  ManagerUsageRow,
} from 'harnesys';
import { ManagerObservationPort } from 'harnesys';
import { loadThreadRosters } from '../../../application/threads/thread-roster.helpers.ts';
import type { ExportIssuesUseCase } from '../../../application/usage/export-issues.use-case.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ApprovalStorePort } from '../../../domain/approval/approval-store.port.ts';
import type { IssueBoardRecord } from '../../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import { ManagerTailPort } from '../../../domain/manager/manager-tail.port.ts';
import { buildPulse } from '../../../domain/manager/pulse-math.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { isHiddenThreadKind } from '../../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../../domain/thread/thread-roster.ts';
import { localDayRange } from '../../../domain/usage/daily-budget.ts';
import { UsagePort } from '../../../domain/usage/usage-port.ts';

export interface OrgManagerDeps {
  agents: AgentRegistryPort;
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  usage: UsagePort;
  approvals: ApprovalStorePort;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  tail: ManagerTailPort;
  orgSettings: OrgSettingsPort;
  exportIssues: Pick<ExportIssuesUseCase, 'execute'>;
}

function closedStatusKeysByBoard(boards: IssueBoardRecord[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const board of boards) {
    map.set(
      board.id,
      new Set(
        board.statuses
          .filter((status) => status.category === 'finished' || status.category === 'cancelled')
          .map((status) => status.key),
      ),
    );
  }
  return map;
}

export class OrgManagerPort extends ManagerObservationPort {
  constructor(private readonly deps: OrgManagerDeps) {
    super();
  }

  async pulse(scope: CapabilityScope): Promise<ManagerPulse> {
    const agents = await this.deps.agents.list(scope.orgId);
    const threads = (await this.deps.threads.listByOrg(scope.orgId)).filter(
      (thread) => !isHiddenThreadKind(thread.kind) && (thread.archivedAt ?? null) === null,
    );
    const agentIdByThread = new Map<string, string>();
    const rosters = await loadThreadRosters(
      { members: this.deps.threadMembers, actors: this.deps.actors },
      scope.orgId,
      threads.map((thread) => thread.id),
    );
    for (const thread of threads) {
      const roster = rosters.get(thread.id);
      if (roster === undefined) {
        continue;
      }
      const agent = agentMembersOf(roster).at(0);
      if (agent !== undefined) {
        agentIdByThread.set(thread.id, agent.agentId);
      }
    }
    const range = localDayRange(
      (await this.deps.orgSettings.load(scope.orgId)).timezone,
      new Date(),
    );
    const spentByAgent = new Map(
      await Promise.all(
        agents.map(async (agent) => {
          const spent = await this.deps.usage.sumAgentDayCostUsd(
            scope.orgId,
            agent.id,
            range.startIso,
            range.endIso,
          );
          return [agent.id, spent] as const;
        }),
      ),
    );
    const pendingApprovals = (await this.deps.approvals.list(scope.orgId, { status: 'pending' }))
      .length;
    const closedKeysByBoard = closedStatusKeysByBoard(
      await this.deps.boards.listByOrg(scope.orgId),
    );
    const issues = await this.deps.issues.listByOrg(scope.orgId);
    const openIssues = issues
      .filter((issue) => issue.archivedAt === null)
      .filter((issue) => !closedKeysByBoard.get(issue.boardId)?.has(issue.statusKey)).length;
    return buildPulse({
      agents,
      threads,
      agentIdByThread,
      spentByAgent,
      pendingApprovals,
      openIssues,
      day: range.day,
    });
  }

  async usage(scope: CapabilityScope, query: ManagerUsageQuery): Promise<ManagerUsageReport> {
    const report = await this.deps.usage.report(scope.orgId, {
      orgId: scope.orgId,
      timezone: (await this.deps.orgSettings.load(scope.orgId)).timezone,
      ...(query.groupBy ? { groupBy: query.groupBy } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    });
    const agentNames =
      query.groupBy === 'agent'
        ? new Map(
            (await this.deps.agents.list(scope.orgId)).map((agent) => [
              agent.id,
              { name: agent.name, level: agent.level },
            ]),
          )
        : undefined;
    const rows: ManagerUsageRow[] = report.rows.map((row) => ({
      key: row.key,
      ...(agentNames && row.key !== null
        ? {
            name: agentNames.get(row.key)?.name ?? `(deleted agent ${row.key.slice(0, 8)})`,
            level: agentNames.get(row.key)?.level,
          }
        : {}),
      ...((query.groupBy === 'issue' || query.groupBy === 'workflow') && row.label !== null
        ? { name: row.label }
        : {}),
      ...(query.groupBy === 'run'
        ? {
            statusKey: row.statusKey ?? null,
            nodeId: row.nodeId ?? null,
            outcome: row.outcome ?? null,
            stopReason: row.stopReason ?? null,
          }
        : {}),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      costUsd: row.costUsd,
      unpriced: row.unpriced,
      zeroPriced: row.zeroPriced,
      runs: row.runs,
    }));
    return {
      rows,
      totalCostUsd: report.totals.costUsd,
      totalRuns: report.totals.runs,
    };
  }

  async exportIssues(
    scope: CapabilityScope,
    query: IssueExportQuery,
  ): Promise<IssueExportResponse> {
    return await this.deps.exportIssues.execute({
      orgId: scope.orgId,
      boardId: query.boardId,
      from: query.from,
      to: query.to,
      ...(query.statusKey === undefined ? {} : { statusKey: query.statusKey }),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      ...(query.offset === undefined ? {} : { offset: query.offset }),
    });
  }
}
