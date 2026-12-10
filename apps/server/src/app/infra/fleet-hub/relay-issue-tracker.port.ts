import type {
  BoardRulePreview,
  EscalationIssuePreview,
  IssueNudgeResponse,
  Source,
  WorkerOrgOperation,
} from '@harnesys/contracts';
import {
  type BoardRuleInput,
  type BoardStatusInput,
  type CapabilityScope,
  type IssueAssignInput,
  type IssueAttachmentRecord,
  type IssueBoardCreateInput,
  type IssueBoardRecord,
  type IssueBoardUpdateInput,
  type IssueCommentRecord,
  type IssueCreateInput,
  type IssueDependencyType,
  type IssueDetail,
  type IssueEscalationFireInput,
  type IssueEscalationFireResult,
  type IssueEscalationPreviewInput,
  type IssueFireSuppression,
  type IssueLabelRecord,
  type IssueListFilter,
  type IssueMoveInput,
  type IssueRecord,
  type IssueSourceAttachmentInput,
  type IssueSourceSummary,
  type IssueTrackerPort,
  type IssueTransitionResult,
  type IssueUpdateInput,
  issueSourceSummaryOf,
  toIssueToolRow,
} from 'harnesys';
import { issueMoveBody } from '../runtime/packs/org-issue-payload.ts';
import { RelayBoardPort } from './relay-board.port.ts';
import { RelayIssueEscalation } from './relay-issue-escalation.ts';
import { filterRelayIssueList } from './relay-issue-list.ts';
import { RelayIssueOpsPort } from './relay-issue-ops.port.ts';
import { RelayLabelPort } from './relay-label.port.ts';
import {
  postWorkerOrgOperation,
  type RelayOperationClientDeps,
} from './relay-org-operation.client.ts';

export type RelayIssueTrackerDeps = RelayOperationClientDeps;

export class RelayIssueTrackerPort implements IssueTrackerPort {
  private readonly escalation: RelayIssueEscalation;
  private readonly board: RelayBoardPort;
  private readonly label: RelayLabelPort;
  private readonly ops: RelayIssueOpsPort;

  constructor(private readonly deps: RelayIssueTrackerDeps) {
    this.escalation = new RelayIssueEscalation((operation) => this.post(operation));
    this.board = new RelayBoardPort((operation) => this.post(operation));
    this.label = new RelayLabelPort((operation) => this.post(operation));
    this.ops = new RelayIssueOpsPort((operation) => this.post(operation));
  }

  async listBoards(_scope: CapabilityScope): Promise<IssueBoardRecord[]> {
    const res = (await this.post({ kind: 'issue.listBoards' })) as { items: IssueBoardRecord[] };
    return res.items;
  }

  async listSources(_scope: CapabilityScope): Promise<IssueSourceSummary[]> {
    const res = (await this.post({ kind: 'issue.listSources' })) as { sources: Source[] };
    return res.sources.map(issueSourceSummaryOf);
  }

  async list(_scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]> {
    const res = (await this.post({
      kind: 'issue.list',
      ...(filter?.boardId ? { boardId: filter.boardId } : {}),
      ...(filter?.assigneeActorId ? { assigneeActorId: filter.assigneeActorId } : {}),
      ...(filter?.assigneeKind ? { assigneeKind: filter.assigneeKind } : {}),
      ...(filter?.assigneeAgentId ? { assigneeAgentId: filter.assigneeAgentId } : {}),
      ...(filter?.includeArchived ? { includeArchived: true } : {}),
    })) as { items: IssueRecord[] };
    return filterRelayIssueList(res.items.map(toIssueToolRow), filter);
  }

  async get(_scope: CapabilityScope, issueId: string): Promise<IssueDetail> {
    const res = (await this.post({ kind: 'issue.get', issueId })) as IssueDetail;
    return {
      ...res,
      issue: toIssueToolRow(res.issue),
      subtasks: res.subtasks.map(toIssueToolRow),
    };
  }

