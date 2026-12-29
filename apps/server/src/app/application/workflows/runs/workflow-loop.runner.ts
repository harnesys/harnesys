import type { WorkflowLoopNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  decideLoopAfterIteration,
  deriveExpressionContext,
  type LoopDecision,
  loopIterationPathKey,
  planLoopIteration,
  type WorkflowExpressionContext,
  WorkflowSemanticError,
  type WorkflowStepContextValue,
} from 'harnesys';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { ContainerRunDeps } from './workflow-container.runner.ts';
import {
  failContainer,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import { toExpressionContextValue } from './workflow-execution.context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { type ScopeOutcome, scopeOutcomeOf } from './workflow-scope-outcome.ts';

export interface LoopRunInput {
  session: WorkflowExecutionSession;
  node: WorkflowLoopNode;
  compiledNode: CompiledWorkflowNode;
  parentGraph: CompiledWorkflowGraph;
  scopePrefix: string;
  pathKey: string;
  expressionContext: WorkflowExpressionContext;
  deps: ContainerRunDeps;
  runGraph: (input: RunGraphInput) => Promise<GraphResult>;
}

function loopExpressionOptions(
  session: WorkflowExecutionSession,
  pathKey: string,
  iteration: number,
) {
  const startedMs = Date.parse(session.run.startedAt ?? session.run.createdAt);
  return {
    now: Number.isFinite(startedMs) ? startedMs : session.nowMs(),
    randomSeed: `${session.run.id}:${pathKey}:${iteration}`,
  };
}

function loopContext(input: {
  session: WorkflowExecutionSession;
  node: WorkflowLoopNode;
  scopePrefix: string;
  base: WorkflowExpressionContext;
  iteration: number;
  innerIteration: number | undefined;
}): WorkflowExpressionContext {
  const { session, node, scopePrefix, base, iteration, innerIteration } = input;
  const containerPrefix = `${scopePrefix}/loop:${node.id}`;
  const inner: Array<{ step: WorkflowStepRecord; iterationIndex: number }> = [];
  if (innerIteration !== undefined) {
    for (const step of session.allSteps()) {
      if (step.nodeType === 'loop' || step.nodeType === 'foreach' || step.nodeType === 'parallel') {
        continue;
      }
      const iterationIndex = loopIterationIndex(step.pathKey, containerPrefix);
      if (iterationIndex !== innerIteration) {
        continue;
      }
      inner.push({ step, iterationIndex });
    }
    inner.sort((left, right) =>
      (left.step.settledAt ?? '').localeCompare(right.step.settledAt ?? ''),
    );
  }
  const steps: Record<string, WorkflowStepContextValue> = { ...base.steps };
  for (const { step } of inner) {
    steps[step.nodeId] = toExpressionContextValue(step);
  }
  return deriveExpressionContext(base, { iteration, steps });
}

function loopIterationIndex(pathKey: string, containerPrefix: string): number | undefined {
  const marker = `${containerPrefix}[`;
  if (!pathKey.startsWith(marker)) {
    return undefined;
  }
  const remainder = pathKey.slice(marker.length);
  const closing = remainder.indexOf(']');
  if (closing <= 0) {
    return undefined;
  }
  const rawIndex = remainder.slice(0, closing);
  if (!/^\d+$/.test(rawIndex)) {
    return undefined;
  }
  return Number(rawIndex);
}

export async function runLoopContainer(input: LoopRunInput): Promise<GraphResult> {
  const { session, node, compiledNode, parentGraph, expressionContext } = input;
  const prepared = await prepareContainer({
    session,
    node,
    pathKey: input.pathKey,
    parentGraph,
    expressionContext,
  });
  if (prepared.kind !== 'run') {
    return preparedContainerResult(prepared);
  }
  if (compiledNode.body === undefined) {
    return await failLoop(input, {
      code: 'internal_error',
      message: 'loop body graph is missing',
      nodeId: node.id,
      pathKey: input.pathKey,
    });
  }
  const bodyGraph = compiledNode.body;
  const completed: unknown[] = [];
  let iteration = 0;
  for (;;) {
    const result = await advanceLoopIteration(input, bodyGraph, iteration, completed);
    if (result.kind !== 'continue') {
      return result;
    }
    iteration += 1;
  }
}

async function advanceLoopIteration(
  input: LoopRunInput,
  bodyGraph: CompiledWorkflowGraph,
  iteration: number,
  completed: unknown[],
): Promise<GraphResult | { kind: 'continue' }> {
  const { session, node, scopePrefix } = input;
  const iterationPrefix = loopIterationPathKey(scopePrefix, node, iteration);
  const outcome = scopeOutcomeOf(session, iterationPrefix);
  const failure = failureOfLoopOutcome(outcome);
  if (failure !== undefined) {
    return await failLoop(input, failure);
  }
  if (outcome.status === 'ok') {
    completed.push(outcome.output);
    return await decideUntil(input, iteration, completed);
  }
  if (outcome.status === 'new') {
    const planned = await planIteration(input, iteration, completed);
    if (planned.kind !== 'continue') {
      return planned;
    }
  }
  return await runBodyIteration(input, bodyGraph, iterationPrefix, iteration, completed);
}

function failureOfLoopOutcome(outcome: ScopeOutcome): WorkflowRunError | undefined {
  if (outcome.status === 'failed' || outcome.status === 'indeterminate') {
    return outcome.error;
  }
  if (outcome.status === 'cancelled') {
    return outcome.error ?? { code: 'cancelled', message: 'loop iteration was cancelled' };
  }
  return undefined;
}

async function planIteration(
  input: LoopRunInput,
  iteration: number,
  completed: unknown[],
): Promise<GraphResult | { kind: 'continue' }> {
  let decision: LoopDecision;
  try {
    decision = await planLoopIteration({
      node: input.node,
      port: input.deps.expressions,
      context: loopContext({
        session: input.session,
        node: input.node,
        scopePrefix: input.scopePrefix,
        base: input.expressionContext,
        iteration,
        innerIteration: iteration > 0 ? iteration - 1 : undefined,
      }),
      completedIterations: iteration,
      options: loopExpressionOptions(input.session, input.pathKey, iteration),
    });
  } catch (error) {
    return await failLoop(input, semanticErrorToRunError(error, input.node.id, input.pathKey));
  }
  if (decision.action === 'done' || decision.action === 'exhausted') {
    return await succeedContainer(input.session, input.node, input.pathKey, {
      iterations: completed,
      exhausted: decision.action === 'exhausted',
    });
  }
  return { kind: 'continue' };
}

async function runBodyIteration(
  input: LoopRunInput,
  bodyGraph: CompiledWorkflowGraph,
  iterationPrefix: string,
  iteration: number,
  completed: unknown[],
): Promise<GraphResult | { kind: 'continue' }> {
  const result = await input.runGraph({
    session: input.session,
    graph: bodyGraph,
    scopePrefix: iterationPrefix,
    expressionContext: loopContext({
      session: input.session,
      node: input.node,
      scopePrefix: input.scopePrefix,
      base: input.expressionContext,
      iteration,
      innerIteration: iteration,
    }),
  });
  const handled = await handleIterationResult(input, result);
  if (handled === undefined) {
    return { kind: 'pending' };
  }
  if (handled.kind !== 'ok') {
    return handled;
  }
  completed.push(handled.output);
  return await decideUntil(input, iteration, completed);
}

async function failLoop(input: LoopRunInput, error: WorkflowRunError): Promise<GraphResult> {
  return await failContainer({
    session: input.session,
    node: input.node,
    pathKey: input.pathKey,
    parentGraph: input.parentGraph,
    error,
  });
}

async function handleIterationResult(
  input: LoopRunInput,
  result: GraphResult,
): Promise<GraphResult | { kind: 'ok'; output: unknown } | undefined> {
  if (result.kind === 'pending') {
    return undefined;
  }
  if (result.kind === 'blocked') {
    return result;
  }
  if (result.kind === 'ok') {
    return { kind: 'ok', output: result.output };
  }
  return await failContainer({
    session: input.session,
    node: input.node,
    pathKey: input.pathKey,
    parentGraph: input.parentGraph,
    error: result.error ?? { code: 'cancelled', message: 'loop iteration was cancelled' },
  });
}

async function decideUntil(
  input: LoopRunInput,
  iteration: number,
  completed: unknown[],
): Promise<GraphResult | { kind: 'continue' }> {
  try {
    const decision = await decideLoopAfterIteration({
      node: input.node,
      port: input.deps.expressions,
      context: loopContext({
        session: input.session,
        node: input.node,
        scopePrefix: input.scopePrefix,
        base: input.expressionContext,
        iteration,
        innerIteration: iteration,
      }),
      iteration,
      options: loopExpressionOptions(input.session, input.pathKey, iteration),
    });
    if (decision.done) {
      return await succeedContainer(input.session, input.node, input.pathKey, {
        iterations: completed,
        exhausted: false,
      });
    }
    return { kind: 'continue' };
  } catch (error) {
    return await failContainer({
      session: input.session,
      node: input.node,
      pathKey: input.pathKey,
      parentGraph: input.parentGraph,
      error: semanticErrorToRunError(error, input.node.id, input.pathKey),
    });
  }
}

function semanticErrorToRunError(
  error: unknown,
  nodeId: string,
  pathKey: string,
): WorkflowRunError {
  if (error instanceof WorkflowSemanticError) {
    return {
      code: error.code,
      message: error.message,
      nodeId,
      pathKey,
      ...(error.details === undefined ? {} : { details: error.details }),
    };
  }
  return {
    code: 'internal_error',
    message: error instanceof Error ? error.message : String(error),
    nodeId,
    pathKey,
  };
}
