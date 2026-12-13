import type {
  BoardRulePreview,
  EscalationPolicySummary,
  WorkerOrgOperation,
} from '@harnesys/contracts';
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
import { DEFAULT_MAX_RUNS_PER_STATUS } from '../../application/issues/dispatch-run-cap.ts';

type PostOperation = (operation: WorkerOrgOperation) => Promise<unknown>;

export class RelayBoardPort implements BoardWatchdogPort {
  constructor(private readonly post: PostOperation) {}

  async createBoard(input: IssueBoardCreateInput): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.createBoard',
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
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async updateBoard(boardId: string, patch: IssueBoardUpdateInput): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.updateBoard',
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
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async deleteBoard(boardId: string): Promise<void> {
    await this.post({ kind: 'issue.deleteBoard', boardId });
  }

  async setBoardArchive(boardId: string, archived: boolean): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.archiveBoard',
      boardId,
      archived,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async addBoardStatus(boardId: string, input: BoardStatusInput): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.addBoardStatus',
      boardId,
      body: input,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async updateBoardStatus(
    boardId: string,
    statusKey: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.updateBoardStatus',
      boardId,
      statusKey,
      body: input,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async removeBoardStatus(boardId: string, statusKey: string): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.removeBoardStatus',
      boardId,
      statusKey,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async reorderBoardStatuses(boardId: string, order: string[]): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.reorderBoardStatuses',
      boardId,
      order,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  async saveBoardRule(
    boardId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<IssueBoardRecord> {
    const res = (await this.post({
      kind: 'issue.saveBoardRule',
      boardId,
      ...(ruleId !== undefined ? { ruleId } : {}),
      body: input,
    })) as { board: IssueBoardRecord };
    return res.board;
  }

  previewBoardRule(
    boardId: string,
    issueId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<BoardRulePreview> {
    return this.post({
      kind: 'issue.previewBoardRule',
      issueId,
      boardId,
      body: {
        rule: input,
        ...(ruleId !== undefined ? { ruleId } : {}),
      },
    }) as Promise<BoardRulePreview>;
  }

  async deleteBoardRule(boardId: string, ruleId: string): Promise<void> {
    await this.post({ kind: 'issue.deleteBoardRule', boardId, ruleId });
  }

  async setBoardWatchdog(
    _scope: CapabilityScope,
    boardId: string,
    input: BoardWatchdogSetInput,
    policyId?: string,
  ): Promise<EscalationPolicySummary> {
    const res = (await this.post({
      kind: 'issue.setBoardWatchdog',
      boardId,
      ...(policyId !== undefined ? { policyId } : {}),
      body: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        statuses: input.statuses,
        enabled: input.enabled ?? true,
        steps: input.steps,
      },
    })) as EscalationPolicySummary;
    return res;
  }
}
