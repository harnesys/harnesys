import type { EscalationPolicySummary } from '@harnesys/contracts';
import type {
  BoardRuleInput,
  BoardStatusInput,
  BoardWatchdogPort,
  BoardWatchdogSetInput,
  CapabilityScope,
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
} from 'harnesys';
import type { BoardOperationsDeps } from '../../../application/issues/board-operations.deps.ts';
import { DEFAULT_MAX_RUNS_PER_STATUS } from '../../../application/issues/dispatch-run-cap.ts';

export class OrgBoardPort implements BoardWatchdogPort {
  constructor(private readonly deps: BoardOperationsDeps) {}

  async createBoard(
    scope: CapabilityScope,
    input: IssueBoardCreateInput,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.createBoard.execute({
      orgId: scope.orgId,
      body: {
        name: input.name,
        template: input.template,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.maxRunsPerStatus !== undefined
          ? { maxRunsPerStatus: input.maxRunsPerStatus }
          : {}),
        ...(input.maxConcurrentRuns !== undefined
          ? { maxConcurrentRuns: input.maxConcurrentRuns }
          : {}),
      },
    });
    return res.board;
  }

  async updateBoard(
    scope: CapabilityScope,
    boardId: string,
    patch: IssueBoardUpdateInput,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.updateBoard.execute({
      orgId: scope.orgId,
      boardId,
      body: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
        ...(patch.maxRunsPerStatus !== undefined
          ? { maxRunsPerStatus: patch.maxRunsPerStatus ?? DEFAULT_MAX_RUNS_PER_STATUS }
          : {}),
        ...(patch.maxConcurrentRuns !== undefined
          ? { maxConcurrentRuns: patch.maxConcurrentRuns }
          : {}),
      },
    });
    return res.board;
  }

  async addBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.addBoardStatus.execute({
      orgId: scope.orgId,
      boardId,
      input,
    });
    return res.board;
  }

  async updateBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.updateBoardStatus.execute({
      orgId: scope.orgId,
      boardId,
      statusKey,
      input,
    });
    return res.board;
  }

  async removeBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.removeBoardStatus.execute({
      orgId: scope.orgId,
      boardId,
      statusKey,
    });
    return res.board;
  }

  async reorderBoardStatuses(
    scope: CapabilityScope,
    boardId: string,
    order: string[],
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.reorderBoardStatuses.execute({
      orgId: scope.orgId,
      boardId,
      order,
    });
    return res.board;
  }

  async deleteBoard(scope: CapabilityScope, boardId: string): Promise<void> {
    await this.deps.deleteBoard.execute({ orgId: scope.orgId, boardId });
  }

  async setBoardArchive(
    scope: CapabilityScope,
    boardId: string,
    archived: boolean,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.setBoardArchive.execute({
      orgId: scope.orgId,
      boardId,
      archived,
    });
    return res.board;
  }

  async saveBoardRule(
    scope: CapabilityScope,
    boardId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<IssueBoardRecord> {
    const res = await this.deps.saveBoardRule.execute({
      orgId: scope.orgId,
      boardId,
      ...(ruleId !== undefined ? { ruleId } : {}),
      actorAgentId: scope.agentId,
      input,
    });
    return res.board;
  }

  async deleteBoardRule(scope: CapabilityScope, boardId: string, ruleId: string): Promise<void> {
    await this.deps.removeBoardRule.execute({ orgId: scope.orgId, boardId, ruleId });
  }

  setBoardWatchdog(
    scope: CapabilityScope,
    boardId: string,
    input: BoardWatchdogSetInput,
    policyId?: string,
  ): Promise<EscalationPolicySummary> {
    return this.deps.setBoardWatchdog.execute({
      orgId: scope.orgId,
      boardId,
      actorAgentId: scope.agentId,
      ...(policyId === undefined ? {} : { policyId }),
      body: {
        ...(input.name === undefined ? {} : { name: input.name }),
        statuses: input.statuses,
        enabled: input.enabled ?? true,
        steps: input.steps,
      },
    });
  }
}
