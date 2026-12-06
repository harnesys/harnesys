import type { BoardRulePreview, EscalationIssuePreview } from '@harnesys/contracts';
import {
  type BoardRuleInput,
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
import { EscalateIssueUseCase } from '../../../application/escalation/escalate-issue.use-case.ts';
import { AddIssueCommentUseCase } from '../../../application/issues/add-issue-comment.use-case.ts';
import { AddIssueDependencyUseCase } from '../../../application/issues/add-issue-dependency.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from '../../../application/issues/add-issue-source-attachment.use-case.ts';
import { AssignIssueUseCase } from '../../../application/issues/assign-issue.use-case.ts';
import { CreateIssueUseCase } from '../../../application/issues/create-issue.use-case.ts';
import { CreateIssueBoardUseCase } from '../../../application/issues/create-issue-board.use-case.ts';
import { CreateIssueLabelUseCase } from '../../../application/issues/create-issue-label.use-case.ts';
import { DeleteIssueBoardUseCase } from '../../../application/issues/delete-issue-board.use-case.ts';
import { DeleteIssueLabelUseCase } from '../../../application/issues/delete-issue-label.use-case.ts';
import { GetIssueUseCase } from '../../../application/issues/get-issue.use-case.ts';
import { ListIssueBoardsUseCase } from '../../../application/issues/list-issue-boards.use-case.ts';
import { ListIssueLabelsUseCase } from '../../../application/issues/list-issue-labels.use-case.ts';
import { ListIssuesUseCase } from '../../../application/issues/list-issues.use-case.ts';
import { NudgeIssueUseCase } from '../../../application/issues/nudge-issue.use-case.ts';
import { PreviewBoardRulesUseCase } from '../../../application/issues/preview-board-rules.use-case.ts';
import { RedispatchIssueUseCase } from '../../../application/issues/redispatch-issue.use-case.ts';
import { RemoveBoardRuleUseCase } from '../../../application/issues/remove-board-rule.use-case.ts';
import { RemoveIssueDependencyUseCase } from '../../../application/issues/remove-issue-dependency.use-case.ts';
import { SaveBoardRuleUseCase } from '../../../application/issues/save-board-rule.use-case.ts';
import { SetIssueArchiveUseCase } from '../../../application/issues/set-issue-archive.use-case.ts';
import { UpdateIssueUseCase } from '../../../application/issues/update-issue.use-case.ts';
import { UpdateIssueBoardUseCase } from '../../../application/issues/update-issue-board.use-case.ts';
import { UpdateIssueStatusUseCase } from '../../../application/issues/update-issue-status.use-case.ts';
import { ListSourcesUseCase } from '../../../application/source/list-sources.use-case.ts';
import { addIssueCommentAsAgent } from './org-issue-comment.ts';
import { OrgIssueEscalation } from './org-issue-escalation.ts';
import { filterIssueList } from './org-issue-list.ts';
import { issueCreateBody, issueMoveBody, issueUpdateBody } from './org-issue-payload.ts';
import { toToolIssue, toToolTransition } from './org-issue-tool-mappers.ts';

export interface OrgIssueDeps {
  listBoards: Pick<ListIssueBoardsUseCase, 'execute'>;
  listSources: Pick<ListSourcesUseCase, 'execute'>;
  listIssues: Pick<ListIssuesUseCase, 'execute'>;
  getIssue: Pick<GetIssueUseCase, 'execute'>;
  createIssue: Pick<CreateIssueUseCase, 'execute'>;
  updateIssue: Pick<UpdateIssueUseCase, 'execute'>;
  setIssueArchive: Pick<SetIssueArchiveUseCase, 'execute'>;
  updateStatus: Pick<UpdateIssueStatusUseCase, 'execute'>;
  assignIssue: Pick<AssignIssueUseCase, 'execute'>;
  escalateIssue: Pick<EscalateIssueUseCase, 'execute'>;
  nudgeIssue: Pick<NudgeIssueUseCase, 'execute'>;
  previewBoardRules: Pick<PreviewBoardRulesUseCase, 'execute'>;
  redispatchIssue: Pick<RedispatchIssueUseCase, 'execute'>;
  addComment: Pick<AddIssueCommentUseCase, 'execute'>;
  addDependency: Pick<AddIssueDependencyUseCase, 'execute'>;
  removeDependency: Pick<RemoveIssueDependencyUseCase, 'execute'>;
  addSourceAttachment: Pick<AddIssueSourceAttachmentUseCase, 'execute'>;
  listLabels: Pick<ListIssueLabelsUseCase, 'execute'>;
  createLabel: Pick<CreateIssueLabelUseCase, 'execute'>;
  createBoard: Pick<CreateIssueBoardUseCase, 'execute'>;
  updateBoard: Pick<UpdateIssueBoardUseCase, 'execute'>;
  deleteBoard: Pick<DeleteIssueBoardUseCase, 'execute'>;
  deleteLabel: Pick<DeleteIssueLabelUseCase, 'execute'>;
  saveBoardRule: Pick<SaveBoardRuleUseCase, 'execute'>;
  removeBoardRule: Pick<RemoveBoardRuleUseCase, 'execute'>;
}

export class OrgIssuePort implements IssueTrackerPort {
  private readonly escalation: OrgIssueEscalation;

  constructor(private readonly deps: OrgIssueDeps) {
    this.escalation = new OrgIssueEscalation(deps.escalateIssue);
  }

  async listBoards(scope: CapabilityScope): Promise<IssueBoardRecord[]> {
    return (await this.deps.listBoards.execute(scope.orgId)).items;
  }

  async listSources(scope: CapabilityScope): Promise<IssueSourceSummary[]> {
    const res = await this.deps.listSources.execute({ orgId: scope.orgId, surfaceHostId: null });
    return res.sources.map(issueSourceSummaryOf);
  }

  async list(scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]> {
    const res = await this.deps.listIssues.execute({
      orgId: scope.orgId,
      ...(filter?.boardId !== undefined ? { boardId: filter.boardId } : {}),
      ...(filter?.statusKey !== undefined ? { statusKey: filter.statusKey } : {}),
      ...(filter?.assigneeActorId !== undefined ? { assigneeActorId: filter.assigneeActorId } : {}),
    });
    return filterIssueList(res.items.map(toToolIssue), filter);
  }

  async get(scope: CapabilityScope, issueId: string): Promise<IssueDetail> {
    const res = await this.deps.getIssue.execute({ orgId: scope.orgId, issueId });
    return {
      ...res,
      issue: toToolIssue(res.issue),
      subtasks: res.subtasks.map(toToolIssue),
    };
  }
  async create(scope: CapabilityScope, input: IssueCreateInput): Promise<IssueTransitionResult> {
    const res = await this.deps.createIssue.execute({
      orgId: scope.orgId,
      actorAgentId: scope.agentId,
      body: issueCreateBody(input),
    });
    return {
      ...toToolIssue(res.issue),
      ...(res.fireSuppressed !== undefined ? { fireSuppressed: res.fireSuppressed } : {}),
    };
  }
  async update(
    scope: CapabilityScope,
    issueId: string,
    patch: IssueUpdateInput,
  ): Promise<IssueRecord> {
    return this.deps.updateIssue
      .execute({
        orgId: scope.orgId,
        issueId,
        actorAgentId: scope.agentId,
        body: issueUpdateBody(patch),
      })
      .then(toToolIssue);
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
      },
    });
    return res.board;
  }

  async deleteBoard(scope: CapabilityScope, boardId: string): Promise<void> {
    await this.deps.deleteBoard.execute({ orgId: scope.orgId, boardId });
  }

  async deleteLabel(scope: CapabilityScope, labelId: string): Promise<void> {
    await this.deps.deleteLabel.execute({ orgId: scope.orgId, labelId });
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
}
