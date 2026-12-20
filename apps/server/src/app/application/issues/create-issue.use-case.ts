import { ForbiddenException, Injectable, Logger } from '@harnesys/brix';
import type {
  AssignmentTarget,
  CreateIssueBody,
  CreateIssueResponse,
  IssueFireSuppression,
} from '@harnesys/contracts';
import { SignalWakePort } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UnknownBoardStatusException } from '../../domain/issue/board.error.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueClientKeyDuplicateException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueInsert, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { AssignmentService } from './assignment.service.ts';
import { assignmentTargetFromInput } from './assignment-input.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { fireCreatedIssueRules } from './create-issue-fire.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { insertIssueDependencies } from './insert-issue-dependencies.ts';
import { resolveIssueDates } from './issue-date-input.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { type IssueFireResult } from './issue-rule-fire.ts';
import { boardStatusIsClosed } from './issue-rule-support.ts';
import { validateWorkspaceSubpath } from './issue-subpath.ts';
import { resolveIssueLabels } from './resolve-issue-labels.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';

export interface CreateIssueRequest {
  orgId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  body: CreateIssueBody;
}

interface ValidatedIssueCreate {
  board: IssueBoardRecord;
  labels: string[];
  assignmentTarget: AssignmentTarget | null | undefined;
  startDate: string | null;
  dueDate: string | null;
}

