import { Injectable } from '@harnesys/brix';
import type {
  IssueCommentPublic,
  IssuePublic,
  RuleNotificationTarget,
  WorkflowIssueAssignInput,
  WorkflowIssueAttachInput,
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
  WorkflowIssueOperations,
  WorkflowIssueUpdateInput,
  WorkflowIssueUpdateOutput,
  WorkflowIssueWaitInput,
  WorkflowIssueWaitOutput,
  WorkflowNotifyTarget,
} from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueNotFoundException, IssueValidationException } from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { resolveRuleNotifyTargets } from '../../domain/issue/rule-targets.ts';
import { AddIssueCommentUseCase } from '../../application/issues/add-issue-comment.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from '../../application/issues/add-issue-source-attachment.use-case.ts';
import { AssignIssueUseCase } from '../../application/issues/assign-issue.use-case.ts';
import { AssignmentService } from '../../application/issues/assignment.service.ts';
import { CreateIssueUseCase } from '../../application/issues/create-issue.use-case.ts';
import { GetIssueUseCase } from '../../application/issues/get-issue.use-case.ts';
import { IssuePublicService } from '../../application/issues/issue-public.service.ts';
import { RuleDirectoryService } from '../../application/issues/rule-directory.service.ts';
import { UnassignIssueUseCase } from '../../application/issues/unassign-issue.use-case.ts';
import { UpdateIssueStatusUseCase } from '../../application/issues/update-issue-status.use-case.ts';
import { UpdateIssueUseCase } from '../../application/issues/update-issue.use-case.ts';
import { NotificationService } from '../../application/notifications/notification.service.ts';

interface ActingActor {
  principal?: Principal;
  agentId?: string | null;
  actorId: string | null;
}

const WAIT_POLL_MS = 250;

