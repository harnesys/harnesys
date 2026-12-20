import type {
  FailNode,
  IssueOpNode,
  NoteNode,
  NotifyNode,
  WorkflowErrorCode,
} from '@harnesys/contracts';
import { WorkflowErrorCodeSchema } from '@harnesys/contracts';
import { renderTemplate } from 'harnesys';
import type { WorkflowIssueOperations } from '@harnesys/contracts';
import { WorkflowNotificationService } from '../notifications/workflow-notification.service.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface ActionHandlerDeps {
  issueOperations: WorkflowIssueOperations;
  notifications: WorkflowNotificationService;
}

export async function executeIssueOpAttempt(
  ctx: AttemptContext,
  deps: ActionHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as IssueOpNode;
  const input =
    ctx.input !== null && typeof ctx.input === 'object' && !Array.isArray(ctx.input)
      ? (ctx.input as Record<string, unknown>)
      : {};
  const opContext = {
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    idempotencyKey:
      ctx.attempt.idempotencyKey ?? `${ctx.session.run.id}:${ctx.pathKey}:${ctx.attempt.attempt}`,
    initiator: ctx.session.run.initiator,
  };
  try {
    const output = await callIssueOp(deps.issueOperations, node.operation, opContext, input);
    return { kind: 'ok', output };
  } catch (error) {
    return {
      kind: 'failed',
      error: {
        code: 'issue_op_failed',
        message: error instanceof Error ? error.message : String(error),
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { operation: node.operation },
      },
      failureKind: 'failed',
    };
  }
}

type IssueOpMethod = keyof WorkflowIssueOperations;

async function callIssueOp(
  operations: WorkflowIssueOperations,
  operation: IssueOpNode['operation'],
  context: Parameters<WorkflowIssueOperations['get']>[0],
  input: Record<string, unknown>,
): Promise<unknown> {
  const typed = input as never;
  switch (operation) {
    case 'create':
      return await operations.create(context, typed as Parameters<WorkflowIssueOperations['create']>[1]);
    case 'createMany':
      return await operations.createMany(context, typed as Parameters<WorkflowIssueOperations['createMany']>[1]);
    case 'get':
      return await operations.get(context, typed as Parameters<WorkflowIssueOperations['get']>[1]);
    case 'update':
      return await operations.update(context, typed as Parameters<WorkflowIssueOperations['update']>[1]);
    case 'move':
      return await operations.move(context, typed as Parameters<WorkflowIssueOperations['move']>[1]);
    case 'comment':
      return await operations.comment(context, typed as Parameters<WorkflowIssueOperations['comment']>[1]);
    case 'attach':
      return await operations.attach(context, typed as Parameters<WorkflowIssueOperations['attach']>[1]);
    case 'assign':
      return await operations.assign(context, typed as Parameters<WorkflowIssueOperations['assign']>[1]);
    case 'wait':
      return await operations.wait(context, typed as Parameters<WorkflowIssueOperations['wait']>[1]);
    case 'notify':
      return await operations.notify(context, typed as Parameters<WorkflowIssueOperations['notify']>[1]);
  }
}

export async function executeNotifyAttempt(
  ctx: AttemptContext,
  deps: ActionHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as NotifyNode;
  const title = renderTemplate(node.title, ctx.expressionContext);
  const text = renderTemplate(node.text, ctx.expressionContext);
  try {
    const result = await deps.notifications.notifyNode({
      run: ctx.session.run,
      pathKey: ctx.pathKey,
      attempt: ctx.attempt.attempt,
      title,
      text,
      targets: node.targets,
    });
    return { kind: 'ok', output: result };
  } catch (error) {
    return {
      kind: 'failed',
      error: {
        code: 'notify_failed',
        message: error instanceof Error ? error.message : String(error),
        nodeId: node.id,
        pathKey: ctx.pathKey,
      },
      failureKind: 'failed',
    };
  }
}

export async function executeNoteAttempt(ctx: AttemptContext): Promise<AttemptOutcome> {
  const node = ctx.node as NoteNode;
  const text = renderTemplate(node.text, ctx.expressionContext);
  const output = { text, level: node.level };
  return { kind: 'ok', output };
}

export async function executeFailAttempt(ctx: AttemptContext): Promise<AttemptOutcome> {
  const node = ctx.node as FailNode;
  const parsed = WorkflowErrorCodeSchema.safeParse(node.code);
  const code: WorkflowErrorCode = parsed.success ? parsed.data : 'internal_error';
  const message = renderTemplate(node.message, ctx.expressionContext);
  return {
    kind: 'failed',
    error: {
      code,
      message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      ...(node.details === undefined ? {} : { details: node.details }),
      ...(parsed.success ? {} : { details: { slug: node.code, rawDetails: node.details ?? null } }),
    },
    failureKind: 'failed',
  };
}

export type { IssueOpMethod };
