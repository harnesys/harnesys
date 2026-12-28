import type {
  BoardRulePreview,
  EscalationIssuePreview,
  IssueVerdictResult,
} from '@harnesys/contracts';
import type {
  BoardRuleInput,
  BoardStatusInput,
  CapabilityScope,
  IssueAssignInput,
  IssueAttachmentRecord,
  IssueBoardCreateInput,
  IssueBoardRecord,
  IssueBoardUpdateInput,
  IssueCommentRecord,
  IssueCreateInput,
  IssueDependencyType,
  IssueDetail,
  IssueEscalationFireInput,
  IssueEscalationFireResult,
  IssueEscalationPreviewInput,
  IssueLabelRecord,
  IssueListFilter,
  IssueMoveInput,
  IssueNudgeResult,
  IssueRecord,
  IssueRedispatchResult,
  IssueSourceAttachmentInput,
  IssueSourceSummary,
  IssueTrackerPort,
  IssueTransitionResult,
  IssueUpdateInput,
  IssueVerdictInput,
} from 'harnesys';
import { OrgBoardPort } from './org-board.port.ts';
import type { OrgIssueDeps } from './org-issue.deps.ts';
import { addIssueCommentAsAgent } from './org-issue-comment.ts';
import { OrgIssueEscalation } from './org-issue-escalation.ts';
import { issueMoveBody } from './org-issue-payload.ts';
import { getIssueForTool, listIssuesForTool, listSourcesForTool } from './org-issue-read.ts';
import type { OrgIssuePortOptions } from './org-issue-scope.ts';
import { sourceLabels } from './org-issue-scope.ts';
import { toToolIssue } from './org-issue-tool-mappers.ts';
import {
  addAttachmentForTool,
  assignIssueForTool,
  createIssueForTool,
  moveIssueForTool,
  nudgeIssueForTool,
  redispatchIssueForTool,
  updateIssueForTool,
} from './org-issue-write.ts';

export type { OrgIssueDeps } from './org-issue.deps.ts';
export type { OrgIssuePortOptions } from './org-issue-scope.ts';

export class OrgIssuePort implements IssueTrackerPort {
  private readonly escalation: OrgIssueEscalation;
  private readonly board: OrgBoardPort;

  constructor(
    private readonly deps: OrgIssueDeps,
    private readonly options: OrgIssuePortOptions = {},
  ) {
    this.escalation = new OrgIssueEscalation(deps.escalateIssue);
    this.board = new OrgBoardPort(deps);
  }

  async listBoards(scope: CapabilityScope): Promise<IssueBoardRecord[]> {
    return (await this.deps.listBoards.execute(scope.orgId)).items;
  }

  listSources(scope: CapabilityScope): Promise<IssueSourceSummary[]> {
    return listSourcesForTool(this.deps, this.options, scope);
  }

  list(scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]> {
    return listIssuesForTool(this.deps, scope, filter);
  }

  get(
    scope: CapabilityScope,
    issueId: string,
    options?: { statusKey?: string },
  ): Promise<IssueDetail> {
    return getIssueForTool(this.deps, scope, issueId, options?.statusKey);
  }

  create(scope: CapabilityScope, input: IssueCreateInput): Promise<IssueTransitionResult> {
    return createIssueForTool(this.deps, this.options, scope, input);
  }

  update(scope: CapabilityScope, issueId: string, patch: IssueUpdateInput): Promise<IssueRecord> {
    return updateIssueForTool(this.deps, this.options, scope, issueId, patch);
  }

  async archive(scope: CapabilityScope, issueId: string, archived: boolean): Promise<IssueRecord> {
    const sources = await sourceLabels(this.deps, scope);
    return toToolIssue(
      (await this.deps.setIssueArchive.execute({ orgId: scope.orgId, issueId, archived })).issue,
      sources,
    );
  }

  move(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<IssueTransitionResult> {
    return moveIssueForTool(this.deps, scope, issueId, input);
  }

  async previewMove(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<BoardRulePreview> {
    const res = await this.deps.previewBoardRules.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
      ...issueMoveBody(input),
    });
    return res.preview;
  }

