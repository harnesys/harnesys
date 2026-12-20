import type { WorkflowNode } from '@harnesys/contracts';
import type { CompiledWorkflowGraph, WorkflowExpressionContext } from 'harnesys';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { AttemptContext } from './workflow-node-context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { buildNodeInput, inputContextForNode } from './workflow-node-input.ts';

export function createAttemptContext(input: {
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
  const { session, step, attempt } = input;
  return {
    session,
    node: input.node,
    graph: input.graph,
    scopePrefix: input.scopePrefix,
    pathKey: input.pathKey,
    step,
    attempt,
    input: input.input,
    computedInput: buildNodeInput(
      input.node,
      inputContextForNode(input.node, input.graph, input.expressionContext),
    ),
    expressionContext: input.expressionContext,
    hasErrorEdge: input.hasErrorEdge,
    patchAttempt: async (patch) => {
      await session.updateAttempt(step, attempt.attempt, patch);
    },
    patchStep: async (patch) => {
      await session.updateStep(input.pathKey, patch);
    },
    updateRun: async (patch) => await session.updateRun(patch),
    record: async (type, payload) => {
      await session.record(type, payload);
    },
    nowMs: () => session.nowMs(),
    nowIso: () => session.nowIso(),
    newId: () => session.newId(),
  };
}
