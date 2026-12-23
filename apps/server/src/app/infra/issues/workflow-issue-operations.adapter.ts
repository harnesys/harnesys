import { Injectable } from '@harnesys/brix';
import type {
  IssueCommentPublic,
  IssuePublic,
  WorkflowIssueAssignInput,
  WorkflowIssueAssignOutput,
  WorkflowIssueAttachInput,
  WorkflowIssueAttachOutput,
  WorkflowIssueCommentInput,
  WorkflowIssueCommentOutput,
  WorkflowIssueCreateInput,
  WorkflowIssueCreateManyInput,
  WorkflowIssueCreateManyOutput,
  WorkflowIssueCreateOutput,
  WorkflowIssueGetInput,
  WorkflowIssueGetOutput,
  WorkflowIssueMoveInput,
  WorkflowIssueMoveOutput,
  WorkflowIssueNotifyInput,
  WorkflowIssueNotifyOutput,
  WorkflowIssueOpContext,
  WorkflowIssueUpdateInput,
  WorkflowIssueUpdateOutput,
  WorkflowIssueWaitInput,
  WorkflowIssueWaitOutput,
} from '@harnesys/contracts';
import { workflowIssueWaitIdsOf } from '@harnesys/contracts';
import { AddIssueCommentUseCase } from '../../application/issues/add-issue-comment.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from '../../application/issues/add-issue-source-attachment.use-case.ts';
import { AssignIssueUseCase } from '../../application/issues/assign-issue.use-case.ts';
import { AssignmentService } from '../../application/issues/assignment.service.ts';
import { CreateIssueUseCase } from '../../application/issues/create-issue.use-case.ts';
import { GetIssueUseCase } from '../../application/issues/get-issue.use-case.ts';
import { IssuePublicService } from '../../application/issues/issue-public.service.ts';
import { RuleDirectoryService } from '../../application/issues/rule-directory.service.ts';
import { UnassignIssueUseCase } from '../../application/issues/unassign-issue.use-case.ts';
import { UpdateIssueUseCase } from '../../application/issues/update-issue.use-case.ts';
import { UpdateIssueStatusUseCase } from '../../application/issues/update-issue-status.use-case.ts';
import { NotificationService } from '../../application/notifications/notification.service.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  type ActingActor,
  actingRequest,
  delay,
  idempotencyClientKey,
  loadWaitEntry,
  resolveActingActor,
  resolveNotifyTargets,
  WAIT_POLL_MS,
  waitOutcomeOf,
} from './workflow-issue-operations.helpers.ts';
import { WorkflowIssueOperationsPort } from './workflow-issue-operations.port.ts';

export { WorkflowIssueOperationsPort };