@Injectable()
export class CreateIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly wake: SignalWakePort,
    private readonly sources: SourceRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly assignments: AssignmentService,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly ruleNotifier: RuleNotifier,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly orgSettings: OrgSettingsPort,
    private readonly transactions: OrgTransactionPort,
    logger: Logger,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('create-issue');
  }
  async execute(request: CreateIssueRequest): Promise<CreateIssueResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const { orgId, body } = request;
    const validated = await this.validateCreate(request);
    if (body.clientKey !== undefined) {
      const existing = await this.issues.findByBoardAndClientKey(
        orgId,
        body.boardId,
        body.clientKey,
      );
      if (existing) {
        return await this.duplicateIssue(orgId, existing);
      }
    }
    const byActorId = await this.actingActorId(request);
    let issue: IssueRecord;
    try {
      issue = await this.insertIssue(request, validated, byActorId);
    } catch (error) {
      if (error instanceof IssueClientKeyDuplicateException && body.clientKey !== undefined) {
        const raced = await this.issues.findByBoardAndClientKey(
          orgId,
          body.boardId,
          body.clientKey,
        );
        if (raced) {
          return await this.duplicateIssue(orgId, raced);
        }
      }
      throw error;
    }
    if (body.deferRules === true) {
      return await this.publicIssue(orgId, issue);
    }
    const { board, assignmentTarget } = validated;
    const fired = await this.fireRules(orgId, issue, board, assignmentTarget, byActorId);
    this.events.emit(orgId, { type: 'issue', issue: fired.issue, change: 'created' });
    return await this.publicIssue(orgId, fired.issue, fired.fireSuppressed);
  }
  private async duplicateIssue(orgId: string, issue: IssueRecord): Promise<CreateIssueResponse> {
    this.log.info(
      { orgId, issueId: issue.id },
      'clientKey duplicate: returning existing issue without side effects',
    );
    return { issue: await this.publics.one(orgId, issue), created: false };
  }
  private async insertIssue(
    request: CreateIssueRequest,
    validated: ValidatedIssueCreate,
    byActorId: string | null,
  ): Promise<IssueRecord> {
    const { orgId, body } = request;
    const { board, labels, assignmentTarget, startDate, dueDate } = validated;
    const statusKey = this.initialStatusKey(board, body);
    const now = new Date().toISOString();
    const closed = boardStatusIsClosed(board, statusKey);
    const record: IssueInsert = {
      id: crypto.randomUUID(),
      orgId,
      boardId: body.boardId,
      title: body.title,
      description: body.description ?? '',
      statusKey,
      priority: body.priority ?? 3,
      type: body.type ?? 'task',
      createdByActorId: byActorId,
      labels,
      parentIssueId: body.parentIssueId ?? null,
      startDate,
      dueDate,
      closedAt: closed ? now : null,
      fireTrail: [],
      sourceId: body.sourceId ?? null,
      workspaceSubpath:
        body.workspaceSubpath === undefined
          ? null
          : validateWorkspaceSubpath(body.workspaceSubpath),
      branch: body.branch ?? null,
      worktreeOnStatus: body.worktreeOnStatus ?? null,
      clientKey: body.clientKey ?? null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    let issue = await this.issues.insert(record);
    const dependencyEntries = body.dependencies ?? [];
    await insertIssueDependencies(this.issues, this.dependencies, orgId, issue, dependencyEntries);
    if (assignmentTarget !== undefined && assignmentTarget !== null) {
      const assigned = await this.assignments.assign({
        orgId,
        issueId: issue.id,
        target: assignmentTarget,
        byActorId,
        reason: 'create',
      });
      issue = assigned.issue;
    }
    return issue;
  }
  private actingActorId(request: CreateIssueRequest): Promise<string | null> {
    return this.actingActors.resolve({
      orgId: request.orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
  }
  async commit(request: {
    orgId: string;
    issueId: string;
    statusKey?: string;
  }): Promise<CreateIssueResponse> {
    const { orgId, issueId } = request;
    const found = await this.issues.findById(orgId, issueId);
    if (!found) {
      throw new IssueNotFoundException(issueId);
    }
    const board = await this.boards.findById(orgId, found.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(found.boardId);
    }
    const issue = await this.applyCommitStatus(orgId, found, board, request.statusKey);
    const explicitTarget =
      issue.assigneeActorId === null
        ? undefined
        : ({ kind: 'actor' as const, actorId: issue.assigneeActorId } satisfies AssignmentTarget);
    const fired = await this.fireRules(orgId, issue, board, explicitTarget, null);
    this.events.emit(orgId, { type: 'issue', issue: fired.issue, change: 'created' });
    return await this.publicIssue(orgId, fired.issue, fired.fireSuppressed);
  }
  private async applyCommitStatus(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    statusKey: string | undefined,
  ): Promise<IssueRecord> {
    if (statusKey === undefined || statusKey === issue.statusKey) {
      return issue;
    }
    const keys = board.statuses.map((status) => status.key);
    if (!keys.includes(statusKey)) {
      throw new UnknownBoardStatusException(statusKey, keys);
    }
    const closed = boardStatusIsClosed(board, statusKey);
    return await this.issues.update(orgId, issue.id, {
      statusKey,
      closedAt: closed ? (issue.closedAt ?? new Date().toISOString()) : null,
      updatedAt: new Date().toISOString(),
    });
  }
  private async publicIssue(
    orgId: string,
    issue: IssueRecord,
    fireSuppressed: IssueFireSuppression | null = null,
  ): Promise<CreateIssueResponse> {
    return {
      issue: await this.publics.one(orgId, issue),
      created: true,
      ...(fireSuppressed !== null ? { fireSuppressed } : {}),
    };
  }
  private initialStatusKey(board: IssueBoardRecord, body: CreateIssueBody): string {
    if (body.statusKey !== undefined) {
      const keys = board.statuses.map((status) => status.key);
      if (!keys.includes(body.statusKey)) {
        throw new UnknownBoardStatusException(body.statusKey, keys);
      }
      return body.statusKey;
    }
    return board.statuses.find((status) => status.isEntry)?.key ?? board.statuses[0]?.key ?? 'todo';
  }

  private async validateCreate(request: CreateIssueRequest): Promise<ValidatedIssueCreate> {
    const { orgId, body } = request;
    const board = await this.boards.findById(orgId, body.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(body.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    const dates = await resolveIssueDates(this.orgSettings, orgId, body, {
      startDate: null,
      dueDate: null,
    });
    if (body.parentIssueId !== undefined) {
      const parent = await this.issues.findById(orgId, body.parentIssueId);
      if (!parent) {
        throw new IssueNotFoundException(body.parentIssueId);
      }
    }
    const assignmentTarget = await assignmentTargetFromInput(body, this.actorDirectory, orgId);
    const labels = await resolveIssueLabels(this.labels, orgId, body.labels ?? []);
    if (body.sourceId !== undefined && !(await this.sources.findById(orgId, body.sourceId))) {
      throw new IssueValidationException(`unknown source: ${body.sourceId}`);
    }
    return { board, labels, assignmentTarget, ...dates };
  }

  private fireRules(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    assignmentTarget: AssignmentTarget | null | undefined,
    byActorId: string | null,
  ): Promise<IssueFireResult> {
    return fireCreatedIssueRules(
      {
        issues: this.issues,
        boards: this.boards,
        dependencies: this.dependencies,
        agents: this.agents,
        labels: this.labels,
        executions: this.executions,
        journal: this.journal,
        fire: this.fire,
        events: this.events,
        sources: this.sources,
        profiles: this.profiles,
        worktrees: this.worktrees,
        machineConfig: this.machineConfig,
        driver: this.driver,
        materializations: this.materializations,
        wake: this.wake,
        assignments: this.assignments,
        transactions: this.transactions,
        ruleDirectory: this.ruleDirectory,
        ruleNotifier: this.ruleNotifier,
        createIssueWorktree: this.createIssueWorktree,
        log: this.log,
        ...(this.scripts === undefined ? {} : { scripts: this.scripts }),
        ...(this.workflows === undefined ? {} : { workflows: this.workflows }),
      },
      { orgId, issue, board, assignmentTarget, byActorId },
    );
  }
}