  async create(_scope: CapabilityScope, input: IssueCreateInput): Promise<IssueTransitionResult> {
    const res = (await this.post({
      kind: 'issue.create',
      body: {
        boardId: input.boardId,
        title: input.title,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.statusKey ? { statusKey: input.statusKey } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
        ...(input.type ? { type: input.type } : {}),
        ...(input.labels ? { labels: input.labels } : {}),
        ...(input.assigneeActorId !== undefined ? { assigneeActorId: input.assigneeActorId } : {}),
        ...(input.assigneeAgentId !== undefined ? { assigneeAgentId: input.assigneeAgentId } : {}),
        ...(input.parentIssueId ? { parentIssueId: input.parentIssueId } : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
        ...(input.dependencies ? { dependencies: input.dependencies } : {}),
        ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
        ...(input.branch !== undefined ? { branch: input.branch } : {}),
        ...(input.worktreeOnStatus !== undefined
          ? { worktreeOnStatus: input.worktreeOnStatus }
          : {}),
      },
    })) as { issue: IssueRecord; fireSuppressed?: IssueFireSuppression };
    return {
      ...toIssueToolRow(res.issue),
      ...(res.fireSuppressed !== undefined ? { fireSuppressed: res.fireSuppressed } : {}),
    };
  }

  update(_scope: CapabilityScope, issueId: string, patch: IssueUpdateInput): Promise<IssueRecord> {
    return this.postRow({
      kind: 'issue.update',
      issueId,
      body: {
        ...(patch.boardId ? { boardId: patch.boardId } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.priority ? { priority: patch.priority } : {}),
        ...(patch.type ? { type: patch.type } : {}),
        ...(patch.labels ? { labels: patch.labels } : {}),
        ...(patch.assigneeActorId !== undefined ? { assigneeActorId: patch.assigneeActorId } : {}),
        ...(patch.assigneeAgentId !== undefined ? { assigneeAgentId: patch.assigneeAgentId } : {}),
        ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
        ...(patch.sourceId !== undefined ? { sourceId: patch.sourceId } : {}),
        ...(patch.branch !== undefined ? { branch: patch.branch } : {}),
        ...(patch.worktreeOnStatus !== undefined
          ? { worktreeOnStatus: patch.worktreeOnStatus }
          : {}),
      },
    });
  }

  archive(_scope: CapabilityScope, issueId: string, archived: boolean): Promise<IssueRecord> {
    return this.ops.archive(issueId, archived);
  }

  async move(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<IssueTransitionResult> {
    const moved = (await this.post({
      kind: 'issue.status',
      issueId,
      body: issueMoveBody(input),
    })) as IssueTransitionResult;
    if (input.comment) {
      await this.comment(scope, issueId, input.comment);
    }
    return toIssueToolRow(moved);
  }

  previewMove(
    _scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<BoardRulePreview> {
    return this.post({
      kind: 'issue.previewMove',
      issueId,
      body: issueMoveBody(input),
    }) as Promise<BoardRulePreview>;
  }

  async assign(
    _scope: CapabilityScope,
    issueId: string,
    input: IssueAssignInput,
  ): Promise<IssueTransitionResult> {
    const res = (await this.post({
      kind: 'issue.assign',
      issueId,
      body: {
        target: input.target,
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.stopActiveRun === true ? { stopActiveRun: true } : {}),
      },
    })) as { issue: IssueTransitionResult };
    return toIssueToolRow(res.issue);
  }

  previewEscalation(
    scope: CapabilityScope,
    issueId: string,
    input?: IssueEscalationPreviewInput,
  ): Promise<EscalationIssuePreview> {
    return this.escalation.preview(scope, issueId, input);
  }

  fireEscalation(
    scope: CapabilityScope,
    issueId: string,
    input: IssueEscalationFireInput,
  ): Promise<IssueEscalationFireResult> {
    return this.escalation.fire(scope, issueId, input);
  }

  nudge(_scope: CapabilityScope, issueId: string): Promise<IssueNudgeResponse> {
    return this.ops.nudge(issueId);
  }

  redispatch(_scope: CapabilityScope, issueId: string, agentId?: string): Promise<IssueRecord> {
    return this.ops.redispatch(issueId, agentId);
  }

  comment(_scope: CapabilityScope, issueId: string, body: string): Promise<IssueCommentRecord> {
    return this.ops.comment(issueId, body);
  }

  addDependency(
    _scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
    type?: IssueDependencyType,
  ): Promise<void> {
    return this.ops.addDependency(issueId, dependsOnIssueId, type);
  }

  removeDependency(
    _scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
  ): Promise<void> {
    return this.ops.removeDependency(issueId, dependsOnIssueId);
  }

  addSourceAttachment(
    _scope: CapabilityScope,
    issueId: string,
    input: IssueSourceAttachmentInput,
  ): Promise<IssueAttachmentRecord> {
    return this.ops.addSourceAttachment(issueId, input);
  }

  listLabels(_scope: CapabilityScope): Promise<IssueLabelRecord[]> {
    return this.label.list();
  }

  createLabel(
    _scope: CapabilityScope,
    input: { title: string; color?: string },
  ): Promise<IssueLabelRecord> {
    return this.label.create(input);
  }

  createBoard(_scope: CapabilityScope, input: IssueBoardCreateInput): Promise<IssueBoardRecord> {
    return this.board.createBoard(input);
  }

  updateBoard(
    _scope: CapabilityScope,
    boardId: string,
    patch: IssueBoardUpdateInput,
  ): Promise<IssueBoardRecord> {
    return this.board.updateBoard(boardId, patch);
  }

  deleteBoard(_scope: CapabilityScope, boardId: string): Promise<void> {
    return this.board.deleteBoard(boardId);
  }

  setBoardArchive(
    _scope: CapabilityScope,
    boardId: string,
    archived: boolean,
  ): Promise<IssueBoardRecord> {
    return this.board.setBoardArchive(boardId, archived);
  }

  addBoardStatus(
    _scope: CapabilityScope,
    boardId: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    return this.board.addBoardStatus(boardId, input);
  }

  updateBoardStatus(
    _scope: CapabilityScope,
    boardId: string,
    statusKey: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    return this.board.updateBoardStatus(boardId, statusKey, input);
  }

  removeBoardStatus(
    _scope: CapabilityScope,
    boardId: string,
    statusKey: string,
  ): Promise<IssueBoardRecord> {
    return this.board.removeBoardStatus(boardId, statusKey);
  }

  reorderBoardStatuses(
    _scope: CapabilityScope,
    boardId: string,
    order: string[],
  ): Promise<IssueBoardRecord> {
    return this.board.reorderBoardStatuses(boardId, order);
  }

  deleteLabel(_scope: CapabilityScope, labelId: string): Promise<void> {
    return this.label.delete(labelId);
  }

  saveBoardRule(
    _scope: CapabilityScope,
    boardId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<IssueBoardRecord> {
    return this.board.saveBoardRule(boardId, input, ruleId);
  }

  deleteBoardRule(_scope: CapabilityScope, boardId: string, ruleId: string): Promise<void> {
    return this.board.deleteBoardRule(boardId, ruleId);
  }

  private post(operation: WorkerOrgOperation): Promise<unknown> {
    return postWorkerOrgOperation(this.deps, operation);
  }

  private async postRow(operation: WorkerOrgOperation): Promise<IssueRecord> {
    return toIssueToolRow((await this.post(operation)) as IssueRecord);
  }
}
