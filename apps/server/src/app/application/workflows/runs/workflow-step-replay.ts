import type { WorkflowNode } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  computeStepInputHash,
  type WorkflowExpressionContext,
} from 'harnesys';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { LeafStepResult } from './workflow-node-context.ts';
import { buildNodeInput, inputContextForNode } from './workflow-node-input.ts';

const OVERRIDE_PREFIX = 'override:';

export interface EffectiveInputState {
  effectiveInput: unknown;
  effectiveHash: string;
  storedHash: string;
  hasErrorEdge: boolean;
  hasOverride: boolean;
}

function hasInputOverride(existing: WorkflowStepRecord | undefined): boolean {
  if (existing === undefined) {
    return false;
  }
  return existing.inputHash.startsWith(OVERRIDE_PREFIX) && existing.input !== undefined;
}

export function effectiveInputStateOf(
  input: {
    node: WorkflowNode;
    graph: CompiledWorkflowGraph;
    expressionContext: WorkflowExpressionContext;
  },
  existing: WorkflowStepRecord | undefined,
): EffectiveInputState {
  const { node, graph } = input;
  const hasOverride = hasInputOverride(existing);
  const computedInput = buildNodeInput(
    node,
    inputContextForNode(node, graph, input.expressionContext),
  );
  const effectiveInput = hasOverride ? existing?.input : computedInput;
  const effectiveHash = computeStepInputHash({ node, input: effectiveInput });
  const storedHash = hasOverride ? `${OVERRIDE_PREFIX}${effectiveHash}` : effectiveHash;
  const hasErrorEdge = graph.nodes[node.id]?.route.error !== undefined && node.onError !== 'fail';
  return {
    effectiveInput,
    effectiveHash,
    storedHash,
    hasErrorEdge,
    hasOverride,
  };
}

export function replayedTerminal(
  existing: WorkflowStepRecord,
  effectiveHash: string,
  hasOverride: boolean,
  hasErrorEdge: boolean,
  pathKey: string,
): LeafStepResult | undefined {
  const storedEffective = hasOverride
    ? existing.inputHash.slice(OVERRIDE_PREFIX.length)
    : existing.inputHash;
  switch (existing.status) {
    case 'ok':
      if (storedEffective !== effectiveHash) {
        return undefined;
      }
      return { kind: 'ok', output: existing.output ?? null, step: existing };
    case 'skipped':
      return { kind: 'skipped', output: existing.output ?? undefined, step: existing };
    case 'failed':
      return replayedFailure(existing, hasErrorEdge, pathKey);
    case 'cancelled':
      return {
        kind: 'cancelled',
        ...(existing.error === null ? {} : { error: existing.error }),
        step: existing,
      };
    case 'indeterminate':
      return {
        kind: 'indeterminate',
        error: existing.error ?? {
          code: 'indeterminate',
          message: `step ${pathKey} is indeterminate`,
          pathKey,
        },
        step: existing,
      };
    default:
      return undefined;
  }
}

function replayedFailure(
  existing: WorkflowStepRecord,
  hasErrorEdge: boolean,
  pathKey: string,
): LeafStepResult {
  const error = existing.error ?? {
    code: 'internal_error' as const,
    message: `step ${pathKey} failed`,
  };
  return { kind: 'failed', error, handle: hasErrorEdge ? 'error' : 'fail', step: existing };
}
