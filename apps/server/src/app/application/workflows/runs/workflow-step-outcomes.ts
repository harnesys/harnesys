import type { WorkflowAttemptStatus, WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import { isWorkflowEffectNode, validateNodeOutput, type WorkflowFailureKind } from 'harnesys';
import type { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { agentBudgetExhaustedOutcome } from './workflow-node-budget.ts';
import { failureResolution } from './workflow-step-failure.ts';
import {
  failureKindOfAttempt,
  invalidOutputCodeOf,
  usagePatch,
} from './workflow-step-outcome-helpers.ts';

export { failureKindOfAttempt, usagePatch };

import type { WorkflowAuditService } from './workflow-audit.service.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  AttemptUsagePatch,
  LeafStepResult,
} from './workflow-node-context.ts';

export interface WorkflowStepOutcomeDeps {
  artifacts: WorkflowArtifactService;
  audit?: WorkflowAuditService;
}

export class WorkflowStepOutcomeWriter {
  constructor(private readonly deps: WorkflowStepOutcomeDeps) {}

  async finishAttempt(ctx: AttemptContext, outcome: AttemptOutcome): Promise<LeafStepResult> {
    await ctx.session.assertActiveRun();
    const durationMs = Math.max(0, ctx.nowMs() - Date.parse(ctx.attempt.startedAt));
    if (outcome.kind === 'ok') {
      const budgetFailure = await agentBudgetExhaustedOutcome(ctx, outcome);
      if (budgetFailure !== undefined) {
        return await this.finishFailure(ctx, budgetFailure, durationMs);
      }
    }
    switch (outcome.kind) {
      case 'ok':
        return await this.finishOk(ctx, outcome, durationMs);
      case 'skipped':
        return await this.finishSkipped(ctx, outcome, durationMs);
      case 'failed':
        return await this.finishFailure(ctx, outcome, durationMs);
      case 'cancelled':
        return await this.finishCancelled(ctx, outcome, durationMs);
      case 'indeterminate':
        return await this.finishIndeterminate(ctx, outcome.error, outcome.usage, durationMs);
      case 'pending':
        return { kind: 'pending', stepStatus: ctx.step.status };
    }
  }

  private async finishOk(
    ctx: AttemptContext,
    outcome: Extract<AttemptOutcome, { kind: 'ok' }>,
    durationMs: number,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    const validation = validateNodeOutput(node, outcome.output);
    if (!validation.ok) {
      const error: WorkflowRunError = {
        code: invalidOutputCodeOf(node),
        message: `step output does not match outputSchema: ${validation.errors
          .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
          .join('; ')}`,
        nodeId: node.id,
        pathKey,
        details: { errors: validation.errors },
      };
      return await this.finishFailure(
        ctx,
        {
          kind: 'failed',
          error,
          failureKind:
            node.type === 'agent' ||
            node.type === 'llm' ||
            node.type === 'http' ||
            node.type === 'tool'
              ? 'invalid-output'
              : 'failed',
          ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
        },
        durationMs,
      );
    }
    const spill = await this.deps.artifacts.maybeSpill({
      orgId: session.run.orgId,
      runId: session.run.id,
      stepId: step.id,
      pathKey,
      output: outcome.output,
    });
    const artifactRefs = [...(outcome.artifactRefs ?? []), ...spill.artifactRefs];
    await session.updateAttempt(step, attempt.attempt, {
      status: 'ok',
      error: null,
      settledAt: nowIso,
      durationMs,
      ...usagePatch(outcome.usage),
    });
    const updated =
      (await session.updateStep(pathKey, {
        status: 'ok',
        output: spill.output,
        artifactRefs,
        error: null,
        settledAt: nowIso,
      })) ?? step;
    await this.addTerminalUsage(session, outcome.usage);
    await session.record('attempt.succeeded', { pathKey, attempt: attempt.attempt, durationMs });
    await session.record('step.succeeded', {
      pathKey,
      nodeId: node.id,
      attempt: attempt.attempt,
      ...(artifactRefs.length > 0 ? { artifactRefs } : {}),
    });
    session.emitRun('updated');
    await this.audit(session, node, pathKey, 'ok');
    return { kind: 'ok', output: outcome.output, step: updated };
  }

  private async finishSkipped(
    ctx: AttemptContext,
    outcome: Extract<AttemptOutcome, { kind: 'skipped' }>,
    durationMs: number,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    await session.updateAttempt(step, attempt.attempt, {
      status: 'ok',
      settledAt: nowIso,
      durationMs,
      ...usagePatch(outcome.usage),
    });
    const updated =
      (await session.updateStep(pathKey, {
        status: 'skipped',
        output: outcome.output ?? null,
        error: null,
        settledAt: nowIso,
      })) ?? step;
    await this.addTerminalUsage(session, outcome.usage);
    await session.record('attempt.succeeded', { pathKey, attempt: attempt.attempt, durationMs });
    await session.record('step.skipped', { pathKey, nodeId: node.id, attempt: attempt.attempt });
    session.emitRun('updated');
    return { kind: 'skipped', output: outcome.output, step: updated };
  }

  private async finishCancelled(
    ctx: AttemptContext,
    outcome: Extract<AttemptOutcome, { kind: 'cancelled' }>,
    durationMs: number,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    const errorField = outcome.error === undefined ? {} : { error: outcome.error };
    await session.updateAttempt(step, attempt.attempt, {
      status: 'cancelled',
      ...errorField,
      settledAt: nowIso,
      durationMs,
      ...usagePatch(outcome.usage),
    });
    const updated =
      (await session.updateStep(pathKey, {
        status: 'cancelled',
        ...errorField,
        settledAt: nowIso,
      })) ?? step;
    await this.addTerminalUsage(session, outcome.usage);
    await session.record('step.cancelled', {
      pathKey,
      nodeId: node.id,
      attempt: attempt.attempt,
      ...errorField,
    });
    session.emitRun('updated');
    return {
      kind: 'cancelled',
      ...errorField,
      step: updated,
    };
  }

  async finishIndeterminate(
    ctx: AttemptContext,
    rawError: WorkflowRunError,
    usage: AttemptUsagePatch | undefined,
    durationMs: number,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    const error: WorkflowRunError =
      rawError.code === 'indeterminate'
        ? rawError
        : {
            code: 'indeterminate',
            message: `step ${pathKey} ended in indeterminate state: ${rawError.message}`,
            nodeId: node.id,
            pathKey,
            details: { cause: rawError },
          };
    await session.updateAttempt(step, attempt.attempt, {
      status: 'indeterminate',
      error,
      settledAt: nowIso,
      durationMs,
      ...usagePatch(usage),
    });
    await this.addTerminalUsage(session, usage);
    const updated =
      (await session.updateStep(pathKey, {
        status: 'indeterminate',
        error,
        settledAt: nowIso,
      })) ?? step;
    await session.record('step.indeterminate', {
      pathKey,
      nodeId: node.id,
      attempt: attempt.attempt,
      error,
    });
    session.emitRun('updated');
    await this.audit(session, node, pathKey, 'indeterminate');
    return { kind: 'indeterminate', error, step: updated };
  }

  async audit(
    session: WorkflowExecutionSession,
    node: WorkflowNode,
    pathKey: string,
    result: 'ok' | 'failed' | 'indeterminate',
  ): Promise<void> {
    if (this.deps.audit === undefined || !isWorkflowEffectNode(node)) {
      return;
    }
    await this.deps.audit.record({
      orgId: session.run.orgId,
      actor: session.run.initiator,
      action: `workflow.step.${node.type}`,
      resource: `workflow_run:${session.run.id}/step:${pathKey}`,
      result,
    });
  }

  private async finishFailure(
    ctx: AttemptContext,
    outcome: Extract<AttemptOutcome, { kind: 'failed' }>,
    durationMs: number,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, graph, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    let attemptStatus: WorkflowAttemptStatus = 'failed';
    if (outcome.failureKind === 'timeout') {
      attemptStatus = 'timeout';
    } else if (outcome.failureKind === 'stalled') {
      attemptStatus = 'stalled';
    }
    await session.updateAttempt(step, attempt.attempt, {
      status: attemptStatus,
      error: outcome.error,
      ...(outcome.failureKind === 'stalled' ? { stallReason: 'stalled' } : {}),
      settledAt: nowIso,
      durationMs,
      ...usagePatch(outcome.usage),
    });
    await this.addTerminalUsage(session, outcome.usage);
    await session.record('attempt.failed', {
      pathKey,
      attempt: attempt.attempt,
      error: outcome.error,
      failureKind: outcome.failureKind,
    });
    await this.audit(
      session,
      node,
      pathKey,
      outcome.error.code === 'indeterminate' ? 'indeterminate' : 'failed',
    );
    const hasErrorEdge = graph.nodes[node.id]?.route.error !== undefined && node.onError !== 'fail';
    const resolution = failureResolution({
      node,
      attempt: attempt.attempt,
      failure: outcome.failureKind as WorkflowFailureKind,
      error: outcome.error,
      hasErrorEdge,
      pathKey,
    });
    if (resolution.action === 'retry') {
      await session.updateStep(pathKey, {
        status: 'waiting',
        error: resolution.error,
        output: undefined,
        settledAt: null,
      });
      await session.record('attempt.retrying', {
        pathKey,
        attempt: attempt.attempt,
        nextAttempt: resolution.nextAttempt,
        delayMs: resolution.delayMs,
        error: resolution.error,
      });
      session.emitRun('updated');
      return { kind: 'pending', stepStatus: 'waiting' };
    }
    if (resolution.action === 'indeterminate') {
      return await this.finishIndeterminate(ctx, resolution.error, undefined, durationMs);
    }
    const handle = resolution.action === 'error-edge' ? 'error' : 'fail';
    const updated =
      (await session.updateStep(pathKey, {
        status: 'failed',
        error: resolution.error,
        output: undefined,
        settledAt: nowIso,
      })) ?? step;
    await session.record('step.failed', {
      pathKey,
      nodeId: node.id,
      attempt: attempt.attempt,
      handle,
      error: resolution.error,
    });
    session.emitRun('updated');
    return { kind: 'failed', error: resolution.error, handle, step: updated };
  }

  private async addTerminalUsage(
    session: WorkflowExecutionSession,
    usage: AttemptUsagePatch | undefined,
  ): Promise<void> {
    if (usage === undefined) {
      return;
    }
    await session.incrementRunUsage({
      usd: usage.costUsd ?? 0,
      tokens: usage.tokens ?? 0,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
    });
  }
}