@Injectable()
export abstract class WorkflowIssueOperationsPort implements WorkflowIssueOperations {
  abstract create(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateInput,
  ): Promise<WorkflowIssueCreateOutput>;
  abstract createMany(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateManyInput,
  ): Promise<WorkflowIssueCreateManyOutput>;
  abstract get(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueGetInput,
  ): Promise<WorkflowIssueGetOutput>;
  abstract update(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueUpdateInput,
  ): Promise<WorkflowIssueUpdateOutput>;
  abstract move(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueMoveInput,
  ): Promise<WorkflowIssueMoveOutput>;
  abstract comment(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCommentInput,
  ): Promise<WorkflowIssueCommentOutput>;
  abstract attach(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAttachInput,
  ): Promise<{ attachment: Awaited<ReturnType<AddIssueSourceAttachmentUseCase['execute']>> }>;
  abstract assign(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAssignInput,
  ): Promise<{ issue: IssuePublic }>;
  abstract wait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
  ): Promise<WorkflowIssueWaitOutput>;
  abstract notify(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueNotifyInput,
  ): Promise<WorkflowIssueNotifyOutput>;
}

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
  ): Promise<{ attachment: Awaited<ReturnType<AddIssueSourceAttachmentUseCase['execute']>> }> {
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
  ): Promise<{ issue: IssuePublic }> {
    const acting = await this.acting(context);
    if (
      input.assigneeActorId === null ||
      (input.assigneeActorId === undefined && input.assigneeAgentId === undefined)
    ) {
      const result = await this.unassignIssue.execute({
        orgId: context.orgId,
        issueId: input.issueId,
        body: {},
        ...(acting.principal === undefined ? {} : { principal: acting.principal }),
        ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
      });
      return { issue: result.issue };
    }
    if (input.assigneeAgentId !== undefined && input.assigneeAgentId !== null) {
      const actor = await this.actors.findByRef(context.orgId, 'agent', input.assigneeAgentId);
      if (actor === null) {
        throw new IssueValidationException(`unknown issueOp assignee agent: ${input.assigneeAgentId}`);
      }
      if (acting.principal === undefined && !acting.agentId) {
        const result = await this.assignments.assign({
          orgId: context.orgId,
          issueId: input.issueId,
          target: { kind: 'actor', actorId: actor.id },
          byActorId: null,
          reason: 'rule',
          note: `workflow ${context.runId}`,
        });
        return { issue: await this.publics.one(context.orgId, result.issue) };
      }
      const result = await this.assignIssue.execute({
        orgId: context.orgId,
        issueId: input.issueId,
        ...(acting.principal === undefined ? {} : { principal: acting.principal }),
        ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
        body: { target: { kind: 'actor', actorId: actor.id } },
      });
      return { issue: result.issue };
    }
    const actorId = input.assigneeActorId as string;
    if (acting.principal === undefined && !acting.agentId) {
      const result = await this.assignments.assign({
        orgId: context.orgId,
        issueId: input.issueId,
        target: { kind: 'actor', actorId },
        byActorId: null,
        reason: 'rule',
        note: `workflow ${context.runId}`,
      });
      return { issue: await this.publics.one(context.orgId, result.issue) };
    }
    const result = await this.assignIssue.execute({
      orgId: context.orgId,
      issueId: input.issueId,
      ...(acting.principal === undefined ? {} : { principal: acting.principal }),
      ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
      body: { target: { kind: 'actor', actorId } },
    });
    return { issue: result.issue };
  }

  async wait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
  ): Promise<WorkflowIssueWaitOutput> {
    const deadline =
      input.timeoutMs === undefined ? null : Date.now() + Math.max(1, input.timeoutMs);
    while (true) {
      const issues = await Promise.all(
        input.issueIds.map(async (issueId) => {
          const row = await this.issues.findById(context.orgId, issueId);
          if (row === undefined) {
            throw new IssueNotFoundException(issueId);
          }
          const board = await this.boards.findById(context.orgId, row.boardId);
          const category = board?.statuses.find((status) => status.key === row.statusKey)?.category;
          const closed = row.closedAt !== null || row.archivedAt !== null;
          const finished = closed || category === 'finished' || category === 'cancelled';
          const settled = input.until === 'closed' ? closed : finished;
          return { row, settled };
        }),
      );
      const settledRows = issues.filter((entry) => entry.settled);
      const settled =
        input.mode === 'any' ? settledRows.length > 0 : settledRows.length === issues.length;
      if (settled || (deadline !== null && Date.now() >= deadline)) {
        return {
          settled,
          reason: settled ? (input.mode === 'any' ? 'any-settled' : 'all-settled') : 'timeout',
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
    if (context.initiator === null) {
      return { actorId: null };
    }
    const actor = await this.actors.findById(context.orgId, context.initiator.id);
    const resolved: ActorRecord | null =
      actor ??
      (context.initiator.kind === 'agent'
        ? await this.actors.findByRef(context.orgId, 'agent', context.initiator.id)
        : await this.actors.findByRef(context.orgId, 'user', context.initiator.id));
    if (resolved === null) {
      return { actorId: null };
    }
    if (resolved.kind === 'agent') {
      return { agentId: resolved.refId, actorId: resolved.id };
    }
    return {
      principal: {
        kind: 'user',
        userId: resolved.refId,
        orgId: context.orgId,
        capabilities: ['desk.write'],
      },
      actorId: resolved.id,
    };
  }
}

function actingRequest(acting: ActingActor): {
  principal?: Principal;
  actorAgentId?: string | null;
} {
  return {
    ...(acting.principal === undefined ? {} : { principal: acting.principal }),
    ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
  };
}

function idempotencyClientKey(context: WorkflowIssueOpContext, suffix: string): string {
  const raw = `${context.idempotencyKey}:${suffix}`;
  return raw.length <= 128 ? raw : raw.slice(raw.length - 128);
}

function resolveNotifyTargets(input: {
  snapshot: Awaited<ReturnType<RuleDirectoryService['snapshot']>>;
  target: WorkflowNotifyTarget;
  context: WorkflowIssueOpContext;
  issue: { assigneeActorId: string | null; createdByActorId: string | null } | null;
}): string[] {
  const ruleTarget: RuleNotificationTarget = mapNotifyTarget(input.target);
  const resolved = resolveRuleNotifyTargets({
    snapshot: input.snapshot,
    target: ruleTarget,
    context: {
      assigneeActorId: input.issue?.assigneeActorId ?? null,
      authorActorId: input.issue?.createdByActorId ?? null,
    },
  });
  return resolved.actors.map((actor) => actor.id);
}

function mapNotifyTarget(target: WorkflowNotifyTarget): RuleNotificationTarget {
  switch (target.kind) {
    case 'actor':
      return { targetKind: 'actor', actorId: target.actorId };
    case 'org-role':
      return { targetKind: 'org-role', role: target.role };
    case 'issue-assignee':
      return { targetKind: 'assignee' };
    case 'issue-author':
      return { targetKind: 'author' };
    case 'initiator':
      return { targetKind: 'actor', actorId: 'initiator' };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

