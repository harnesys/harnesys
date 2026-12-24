import type {
  FailNode,
  IssueOpNode,
  NoteNode,
  NotifyNode,
  WorkflowIssueAssignInput,
  WorkflowIssueAttachInput,
  WorkflowIssueCommentInput,
  WorkflowIssueCreateInput,
  WorkflowIssueCreateManyInput,
  WorkflowIssueGetInput,
  WorkflowIssueMoveInput,
  WorkflowIssueNotifyInput,
  WorkflowIssueOpContext,
  WorkflowIssueOperations,
  WorkflowIssueOpKind,
  WorkflowIssueUpdateInput,
  WorkflowIssueWaitInput,
  WorkflowRunErrorCode,
} from '@harnesys/contracts';
import {
  WORKFLOW_ISSUE_OP_INPUT_SCHEMAS,
  WorkflowRunErrorCodeSchema,
  workflowIssueWaitIdsOf,
} from '@harnesys/contracts';
import { renderTemplate, renderTemplatesDeep } from 'harnesys';
import {
  WorkflowNotificationService,
  WorkflowNotifyTargetsUnresolvedError,
} from '../notifications/workflow-notification.service.ts';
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
  const rawInput =
    ctx.input !== null && typeof ctx.input === 'object' && !Array.isArray(ctx.input)
      ? (ctx.input as Record<string, unknown>)
      : {};
  const schema = WORKFLOW_ISSUE_OP_INPUT_SCHEMAS[node.operation];
  const parsedInput = schema.safeParse(rawInput);
  if (!parsedInput.success) {
    const details = parsedInput.error.issues.map((issue) => ({
      path: issue.path.map((part) => (typeof part === 'number' ? part : String(part))),
      message: issue.message,
      code: issue.code,
    }));
    return {
      kind: 'failed',
      error: {
        code: 'issue_op_failed',
        message: `issueOp "${node.id}" (${node.operation}) input is invalid: ${details
          .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
          .join('; ')}`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { operation: node.operation, issues: details },
      },
      failureKind: 'failed',
    };
  }
  const input = parsedInput.data as Record<string, unknown>;
  const opContext: WorkflowIssueOpContext = {
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    idempotencyKey:
      ctx.attempt.idempotencyKey ?? `${ctx.session.run.id}:${ctx.pathKey}:${ctx.attempt.attempt}`,
    initiator: ctx.session.run.initiator,
  };
  try {
    if (node.operation === 'wait') {
      return await executeIssueOpWaitAttempt(ctx, deps, opContext, input as WorkflowIssueWaitInput);
    }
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

async function executeIssueOpWaitAttempt(
  ctx: AttemptContext,
  deps: ActionHandlerDeps,
  opContext: WorkflowIssueOpContext,
  input: WorkflowIssueWaitInput,
): Promise<AttemptOutcome> {
  const startedMs = Date.parse(ctx.attempt.startedAt);
  const deadlineMs =
    input.timeoutMs === undefined || !Number.isFinite(startedMs)
      ? null
      : startedMs + Math.max(1, input.timeoutMs);
  await ctx.session.assertActiveRun();
  const polled = await deps.issueOperations.pollWait(opContext, input, deadlineMs);
  if (polled.status === 'ready') {
    return { kind: 'ok', output: polled.output };
  }
  if (ctx.step.status !== 'waiting') {
    await ctx.patchStep({ status: 'waiting' });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: ctx.node.id,
      kind: 'issue',
      issueIds: workflowIssueWaitIdsOf(input),
      until: input.until,
      mode: input.mode,
    });
  }
  await ctx.updateRun({ status: 'waiting', waitingReason: `issue:${ctx.pathKey}` });
  return { kind: 'pending', stepStatus: 'waiting' };
}

type IssueOpMethod = keyof WorkflowIssueOperations;

async function callIssueOp(
  operations: WorkflowIssueOperations,
  operation: WorkflowIssueOpKind,
  context: WorkflowIssueOpContext,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (operation) {
    case 'create':
      return await operations.create(context, input as WorkflowIssueCreateInput);
    case 'createMany':
      return await operations.createMany(context, input as WorkflowIssueCreateManyInput);
    case 'get':
      return await operations.get(context, input as WorkflowIssueGetInput);
    case 'update':
      return await operations.update(context, input as WorkflowIssueUpdateInput);
    case 'move':
      return await operations.move(context, input as WorkflowIssueMoveInput);
    case 'comment':
      return await operations.comment(context, input as WorkflowIssueCommentInput);
    case 'attach':
      return await operations.attach(context, input as WorkflowIssueAttachInput);
    case 'assign':
      return await operations.assign(context, input as WorkflowIssueAssignInput);
    case 'wait':
      return await operations.wait(context, input as WorkflowIssueWaitInput);
    case 'notify':
      return await operations.notify(context, input as WorkflowIssueNotifyInput);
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
        ...(error instanceof WorkflowNotifyTargetsUnresolvedError
          ? { details: error.details }
          : {}),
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
  const parsed = WorkflowRunErrorCodeSchema.safeParse(node.code);
  const code: WorkflowRunErrorCode = parsed.success ? parsed.data : 'internal_error';
  const message = renderTemplate(node.message, ctx.expressionContext);
  return {
    kind: 'failed',
    error: {
      code,
      message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      ...(node.details === undefined
        ? {}
        : { details: renderTemplatesDeep(node.details, ctx.expressionContext) }),
    },
    failureKind: 'failed',
  };
}

export type { IssueOpMethod };
