import type {
  WorkflowAttemptStatus,
  WorkflowNode,
  WorkflowRunError,
} from '@harnesys/contracts';
import {
  isWorkflowEffectNode,
  resolveStepFailure,
  validateNodeOutput,
  type WorkflowFailureKind,
} from 'harnesys';
import type {
  WorkflowAttemptRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowAuditService } from './workflow-audit.service.ts';
import type { WorkflowArtifactService } from './workflow-artifact.service.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  AttemptUsagePatch,
  LeafStepResult,
} from './workflow-node-context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface WorkflowStepOutcomeDeps {
  artifacts: WorkflowArtifactService;
  audit?: WorkflowAuditService;
}

export class WorkflowStepOutcomeWriter {
  constructor(private readonly deps: WorkflowStepOutcomeDeps) {}

  async finishAttempt(ctx: AttemptContext, outcome: AttemptOutcome): Promise<LeafStepResult> {
    const { session, node, pathKey, step, attempt } = ctx;
    const nowIso = ctx.nowIso();
    const durationMs = Math.max(0, ctx.nowMs() - Date.parse(attempt.startedAt));
    if (outcome.kind === 'ok') {
      const validation = validateNodeOutput(node, outcome.output);
      if (!validation.ok) {
        const code =
          node.type === 'agent'
            ? 'agent_invalid_output'
            : node.type === 'transform'
              ? 'transform_failed'
              : 'script_failed';
        const error: WorkflowRunError = {
          code,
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
            failureKind: node.type === 'agent' ? 'invalid-output' : 'failed',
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
    if (outcome.kind === 'skipped') {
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
    if (outcome.kind === 'failed') {
      return await this.finishFailure(ctx, outcome, durationMs);
    }
    if (outcome.kind === 'cancelled') {
      await session.updateAttempt(step, attempt.attempt, {
        status: 'cancelled',
        ...(outcome.error === undefined ? {} : { error: outcome.error }),
        settledAt: nowIso,
        durationMs,
        ...usagePatch(outcome.usage),
      });
      const updated =
        (await session.updateStep(pathKey, {
          status: 'cancelled',
          ...(outcome.error === undefined ? {} : { error: outcome.error }),
          settledAt: nowIso,
        })) ?? step;
      await this.addTerminalUsage(session, outcome.usage);
      await session.record('step.cancelled', {
        pathKey,
        nodeId: node.id,
        attempt: attempt.attempt,
        ...(outcome.error === undefined ? {} : { error: outcome.error }),
      });
      session.emitRun('updated');
      return {
        kind: 'cancelled',
        ...(outcome.error === undefined ? {} : { error: outcome.error }),
        step: updated,
      };
    }
    if (outcome.kind === 'indeterminate') {
      return await this.finishIndeterminate(ctx, outcome.error, outcome.usage, durationMs);
    }
    return { kind: 'pending', stepStatus: step.status };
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
    const attemptStatus: WorkflowAttemptStatus =
      outcome.failureKind === 'timeout'
        ? 'timeout'
        : outcome.failureKind === 'stalled'
          ? 'stalled'
          : 'failed';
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
    const resolution = resolveStepFailure({
      node,
      failedAttempt: attempt.attempt,
      failure: outcome.failureKind as WorkflowFailureKind,
      error: outcome.error,
      hasErrorEdge,
      pathKey,
    });
    if (resolution.action === 'retry') {
      const updated =
        (await session.updateStep(pathKey, {
          status: 'waiting',
          error: resolution.error,
          output: undefined,
          settledAt: null,
        })) ?? step;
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
    const current = session.run.usage;
    await session.updateRun({
      usage: {
        ...current,
        usd: current.usd + (usage.costUsd ?? 0),
        tokens: current.tokens + (usage.tokens ?? 0),
        cacheReadTokens: current.cacheReadTokens + (usage.cacheReadTokens ?? 0),
        cacheWriteTokens: current.cacheWriteTokens + (usage.cacheWriteTokens ?? 0),
      },
    });
  }
}

export function failureKindOfAttempt(attempt: WorkflowAttemptRecord): WorkflowFailureKind | undefined {
  if (attempt.status === 'failed') {
    return attempt.error?.code === 'agent_invalid_output' ? 'invalid-output' : 'failed';
  }
  if (attempt.status === 'timeout') {
    return 'timeout';
  }
  if (attempt.status === 'stalled') {
    return 'stalled';
  }
  if (attempt.status === 'indeterminate') {
    return 'indeterminate';
  }
  return undefined;
}

export function usagePatch(usage: AttemptUsagePatch | undefined) {
  if (usage === undefined) {
    return {};
  }
  return {
    costUsd: usage.costUsd ?? 0,
    tokens: usage.tokens ?? 0,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
  };
}
