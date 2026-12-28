import { Injectable, Logger } from '@harnesys/brix';
import type { IssuePublic, UpdateIssueBody } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { ThreadWorkspaceService } from '../threads/thread-workspace.service.ts';
import { persistScriptGateBlock } from './apply-dispatch-result.ts';
import { AssignmentService } from './assignment.service.ts';
import { assignmentTargetFromInput } from './assignment-input.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { resolveIssueDates } from './issue-date-input.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { boardStatusIsClosed } from './issue-rule-support.ts';
import { validatedParentId } from './issue-update-parent.ts';
import { resolveIssueLabels } from './resolve-issue-labels.ts';
import { stopIssueRunOnClose } from './stop-issue-run-on-close.ts';

export interface UpdateIssueRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  body: UpdateIssueBody;
}

@Injectable()
export class UpdateIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly materializations: SourceMaterializationPort,
    private readonly driver: SourceDriverPort,
    private readonly assignments: AssignmentService,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly runControl: IssueRunControlPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly workspace: ThreadWorkspaceService,
    private readonly orgSettings: OrgSettingsPort,
    logger: Logger,
    private readonly contentProxy?: FleetContentProxyPort,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('update-issue');
  }

  async execute(request: UpdateIssueRequest): Promise<IssuePublic> {
    const { orgId } = request;
    const issue = await this.issues.findById(orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(issue.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    const dates = await resolveIssueDates(this.orgSettings, orgId, request.body, {
      startDate: issue.startDate,
      dueDate: issue.dueDate,
    });
    const patch = await this.buildPatch(request, issue, dates);
    await this.guardClosedBoardChange(request, issue, board, patch);
    let updated = await this.issues.update(orgId, issue.id, patch);
    updated = await this.applyAssignment(request, updated);
    if (this.shouldFire(board, issue, updated)) {
      updated = await this.fireAssignee(request, updated, board);
    }
    this.events.emit(orgId, { type: 'issue', issue: updated });
    return await this.publics.one(orgId, updated);
  }

  private async guardClosedBoardChange(
    request: UpdateIssueRequest,
    issue: IssueRecord,
    board: IssueBoardRecord,
    patch: IssuePatch,
  ): Promise<void> {
    if (patch.boardId === undefined || patch.boardId === issue.boardId) {
      return;
    }
    const target = await this.boards.findById(request.orgId, patch.boardId);
    if (!target) {
      throw new IssueBoardNotFoundException(patch.boardId);
    }
    if (!target.statuses.some((status) => status.key === issue.statusKey)) {
      throw new IssueValidationException(
        `board ${target.id} has no status ${issue.statusKey}; move the card before changing its board`,
      );
    }
    const wasClosed = boardStatusIsClosed(board, issue.statusKey);
    const nowClosed = boardStatusIsClosed(target, issue.statusKey);
    if (nowClosed) {
      patch.closedAt = issue.closedAt ?? patch.updatedAt ?? new Date().toISOString();
    } else {
      patch.closedAt = null;
    }
    if (!wasClosed && nowClosed) {
      const byActorId = await this.actingActors.resolve({
        orgId: request.orgId,
        ...(request.principal === undefined ? {} : { principal: request.principal }),
        ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
      });
      await stopIssueRunOnClose({
        orgId: request.orgId,
        issue,
        previousBoard: board,
        nextBoard: target,
        nextStatusKey: issue.statusKey,
        actorAgentId: request.actorAgentId ?? null,
        byActorId,
        deps: {
          executions: this.executions,
          runControl: this.runControl,
          actorDirectory: this.actorDirectory,
        },
      });
    }
  }

  private async applyAssignment(
    request: UpdateIssueRequest,
    issue: IssueRecord,
  ): Promise<IssueRecord> {
    const target = await assignmentTargetFromInput(
      request.body,
      this.actorDirectory,
      request.orgId,
    );
    if (target === undefined) {
      return issue;
    }
    const byActorId = await this.actingActors.resolve({
      orgId: request.orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    if (target === null) {
      const result = await this.assignments.unassign({
        orgId: request.orgId,
        issueId: issue.id,
        byActorId,
        reason: 'manual',
      });
      return result.issue;
    }
    const result = await this.assignments.assign({
      orgId: request.orgId,
      issueId: issue.id,
      target,
      byActorId,
      reason: 'manual',
    });
    return result.issue;
  }

  private isStartedStatus(board: IssueBoardRecord, statusKey: string): boolean {
    const status = board.statuses.find((row) => row.key === statusKey);
    return status?.category === 'started';
  }

  private shouldFire(
    board: IssueBoardRecord,
    previous: IssueRecord,
    updated: IssueRecord,
  ): boolean {
    if (updated.archivedAt !== null) {
      return false;
    }
    if (updated.assigneeAgentId === null || updated.assigneeAgentId === previous.assigneeAgentId) {
      return false;
    }
    return this.isStartedStatus(board, updated.statusKey);
  }

  private async fireAssignee(
    request: UpdateIssueRequest,
    updated: IssueRecord,
    board: IssueBoardRecord,
  ): Promise<IssueRecord> {
    const { orgId } = request;
    const agentId = updated.assigneeAgentId;
    if (agentId === null) {
      return updated;
    }
    const agent = await this.agents.findById(orgId, agentId);
    const issueRuleProfileId = null;
    const effective = resolveEffectiveProfile({
      issueRuleProfileId,
      agentProfileId: agent?.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const result = await dispatchIssueExecution({
      orgId,
      issue: updated,
      board,
      statusKey: updated.statusKey,
      agentId,
      reason: 'override',
      matchedLabelId: null,
      ownerUserId: null,
      ruleId: null,
      issueRuleProfileId,
      profileId: effective.profileId,
      explicit: true,
      journal: this.journal,
      executions: this.executions,
      fire: this.fire,
      issues: this.issues,
      sources: this.sources,
      materializations: this.materializations,
      events: this.events,
      worktrees: this.worktrees,
      machineConfig: this.machineConfig,
      driver: this.driver,
      createIssueWorktree: this.createIssueWorktree,
      logger: this.log,
      ...(this.contentProxy ? { contentProxy: this.contentProxy } : {}),
      scripts: this.scripts,
      workflows: this.workflows,
    });
    if (
      result.kind === 'blocked' &&
      (result.blockedBy === 'script' || result.blockedBy === 'workflow')
    ) {
      await persistScriptGateBlock({
        ports: { issues: this.issues, events: this.events },
        orgId,
        issue: updated,
        notification: result.notification,
        now: new Date().toISOString(),
      });
    }
    return (await this.issues.findById(orgId, updated.id)) ?? updated;
  }

  private async buildPatch(
    request: UpdateIssueRequest,
    issue: IssueRecord,
    dates: { startDate: string | null; dueDate: string | null },
  ): Promise<IssuePatch> {
    const { body } = request;
    const patch: IssuePatch = { updatedAt: new Date().toISOString() };
    if (body.boardId !== undefined && body.boardId !== issue.boardId) {
      patch.boardId = await this.validatedBoardId(request, body.boardId);
    }
    Object.assign(patch, {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.type !== undefined ? { type: body.type } : {}),
      ...(body.startDate !== undefined ? { startDate: dates.startDate } : {}),
      ...(body.dueDate !== undefined ? { dueDate: dates.dueDate } : {}),
      ...(body.worktreeOnStatus !== undefined ? { worktreeOnStatus: body.worktreeOnStatus } : {}),
    });
    if (body.parentIssueId !== undefined) {
      patch.parentIssueId =
        body.parentIssueId === null
          ? null
          : await validatedParentId(this.issues, request.orgId, issue.id, body.parentIssueId);
    }
    if (body.labels !== undefined) {
      patch.labels = await this.validatedLabels(request, body.labels);
    }
    const location = await this.workspace.issueLocationPatch(
      request.orgId,
      issue,
      { sourceId: body.sourceId, branch: body.branch, workspaceSubpath: body.workspaceSubpath },
      { actorAgentId: request.actorAgentId },
    );
    Object.assign(patch, location);
    if (
      patch.sourceId !== undefined &&
      patch.sourceId !== issue.sourceId &&
      body.workspaceSubpath === undefined
    ) {
      patch.workspaceSubpath = null;
    }
    return patch;
  }

  private async validatedBoardId(request: UpdateIssueRequest, boardId: string): Promise<string> {
    const target = await this.boards.findById(request.orgId, boardId);
    if (!target) {
      throw new IssueBoardNotFoundException(boardId);
    }
    if (target.status === 'archived') {
      throw new IssueBoardArchivedException(target.id);
    }
    return boardId;
  }

  private async validatedLabels(request: UpdateIssueRequest, labels: string[]): Promise<string[]> {
    return resolveIssueLabels(this.labels, request.orgId, labels);
  }
}