@Injectable()
export class WorkflowIssueOperationsAdapter extends WorkflowIssueOperationsPort {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly notifications: NotificationService,
    private readonly createIssue: CreateIssueUseCase,
    private readonly getIssue: GetIssueUseCase,
    private readonly updateIssue: UpdateIssueUseCase,
    private readonly updateStatus: UpdateIssueStatusUseCase,
    private readonly addComment: AddIssueCommentUseCase,
    private readonly addAttachment: AddIssueSourceAttachmentUseCase,
    private readonly assignIssue: AssignIssueUseCase,
    private readonly unassignIssue: UnassignIssueUseCase,
    private readonly assignments: AssignmentService,
  ) {
    super();
  }

  async create(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateInput,
  ): Promise<WorkflowIssueCreateOutput> {
    const acting = await this.acting(context);
    if (input.boardId === undefined) {
      throw new IssueValidationException('issueOp create requires boardId');
    }
    const body = {
      ...input,
      boardId: input.boardId,
      clientKey: input.clientKey ?? idempotencyClientKey(context, 'create'),
    };
    const response = await this.createIssue.execute({
      orgId: context.orgId,
      ...actingRequest(acting),
      body,
    });
    return { issue: response.issue };
  }

  async createMany(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateManyInput,
  ): Promise<WorkflowIssueCreateManyOutput> {
    const created: IssuePublic[] = [];
    for (const [index, item] of input.items.entries()) {
      const acting = await this.acting(context);
      if (item.boardId === undefined) {
        throw new IssueValidationException(`issueOp createMany item ${index} requires boardId`);
      }
      const response = await this.createIssue.execute({
        orgId: context.orgId,
        ...actingRequest(acting),
        body: {
          ...item,
          boardId: item.boardId,
          clientKey: item.clientKey ?? idempotencyClientKey(context, `createMany:${index}`),
        },
      });
      created.push(response.issue);
    }
    return { issues: created };
  }

  async get(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueGetInput,
  ): Promise<WorkflowIssueGetOutput> {
    const response = await this.getIssue.execute({
      orgId: context.orgId,
      issueId: input.issueId,
    });
    return {
      issue: response.issue,
      comments: response.comments,
      dependencies: response.dependencies,
      dependents: response.dependents,
    };
  }

  async update(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueUpdateInput,
  ): Promise<WorkflowIssueUpdateOutput> {
    const acting = await this.acting(context);
    const { issueId, ...body } = input;
    const issue = await this.updateIssue.execute({
      orgId: context.orgId,
      issueId,
      ...actingRequest(acting),
      body,
    });
    return { issue };
  }

  async move(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueMoveInput,
  ): Promise<WorkflowIssueMoveOutput> {
    const acting = await this.acting(context);
    const { issueId, ...body } = input;
    return await this.updateStatus.execute({
      orgId: context.orgId,
      issueId,
      ...actingRequest(acting),
      body,
    });
  }

  async comment(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCommentInput,
  ): Promise<WorkflowIssueCommentOutput> {
    const acting = await this.acting(context);
    const response = await this.addComment.execute({
      orgId: context.orgId,
      issueId: input.issueId,
      ...(acting.principal === undefined ? {} : { principal: acting.principal }),
      ...(acting.agentId === undefined ? {} : { authorAgentId: acting.agentId }),
      ...(acting.principal === undefined && acting.agentId ? { authorType: 'agent' as const } : {}),
      body: { body: input.body },
    });
    const comment = response.items[0];
    if (comment === undefined) {
      throw new IssueValidationException('comment was not stored');
    }
    return { comment: comment as IssueCommentPublic };
  }

  async attach(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAttachInput,
  ): Promise<WorkflowIssueAttachOutput> {
    const { issueId, ...body } = input;
    const attachment = await this.addAttachment.execute({
      orgId: context.orgId,
      issueId,
      body,
    });
    return { attachment };
  }

  async assign(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAssignInput,
  ): Promise<WorkflowIssueAssignOutput> {
    const acting = await this.acting(context);
    if (
      input.assigneeActorId === null ||
      (input.assigneeActorId === undefined && input.assigneeAgentId === undefined)
    ) {
      return await this.clearAssignee(context, acting, input.issueId);
    }
    if (input.assigneeAgentId !== undefined && input.assigneeAgentId !== null) {
      const agentId = input.assigneeAgentId;
      const actor = await this.actors.findByRef(context.orgId, 'agent', agentId);
      if (actor === null) {
        throw new IssueValidationException(`unknown issueOp assignee agent: ${agentId}`);
      }
      return await this.assignActor(context, acting, input.issueId, actor.id);
    }
    return await this.assignActor(context, acting, input.issueId, input.assigneeActorId as string);
  }

  async wait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
  ): Promise<WorkflowIssueWaitOutput> {
    const deadline =
      input.timeoutMs === undefined ? null : Date.now() + Math.max(1, input.timeoutMs);
    const issueIds = workflowIssueWaitIdsOf(input);
    while (true) {
      const issues = await Promise.all(
        issueIds.map((issueId) =>
          loadWaitEntry({
            issues: this.issues,
            boards: this.boards,
            orgId: context.orgId,
            issueId,
            until: input.until,
          }),
        ),
      );
      const settledRows = issues.filter((entry) => entry.settled);
      const settled =
        input.mode === 'any' ? settledRows.length > 0 : settledRows.length === issues.length;
      if (settled || (deadline !== null && Date.now() >= deadline)) {
        return {
          settled,
          reason: waitOutcomeOf(settled, input.mode),
          issues: await Promise.all(
            issues.map((entry) => this.publics.one(context.orgId, entry.row)),
          ),
        };
      }
      const remaining = deadline === null ? WAIT_POLL_MS : Math.max(1, deadline - Date.now());
      await delay(Math.min(WAIT_POLL_MS, remaining));
    }
  }

  async notify(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueNotifyInput,
  ): Promise<WorkflowIssueNotifyOutput> {
    const snapshot = await this.ruleDirectory.snapshot(context.orgId);
    const issue =
      input.issueId === undefined
        ? undefined
        : await this.issues.findById(context.orgId, input.issueId);
    const recipientActorIds = new Set<string>();
    for (const target of input.targets) {
      if (target.kind === 'initiator') {
        if (context.initiator !== null) {
          recipientActorIds.add(context.initiator.id);
        }
        continue;
      }
      for (const actorId of resolveNotifyTargets({
        snapshot,
        target,
        context,
        issue: issue ?? null,
      })) {
        recipientActorIds.add(actorId);
      }
    }
    await this.notifications.notify({
      orgId: context.orgId,
      kind: 'system',
      sourceKind: 'issue',
      sourceId: input.issueId ?? context.runId,
      dedupeKey: `workflow:issueOp:notify:${context.idempotencyKey}`,
      title: input.title,
      text: input.text,
      recipientActorIds: [...recipientActorIds],
    });
    return { notificationIds: [] };
  }

  private async acting(context: WorkflowIssueOpContext): Promise<ActingActor> {
    return await resolveActingActor(this.actors, context);
  }

  private async clearAssignee(
    context: WorkflowIssueOpContext,
    acting: ActingActor,
    issueId: string,
  ): Promise<WorkflowIssueAssignOutput> {
    const result = await this.unassignIssue.execute({
      orgId: context.orgId,
      issueId,
      body: {},
      ...(acting.principal === undefined ? {} : { principal: acting.principal }),
      ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
    });
    return { issue: result.issue };
  }

  private async assignActor(
    context: WorkflowIssueOpContext,
    acting: ActingActor,
    issueId: string,
    actorId: string,
  ): Promise<WorkflowIssueAssignOutput> {
    if (acting.principal === undefined && !acting.agentId) {
      const result = await this.assignments.assign({
        orgId: context.orgId,
        issueId,
        target: { kind: 'actor', actorId },
        byActorId: null,
        reason: 'rule',
        note: `workflow ${context.runId}`,
      });
      return { issue: await this.publics.one(context.orgId, result.issue) };
    }
    const result = await this.assignIssue.execute({
      orgId: context.orgId,
      issueId,
      ...(acting.principal === undefined ? {} : { principal: acting.principal }),
      ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
      body: { target: { kind: 'actor', actorId } },
    });
    return { issue: result.issue };
  }
}
