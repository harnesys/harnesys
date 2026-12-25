import type { WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  isWorkflowEffectNode,
  resolveRetryPolicy,
  retryDelayMs,
  shouldRetryFailure,
  type WorkflowExpressionContext,
  type WorkflowFailureKind,
} from 'harnesys';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { createAttemptContext } from './workflow-attempt-context.ts';
import type { WorkflowAuditService } from './workflow-audit.service.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type {
  AttemptContext,
  AttemptOutcome,
  LeafStepResult,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import { startNewAttempt } from './workflow-step-attempt.ts';
import { failureKindOfAttempt, WorkflowStepOutcomeWriter } from './workflow-step-outcomes.ts';
import {
  type EffectiveInputState,
  effectiveInputStateOf,
  replayedTerminal,
} from './workflow-step-replay.ts';

const SYNC_NODE_TYPES: ReadonlySet<string> = new Set(['transform', 'branch', 'note', 'fail']);
const RECONCILABLE_EFFECT_TYPES: ReadonlySet<string> = new Set([
  'agent',
  'human',
  'wait',
  'subflow',
]);
const LEAF_NODE_TYPES: ReadonlySet<string> = new Set([
  'agent',
  'llm',
  'decision',
  'script',
  'http',
  'tool',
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
  preAttempt?: (
    attempt: number,
  ) => Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure>;
  execute: (ctx: AttemptContext) => Promise<AttemptOutcome>;
}

export interface WorkflowStepLifecycleDeps {
  artifacts: WorkflowArtifactService;
  audit?: WorkflowAuditService;
}

function isNonReconcilableEffect(node: WorkflowNode): boolean {
  if (node.type === 'issueOp' && node.operation === 'wait') {
    return false;
  }
  return !RECONCILABLE_EFFECT_TYPES.has(node.type) && isWorkflowEffectNode(node);
}

export class WorkflowStepLifecycle {
  private readonly outcomes: WorkflowStepOutcomeWriter;

  constructor(deps: WorkflowStepLifecycleDeps) {
    this.outcomes = new WorkflowStepOutcomeWriter(deps);
  }

  async runLeaf(input: RunLeafInput): Promise<LeafStepResult> {
    const { session, pathKey } = input;
    const existing = session.getStep(pathKey);
    const state = effectiveInputStateOf(input, existing);
    if (existing !== undefined) {
      const replay = replayedTerminal(
        existing,
        state.effectiveHash,
        state.hasOverride,
        state.hasErrorEdge,
        pathKey,
      );
      if (replay !== undefined) {
        return replay;
      }
    }
    const attempts = existing === undefined ? [] : await session.listAttempts(existing);
    const lastAttempt = attempts[attempts.length - 1];
    if (existing !== undefined) {
      const resumed = await this.resumeExistingAttempt(input, existing, lastAttempt, state);
      if (resumed !== undefined) {
        return resumed;
      }
    }
    return await startNewAttempt(
      {
        ...input,
        existing,
        attemptNo: (lastAttempt?.attempt ?? 0) + 1,
        effectiveInput: state.effectiveInput,
        storedHash: state.storedHash,
        hasErrorEdge: state.hasErrorEdge,
      },
      this.outcomes,
    );
  }

  private async resumeExistingAttempt(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    lastAttempt: WorkflowAttemptRecord | undefined,
    state: EffectiveInputState,
  ): Promise<LeafStepResult | undefined> {
    if (lastAttempt?.status === 'running') {
      return await this.handleRunningAttempt(input, existing, lastAttempt, state);
    }
    if (existing.status === 'waiting' && lastAttempt !== undefined) {
      const retry = await this.handleRetryWaiting(input, existing, lastAttempt, state.hasErrorEdge);
      if (retry !== undefined) {
        return retry;
      }
    }
    if (existing.status === 'running' && lastAttempt !== undefined) {
      return await this.resumeInterruptedRunning(input, existing, lastAttempt);
    }
    return undefined;
  }

  private async handleRunningAttempt(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    lastAttempt: WorkflowAttemptRecord,
    state: EffectiveInputState,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey } = input;
    if (isNonReconcilableEffect(node)) {
      return await this.markCrashedEffectIndeterminate(input, existing, lastAttempt);
    }
    if (SYNC_NODE_TYPES.has(node.type)) {
      await this.closeInterruptedSyncAttempt(session, existing, lastAttempt);
      return await startNewAttempt(
        {
          ...input,
          existing: (await session.getStep(pathKey)) ?? existing,
          attemptNo: lastAttempt.attempt + 1,
          effectiveInput: state.effectiveInput,
          storedHash: state.storedHash,
          hasErrorEdge: state.hasErrorEdge,
        },
        this.outcomes,
      );
    }
    return await this.reconcileActiveAttempt(input, existing, lastAttempt, state);
  }

  private async resumeInterruptedRunning(
    input: RunLeafInput,
    existing: WorkflowStepRecord,
    lastAttempt: WorkflowAttemptRecord,
  ): Promise<LeafStepResult | undefined> {
    const { session, node } = input;
    if (isNonReconcilableEffect(node)) {
      return await this.markCrashedEffectIndeterminate(input, existing, lastAttempt);
    }
    if (SYNC_NODE_TYPES.has(node.type)) {
      await this.closeInterruptedSyncAttempt(session, existing, lastAttempt);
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
    state: EffectiveInputState,
  ): Promise<LeafStepResult> {
    const { session, node, pathKey, graph, scopePrefix, expressionContext } = input;
    const ctx = createAttemptContext({
      session,
      node,
      graph,
      scopePrefix,
      pathKey,
      step: existing,
      attempt,
      input: state.effectiveInput,
      expressionContext,
      hasErrorEdge: state.hasErrorEdge,
    });
    await session.assertActiveRun();
    await ctx.patchStep({ inputHash: state.storedHash, input: state.effectiveInput });
    const outcome = await input.execute(ctx);
    if (outcome.kind === 'pending') {
      return {
        kind: 'pending',
        stepStatus:
          outcome.stepStatus ?? (await session.getStep(pathKey))?.status ?? existing.status,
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
}

export type { WorkflowFailureKind };
