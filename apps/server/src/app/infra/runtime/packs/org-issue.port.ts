import type { BoardRulePreview, EscalationIssuePreview } from '@harnesys/contracts';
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
} from 'harnesys';
import { OrgBoardPort } from './org-board.port.ts';
import { addIssueCommentAsAgent } from './org-issue-comment.ts';
import { OrgIssueEscalation } from './org-issue-escalation.ts';
import { filterIssueList, issueListRequest } from './org-issue-list.ts';
import { issueCreateBody, issueMoveBody, issueUpdateBody } from './org-issue-payload.ts';
import { toToolIssue, toToolTransition } from './org-issue-tool-mappers.ts';

export type { OrgIssueDeps } from './org-issue.deps.ts';

import type { OrgIssueDeps } from './org-issue.deps.ts';

export class OrgIssuePort implements IssueTrackerPort {
  private readonly escalation: OrgIssueEscalation;
  private readonly board: OrgBoardPort;

  constructor(private readonly deps: OrgIssueDeps) {
    this.escalation = new OrgIssueEscalation(deps.escalateIssue);
    this.board = new OrgBoardPort(deps);
  }

  async listBoards(scope: CapabilityScope): Promise<IssueBoardRecord[]> {
    return (await this.deps.listBoards.execute(scope.orgId)).items;
  }

  async listSources(scope: CapabilityScope): Promise<IssueSourceSummary[]> {
    const res = await this.deps.listSources.execute({ orgId: scope.orgId, surfaceHostId: null });
    return res.sources.map(issueSourceSummaryOf);
  }

  async list(scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]> {
    const res = await this.deps.listIssues.execute(issueListRequest(scope.orgId, filter));
    return filterIssueList(res.items.map(toToolIssue), filter);
  }

  async get(
    scope: CapabilityScope,
    issueId: string,
    options?: { statusKey?: string },
  ): Promise<IssueDetail> {
    const res = await this.deps.getIssue.execute({
      orgId: scope.orgId,
      issueId,
      statusKey: options?.statusKey,
    });
    return { ...res, issue: toToolIssue(res.issue), subtasks: res.subtasks.map(toToolIssue) };
  }
  async create(scope: CapabilityScope, input: IssueCreateInput): Promise<IssueTransitionResult> {
    const res = await this.deps.createIssue.execute({
      orgId: scope.orgId,
      actorAgentId: scope.agentId,
      body: issueCreateBody(input),
    });
    return {
      ...toToolIssue(res.issue),
      created: res.created,
      ...(res.fireSuppressed !== undefined ? { fireSuppressed: res.fireSuppressed } : {}),
    };
  }
  async update(
    scope: CapabilityScope,
    issueId: string,
    patch: IssueUpdateInput,
  ): Promise<IssueRecord> {
    const res = await this.deps.updateIssue.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
      body: issueUpdateBody(patch),
    });
    return toToolIssue(res);
  }
  async archive(scope: CapabilityScope, issueId: string, archived: boolean): Promise<IssueRecord> {
    return toToolIssue(
      (await this.deps.setIssueArchive.execute({ orgId: scope.orgId, issueId, archived })).issue,
    );
  }
  async move(
    scope: CapabilityScope,
    issueId: string,
    input: IssueMoveInput,
  ): Promise<IssueTransitionResult> {
    const moved = await this.deps.updateStatus.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
      body: issueMoveBody(input),
    });
    if (input.comment) {
      await this.comment(scope, issueId, input.comment);
    }
    return toToolTransition(moved);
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
  async assign(
    scope: CapabilityScope,
    issueId: string,
    input: IssueAssignInput,
  ): Promise<IssueTransitionResult> {
    const res = await this.deps.assignIssue.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
      body: {
        target: input.target,
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.stopActiveRun === true ? { stopActiveRun: true } : {}),
      },
    });
    return toToolIssue(res.issue);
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

  nudge(scope: CapabilityScope, issueId: string) {
    return this.deps.nudgeIssue.execute({
      orgId: scope.orgId,
      issueId,
      actorAgentId: scope.agentId,
    });
  }

  redispatch(scope: CapabilityScope, issueId: string, agentId?: string): Promise<IssueRecord> {
    return this.deps.redispatchIssue
      .execute({
        orgId: scope.orgId,
        issueId,
        body: agentId ? { agentId } : {},
      })
      .then(toToolIssue);
  }

  comment(scope: CapabilityScope, issueId: string, body: string): Promise<IssueCommentRecord> {
    return addIssueCommentAsAgent(this.deps.addComment, scope, issueId, body);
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
    return this.deps.addSourceAttachment.execute({
      orgId: scope.orgId,
      issueId,
      threadId: scope.threadId,
      body: {
        sourceId: input.sourceId,
        sourcePath: input.sourcePath,
        ...(input.name ? { name: input.name } : {}),
      },
    });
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