  previewBoardRule(
    scope: CapabilityScope,
    boardId: string,
    issueId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<BoardRulePreview> {
    return this.deps.previewBoardRules
      .execute({
        orgId: scope.orgId,
        boardId,
        issueId,
        actorAgentId: scope.agentId,
        rule: input,
        ...(ruleId !== undefined ? { ruleId } : {}),
      })
      .then((res) => res.preview);
  }

  assign(
    scope: CapabilityScope,
    issueId: string,
    input: IssueAssignInput,
  ): Promise<IssueTransitionResult> {
    return assignIssueForTool(this.deps, scope, issueId, input);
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

  nudge(scope: CapabilityScope, issueId: string): Promise<IssueNudgeResult> {
    return nudgeIssueForTool(this.deps, scope, issueId);
  }

  redispatch(
    scope: CapabilityScope,
    issueId: string,
    agentId?: string,
  ): Promise<IssueRedispatchResult> {
    return redispatchIssueForTool(this.deps, scope, issueId, agentId);
  }

  comment(scope: CapabilityScope, issueId: string, body: string): Promise<IssueCommentRecord> {
    return addIssueCommentAsAgent(this.deps.addComment, scope, issueId, body);
  }

  recordVerdict(
    scope: CapabilityScope,
    issueId: string,
    input: IssueVerdictInput,
  ): Promise<IssueVerdictResult> {
    return this.deps.recordIssueVerdict.execute({
      orgId: scope.orgId,
      issueId,
      runId: input.runId,
      actorAgentId: scope.agentId,
      body: {
        issueId,
        verdict: input.verdict,
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
    });
  }

  async addDependency(
    scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
    type?: IssueDependencyType,
  ): Promise<void> {
    await this.deps.addDependency.execute({
      orgId: scope.orgId,
      issueId,
      body: { dependsOnIssueId, ...(type ? { type } : {}) },
    });
  }

  async removeDependency(
    scope: CapabilityScope,
    issueId: string,
    dependsOnIssueId: string,
  ): Promise<void> {
    await this.deps.removeDependency.execute({ orgId: scope.orgId, issueId, dependsOnIssueId });
  }

  addSourceAttachment(
    scope: CapabilityScope,
    issueId: string,
    input: IssueSourceAttachmentInput,
  ): Promise<IssueAttachmentRecord> {
    return addAttachmentForTool(this.deps, this.options, scope, issueId, input);
  }

  async listLabels(scope: CapabilityScope): Promise<IssueLabelRecord[]> {
    return (await this.deps.listLabels.execute(scope.orgId)).items;
  }

  async createLabel(
    scope: CapabilityScope,
    input: { title: string; color?: string },
  ): Promise<IssueLabelRecord> {
    const res = await this.deps.createLabel.execute({
      orgId: scope.orgId,
      body: { title: input.title, ...(input.color ? { color: input.color } : {}) },
    });
    return res.label;
  }

  createBoard(scope: CapabilityScope, input: IssueBoardCreateInput): Promise<IssueBoardRecord> {
    return this.board.createBoard(scope, input);
  }

  updateBoard(
    scope: CapabilityScope,
    boardId: string,
    patch: IssueBoardUpdateInput,
  ): Promise<IssueBoardRecord> {
    return this.board.updateBoard(scope, boardId, patch);
  }

  addBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    return this.board.addBoardStatus(scope, boardId, input);
  }

  updateBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
    input: BoardStatusInput,
  ): Promise<IssueBoardRecord> {
    return this.board.updateBoardStatus(scope, boardId, statusKey, input);
  }

  removeBoardStatus(
    scope: CapabilityScope,
    boardId: string,
    statusKey: string,
  ): Promise<IssueBoardRecord> {
    return this.board.removeBoardStatus(scope, boardId, statusKey);
  }

  reorderBoardStatuses(
    scope: CapabilityScope,
    boardId: string,
    order: string[],
  ): Promise<IssueBoardRecord> {
    return this.board.reorderBoardStatuses(scope, boardId, order);
  }

  deleteBoard(scope: CapabilityScope, boardId: string): Promise<void> {
    return this.board.deleteBoard(scope, boardId);
  }

  setBoardArchive(scope: CapabilityScope, boardId: string, archived: boolean) {
    return this.board.setBoardArchive(scope, boardId, archived);
  }

  deleteLabel(scope: CapabilityScope, labelId: string): Promise<void> {
    return this.deps.deleteLabel.execute({ orgId: scope.orgId, labelId });
  }

  saveBoardRule(
    scope: CapabilityScope,
    boardId: string,
    input: BoardRuleInput,
    ruleId?: string,
  ): Promise<IssueBoardRecord> {
    return this.board.saveBoardRule(scope, boardId, input, ruleId);
  }

  deleteBoardRule(scope: CapabilityScope, boardId: string, ruleId: string): Promise<void> {
    return this.board.deleteBoardRule(scope, boardId, ruleId);
  }
}
