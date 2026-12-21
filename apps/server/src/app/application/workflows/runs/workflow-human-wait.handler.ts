import type { HumanNode, WaitNode } from '@harnesys/contracts';
import { WORKFLOW_WAIT_MAX_MS } from '@harnesys/contracts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface HumanHandlerDeps {
  tasks: WorkflowHumanTaskRepositoryPort;
  service: WorkflowHumanTaskService;
}

export async function executeHumanAttempt(
  ctx: AttemptContext,
  deps: HumanHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as HumanNode;
  if (ctx.attempt.humanTaskId === null || ctx.attempt.humanTaskId === undefined) {
    const task = await deps.service.createForStep({
      run: ctx.session.run,
      step: ctx.step,
      node,
      expressionContext: ctx.expressionContext,
    });
    await ctx.patchAttempt({ humanTaskId: task.id });
    await ctx.patchStep({ status: 'waiting' });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: node.id,
      kind: 'human',
      humanTaskId: task.id,
      taskKind: task.kind,
    });
    await ctx.updateRun({ status: 'waiting', waitingReason: `human:${ctx.pathKey}` });
    return { kind: 'pending', stepStatus: 'waiting' };
  }
  const task = await deps.tasks.findById(ctx.attempt.humanTaskId);
  if (task === undefined) {
    return {
      kind: 'failed',
      error: {
        code: 'internal_error',
        message: `human task ${ctx.attempt.humanTaskId} was not found`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
      },
      failureKind: 'failed',
    };
  }
  switch (task.status) {
    case 'pending':
      if (ctx.step.status !== 'waiting') {
        await ctx.patchStep({ status: 'waiting' });
        await ctx.record('step.waiting', {
          pathKey: ctx.pathKey,
          nodeId: node.id,
          kind: 'human',
          humanTaskId: task.id,
          taskKind: task.kind,
        });
      }
      return { kind: 'pending', stepStatus: 'waiting' };
    case 'answered':
      return { kind: 'ok', output: task.response ?? null };
    case 'expired':
      if (ctx.step.status !== 'failed') {
        await ctx.record('human.expired', { taskId: task.id, pathKey: ctx.pathKey });
      }
      return {
        kind: 'failed',
        error: {
          code: 'human_timeout',
          message: `human task "${task.payload.title}" expired before an answer was provided`,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: {
            taskId: task.id,
            onTimeout: node.onTimeout,
            deadlineAt: task.deadlineAt ?? null,
          },
        },
        failureKind: 'timeout',
      };
    case 'cancelled':
      return {
        kind: 'cancelled',
        error: {
          code: 'cancelled',
          message: `human task "${task.payload.title}" was cancelled`,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: { taskId: task.id },
        },
      };
  }
}

export interface WaitHandlerDeps {
  waitEvents: WorkflowWaitEventPort;
}

export async function executeWaitAttempt(
  ctx: AttemptContext,
  deps: WaitHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as WaitNode;
  const waitFor = node.waitFor;
  if (waitFor.kind === 'timer') {
    const startedMs = Date.parse(ctx.attempt.startedAt);
    const elapsed = Number.isFinite(startedMs) ? ctx.nowMs() - startedMs : 0;
    if (elapsed >= waitFor.durationMs) {
      return {
        kind: 'ok',
        output: { kind: 'timer', durationMs: waitFor.durationMs, waitedMs: elapsed },
      };
    }
    if (ctx.step.status !== 'waiting') {
      await ctx.patchStep({ status: 'waiting' });
      await ctx.record('step.waiting', {
        pathKey: ctx.pathKey,
        nodeId: node.id,
        kind: 'timer',
        fireAt: new Date(startedMs + waitFor.durationMs).toISOString(),
      });
    }
    await ctx.updateRun({ status: 'waiting', waitingReason: `wait:${ctx.pathKey}` });
    return { kind: 'pending', stepStatus: 'waiting' };
  }
  const timeoutMs = node.timeoutMs ?? WORKFLOW_WAIT_MAX_MS;
  await deps.waitEvents.start({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    eventName: waitFor.eventName,
    ...(waitFor.filter === undefined ? {} : { filter: waitFor.filter }),
    timeoutMs,
    startedAt: ctx.attempt.startedAt,
  });
  const polled = await deps.waitEvents.poll({
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
  });
  if (polled.status === 'matched') {
    return {
      kind: 'ok',
      output: { kind: 'event', eventName: waitFor.eventName, payload: polled.payload },
    };
  }
  if (polled.status === 'timeout') {
    return {
      kind: 'failed',
      error: {
        code: 'wait_timeout',
        message: `wait step timed out waiting for event ${waitFor.eventName}`,
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { eventName: waitFor.eventName, timeoutMs },
      },
      failureKind: 'timeout',
    };
  }
  if (ctx.step.status !== 'waiting') {
    await ctx.patchStep({ status: 'waiting' });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: node.id,
      kind: 'event',
      eventName: waitFor.eventName,
    });
  }
  await ctx.updateRun({ status: 'waiting', waitingReason: `wait:${ctx.pathKey}` });
  return { kind: 'pending', stepStatus: 'waiting' };
}
