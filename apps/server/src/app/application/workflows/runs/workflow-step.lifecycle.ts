import type {
  WorkflowNode,
  WorkflowRunError,
} from '@harnesys/contracts';
import {
  computeStepInputHash,
  isWorkflowEffectNode,
  resolveRetryPolicy,
  retryDelayMs,
  shouldRetryFailure,
  type CompiledWorkflowGraph,
  type WorkflowExpressionContext,
  type WorkflowFailureKind,
} from 'harnesys';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowAuditService } from './workflow-audit.service.ts';
import type { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { createAttemptContext } from './workflow-attempt-context.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  LeafStepResult,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import { buildNodeInput, inputContextForNode } from './workflow-node-input.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import {
  failureKindOfAttempt,
  WorkflowStepOutcomeWriter,
} from './workflow-step-outcomes.ts';
import {
  settlePreAttemptWaiting,
  settlePreAttemptFailure,
  startNewAttempt,
} from './workflow-step-attempt.ts';

const OVERRIDE_PREFIX = 'override:';
const SYNC_NODE_TYPES: ReadonlySet<string> = new Set(['transform', 'branch', 'note', 'fail']);
const RECONCILABLE_EFFECT_TYPES: ReadonlySet<string> = new Set([
  'agent',
  'human',
  'wait',
  'subflow',
]);
const LEAF_NODE_TYPES: ReadonlySet<string> = new Set([
  'agent',
  'decision',
  'script',
  'transform',
  'branch',
  'human',
  'wait',
  'subflow',
  'issueOp',
  'notify',
  'note',
  'fail',
]);

export function isLeafNode(node: WorkflowNode): boolean {
  return LEAF_NODE_TYPES.has(node.type);
}

export interface RunLeafInput {
  session: WorkflowExecutionSession;
  graph: CompiledWorkflowGraph;
  node: WorkflowNode;
  pathKey: string;
  scopePrefix: string;
  expressionContext: WorkflowExpressionContext;
  preAttempt?: (attempt: number) => Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure>;
  execute: (ctx: AttemptContext) => Promise<AttemptOutcome>;
}

export interface WorkflowStepLifecycleDeps {
  artifacts: WorkflowArtifactService;
  audit?: WorkflowAuditService;
}

export class WorkflowStepLifecycle {
  private readonly outcomes: WorkflowStepOutcomeWriter;

  constructor(deps: WorkflowStepLifecycleDeps) {
    this.outcomes = new WorkflowStepOutcomeWriter(deps);
  }

  async runLeaf(input: RunLeafInput): Promise<LeafStepResult> {
    const { session, node, pathKey, graph } = input;
    const existing = session.getStep(pathKey);
    const hasOverride =
      existing !== undefined &&
      existing.inputHash.startsWith(OVERRIDE_PREFIX) &&
      existing.input !== undefined;
    const computedInput = buildNodeInput(
      node,
      inputContextForNode(node, graph, input.expressionContext),
    );
    const effectiveInput = hasOverride ? existing?.input : computedInput;
    const effectiveHash = computeStepInputHash({ node, input: effectiveInput });
    const storedHash = hasOverride ? `${OVERRIDE_PREFIX}${effectiveHash}` : effectiveHash;
    const hasErrorEdge = graph.nodes[node.id]?.route.error !== undefined && node.onError !== 'fail';
    if (existing !== undefined) {
      const replay = this.replayedTerminal(existing, effectiveHash, hasOverride, hasErrorEdge, pathKey);
      if (replay !== undefined) {
        return replay;
      }
    }
    const attempts = existing === undefined ? [] : await session.listAttempts(existing);
    const lastAttempt = attempts[attempts.length - 1];
    if (existing !== undefined && lastAttempt?.status === 'running') {
      if (!RECONCILABLE_EFFECT_TYPES.has(node.type) && isWorkflowEffectNode(node)) {
        return await this.markCrashedEffectIndeterminate(input, existing, lastAttempt);
      }
      if (SYNC_NODE_TYPES.has(node.type)) {
        await this.closeInterruptedSyncAttempt(session, existing, lastAttempt);
        return await startNewAttempt(
          {
            ...input,
            existing: (await session.getStep(pathKey)) ?? existing,
            attemptNo: lastAttempt.attempt + 1,
            effectiveInput,
            storedHash,
            hasErrorEdge,
          },
          this.outcomes,
        );
      }
      return await this.reconcileActiveAttempt(input, existing, lastAttempt, effectiveInput, storedHash, hasErrorEdge);
    }
    if (existing !== undefined && existing.status === 'waiting' && lastAttempt !== undefined) {
      const retry = await this.handleRetryWaiting(input, existing, lastAttempt, hasErrorEdge);
      if (retry !== undefined) {
        return retry;
      }
    }
    if (existing !== undefined && existing.status === 'running' && lastAttempt !== undefined) {
      if (!RECONCILABLE_EFFECT_TYPES.has(node.type) && isWorkflowEffectNode(node)) {
        return await this.markCrashedEffectIndeterminate(input, existing, lastAttempt);
      }
      if (SYNC_NODE_TYPES.has(node.type)) {
        await this.closeInterruptedSyncAttempt(session, existing, lastAttempt);
      }
    }
    const nextAttempt = (lastAttempt?.attempt ?? 0) + 1;
    return await startNewAttempt(
      {
        ...input,
        existing,
        attemptNo: nextAttempt,
        effectiveInput,
        storedHash,
        hasErrorEdge,
      },
      this.outcomes,
    );
  }

  private replayedTerminal(
    existing: WorkflowStepRecord,
    effectiveHash: string,
    hasOverride: boolean,
    hasErrorEdge: boolean,
    pathKey: string,
  ): LeafStepResult | undefined {
    const storedEffective = hasOverride
      ? existing.inputHash.slice(OVERRIDE_PREFIX.length)
      : existing.inputHash;
    if (existing.status === 'ok') {
      if (storedEffective === effectiveHash) {
        return { kind: 'ok', output: existing.output ?? null, step: existing };
      }
      return undefined;
    }
    if (existing.status === 'skipped') {
      return { kind: 'skipped', output: existing.output ?? undefined, step: existing };
    }
    if (existing.status === 'failed') {
      const error = existing.error ?? {
        code: 'internal_error' as const,
        message: `step ${pathKey} failed`,
      };
      return { kind: 'failed', error, handle: hasErrorEdge ? 'error' : 'fail', step: existing };
    }
    if (existing.status === 'cancelled') {
      return {
        kind: 'cancelled',
        ...(existing.error === null ? {} : { error: existing.error }),
        step: existing,
      };
    }
    if (existing.status === 'indeterminate') {
      return {
        kind: 'indeterminate',
        error: existing.error ?? {
          code: 'indeterminate',
          message: `step ${pathKey} is indeterminate`,
          pathKey,
        },
        step: existing,
      };
    }
    return undefined;
  }

  private async handleRetryWaiting(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    lastAttempt: WorkflowAttemptRecord,
    hasErrorEdge: boolean,
  ): Promise<LeafStepResult | undefined> {
    const { session, node, pathKey } = input;
    const kind = failureKindOfAttempt(lastAttempt);
    if (kind === undefined) {
      return undefined;
    }
    const policy = resolveRetryPolicy(node);
    if (!shouldRetryFailure(policy, lastAttempt.attempt, kind)) {
      await session.updateStep(pathKey, { status: 'failed', settledAt: session.nowIso() });
      return {
        kind: 'failed',
        error: existing.error ?? {
          code: 'internal_error',
          message: `step ${pathKey} failed`,
        },
        handle: hasErrorEdge ? 'error' : 'fail',
        step: (await session.getStep(pathKey)) ?? existing,
      };
    }
    const delayMs = retryDelayMs(policy, lastAttempt.attempt);
    const settledMs = Date.parse(lastAttempt.settledAt ?? lastAttempt.startedAt);
    if (Number.isFinite(settledMs) && session.nowMs() < settledMs + delayMs) {
      return { kind: 'pending', stepStatus: 'waiting' };
    }
    return undefined;
  }

  private async reconcileActiveAttempt(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
    effectiveInput: unknown,
    storedHash: string,
    hasErrorEdge: boolean,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, graph, scopePrefix, expressionContext } = input;
    const ctx = this.attemptContext({
      session,
      node,
      graph,
      scopePrefix,
      pathKey,
      step: existing,
      attempt,
      input: effectiveInput,
      expressionContext,
      hasErrorEdge,
    });
    await ctx.patchStep({ inputHash: storedHash, input: effectiveInput });
    const outcome = await input.execute(ctx);
    if (outcome.kind === 'pending') {
      return {
        kind: 'pending',
        stepStatus: outcome.stepStatus ?? (await session.getStep(pathKey))?.status ?? existing.status,
      };
    }
    return await this.outcomes.finishAttempt(ctx, outcome);
  }

  private async markCrashedEffectIndeterminate(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey } = input;
    const error: WorkflowRunError = {
      code: 'indeterminate',
      message: `effect step ${pathKey} was interrupted before a result was recorded; explicit retry with an idempotency key is required`,
      nodeId: node.id,
      pathKey,
      details: { interruptedAttempt: attempt.attempt, nodeType: node.type },
    };
    const nowIso = session.nowIso();
    await session.updateAttempt(existing, attempt.attempt, {
      status: 'indeterminate',
      error,
      settledAt: nowIso,
      durationMs: Math.max(0, session.nowMs() - Date.parse(attempt.startedAt)),
    });
    const updated = await session.updateStep(pathKey, {
      status: 'indeterminate',
      error,
      settledAt: nowIso,
    });
    await session.record('step.indeterminate', { pathKey, nodeId: node.id, error });
    session.emitRun('updated');
    return { kind: 'indeterminate', error, step: updated ?? existing };
  }

  private async closeInterruptedSyncAttempt(
    session: WorkflowExecutionSession,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
  ): Promise<void> {
    await session.updateAttempt(step, attempt.attempt, {
      status: 'failed',
      error: {
        code: 'internal_error',
        message: 'pure step attempt was interrupted by a runtime restart and will be recomputed',
      },
      settledAt: session.nowIso(),
    });
    await session.updateStep(step.pathKey, { status: 'queued', error: null });
  }

  private attemptContext(input: {
    session: WorkflowExecutionSession;
    node: WorkflowNode;
    graph: CompiledWorkflowGraph;
    scopePrefix: string;
    pathKey: string;
    step: WorkflowStepRecord;
    attempt: WorkflowAttemptRecord;
    input: unknown;
    expressionContext: WorkflowExpressionContext;
    hasErrorEdge: boolean;
  }): AttemptContext {
    return createAttemptContext(input);
  }
}

export type { WorkflowFailureKind };
