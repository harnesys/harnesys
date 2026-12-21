import type { WorkflowLoopNode, WorkflowRunError } from '@harnesys/contracts';
import {
  decideLoopAfterIteration,
  deriveExpressionContext,
  loopIterationPathKey,
  planLoopIteration,
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  type WorkflowExpressionContext,
  type WorkflowStepContextValue,
  WorkflowSemanticError,
} from 'harnesys';
import {
  failContainer,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { toExpressionContextValue } from './workflow-execution.context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { ContainerRunDeps } from './workflow-container.runner.ts';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { scopeOutcomeOf } from './workflow-scope-outcome.ts';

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

function loopContext(
  session: WorkflowExecutionSession,
  node: WorkflowLoopNode,
  scopePrefix: string,
  base: WorkflowExpressionContext,
  iteration: number,
): WorkflowExpressionContext {
  const containerPrefix = `${scopePrefix}/loop:${node.id}`;
  const inner: Array<{ step: WorkflowStepRecord; iterationIndex: number }> = [];
  for (const step of session.allSteps()) {
    if (step.nodeType === 'loop' || step.nodeType === 'foreach' || step.nodeType === 'parallel') {
      continue;
    }
    const iterationIndex = loopIterationIndex(step.pathKey, containerPrefix);
    if (iterationIndex === undefined || iterationIndex > iteration) {
      continue;
    }
    inner.push({ step, iterationIndex });
  }
  inner.sort((left, right) => {
    if (left.iterationIndex !== right.iterationIndex) {
      return left.iterationIndex - right.iterationIndex;
    }
    return (left.step.settledAt ?? '').localeCompare(right.step.settledAt ?? '');
  });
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
  const { session, node, compiledNode, parentGraph, scopePrefix, pathKey, expressionContext, deps, runGraph } = input;
  const prepared = await prepareContainer({
    session,
    node,
    pathKey,
    parentGraph,
    expressionContext,
  });
  if (prepared.kind !== 'run') {
    return preparedContainerResult(prepared);
  }
  if (compiledNode.body === undefined) {
    return await failContainer({
      session,
      node,
      pathKey,
      parentGraph,
      error: {
        code: 'internal_error',
        message: 'loop body graph is missing',
        nodeId: node.id,
        pathKey,
      },
    });
  }
  const bodyGraph = compiledNode.body;
  const completed: unknown[] = [];
  let iteration = 0;
  for (;;) {
    const iterationPrefix = loopIterationPathKey(scopePrefix, node, iteration);
    const outcome = scopeOutcomeOf(session, iterationPrefix);
    if (outcome.status === 'ok') {
      completed.push(outcome.output);
      const done = await decideUntil(input, iteration, completed);
      if (done.kind !== 'continue') {
        return done;
      }
      iteration += 1;
      continue;
    }
    if (outcome.status === 'failed' || outcome.status === 'indeterminate' || outcome.status === 'cancelled') {
      const error: WorkflowRunError =
        outcome.status === 'cancelled'
          ? (outcome.error ?? { code: 'cancelled', message: 'loop iteration was cancelled' })
          : outcome.error;
      return await failContainer({ session, node, pathKey, parentGraph, error });
    }
    if (outcome.status === 'active') {
      const result = await runGraph({
        session,
        graph: bodyGraph,
        scopePrefix: iterationPrefix,
        expressionContext: loopContext(session, node, scopePrefix, expressionContext, iteration),
      });
      const handled = await handleIterationResult(input, result);
      if (handled === undefined) {
        return { kind: 'pending' };
      }
      if (handled.kind !== 'ok') {
        return handled;
      }
      completed.push(handled.output);
      const done = await decideUntil(input, iteration, completed);
      if (done.kind !== 'continue') {
        return done;
      }
      iteration += 1;
      continue;
    }
    let decision;
    try {
      decision = await planLoopIteration({
        node,
        port: deps.expressions,
        context: loopContext(session, node, scopePrefix, expressionContext, iteration),
        completedIterations: iteration,
        options: loopExpressionOptions(session, pathKey, iteration),
      });
    } catch (error) {
      return await failContainer({
        session,
        node,
        pathKey,
        parentGraph,
        error: semanticErrorToRunError(error, node.id, pathKey),
      });
    }
    if (decision.action === 'done' || decision.action === 'exhausted') {
      return await succeedContainer(session, node, pathKey, {
        iterations: completed,
        exhausted: decision.action === 'exhausted',
      });
    }
    const result = await runGraph({
      session,
      graph: bodyGraph,
      scopePrefix: iterationPrefix,
      expressionContext: loopContext(session, node, scopePrefix, expressionContext, iteration),
    });
    const handled = await handleIterationResult(input, result);
    if (handled === undefined) {
      return { kind: 'pending' };
    }
    if (handled.kind !== 'ok') {
      return handled;
    }
    completed.push(handled.output);
    const done = await decideUntil(input, iteration, completed);
    if (done.kind !== 'continue') {
      return done;
    }
    iteration += 1;
  }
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
    error:
      result.error ?? { code: 'cancelled', message: 'loop iteration was cancelled' },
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
      context: loopContext(
        input.session,
        input.node,
        input.scopePrefix,
        input.expressionContext,
        iteration,
      ),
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
