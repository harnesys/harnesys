import type { WorkflowHandle, WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowNode,
  computeStepInputHash,
  nodePathKey,
  renderTemplatesDeep,
  stopReasonForErrorCode,
  type WorkflowExpressionContext,
} from 'harnesys';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import { type ContainerRunDeps, runForeachContainer } from './workflow-container.runner.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { runLoopContainer } from './workflow-loop.runner.ts';
import type { WorkflowNodeExecutor } from './workflow-node-executor.ts';
import { runParallelContainer } from './workflow-parallel.runner.ts';

const MAX_TRANSITIONS_PER_TICK = 50_000;

type ContainerNode = Extract<WorkflowNode, { type: 'foreach' | 'parallel' | 'loop' }>;

type TraversalStep =
  | { kind: 'move'; nodeId: string; lastOutput: unknown }
  | { kind: 'return'; result: GraphResult };

export interface WorkflowGraphRunnerDeps {
  nodeExecutor: WorkflowNodeExecutor;
  containerDeps: ContainerRunDeps;
}

export class WorkflowGraphRunner {
  constructor(private readonly deps: WorkflowGraphRunnerDeps) {}

  async runGraph(input: RunGraphInput): Promise<GraphResult> {
    let currentNodeId = input.graph.startId;
    let lastOutput: unknown = input.lastOutput ?? null;
    let transitions = 0;
    while (currentNodeId.length > 0) {
      transitions += 1;
      if (transitions > MAX_TRANSITIONS_PER_TICK) {
        return {
          kind: 'failed',
          error: {
            code: 'internal_error',
            message: `graph traversal exceeded ${MAX_TRANSITIONS_PER_TICK} transitions in scope ${input.scopePrefix}`,
            pathKey: input.scopePrefix,
          },
          handle: 'fail',
          stopReason: 'step-error',
        };
      }
      const compiled = input.graph.nodes[currentNodeId];
      if (compiled === undefined) {
        return {
          kind: 'failed',
          error: {
            code: 'internal_error',
            message: `node "${currentNodeId}" is not part of graph ${input.scopePrefix}`,
            pathKey: input.scopePrefix,
          },
          handle: 'fail',
          stopReason: 'step-error',
        };
      }
      const step = await this.advanceNode(input, compiled, lastOutput);
      if (step.kind === 'return') {
        return step.result;
      }
      currentNodeId = step.nodeId;
      lastOutput = step.lastOutput;
    }
    return { kind: 'ok', output: lastOutput };
  }
  private async advanceNode(
    input: RunGraphInput,
    compiled: CompiledWorkflowNode,
    lastOutput: unknown,
  ): Promise<TraversalStep> {
    const { session, scopePrefix, expressionContext } = input;
    const node = compiled.node;
    if (node.type === 'start') {
      return handleTransition(compiled, 'out', lastOutput);
    }
    const currentContext = session.buildContext(scopePrefix, contextExtrasOf(expressionContext));
    if (node.type === 'end') {
      const output = await this.settleEndNode(
        session,
        node,
        scopePrefix,
        currentContext,
        lastOutput,
      );
      return { kind: 'return', result: { kind: 'ok', output } };
    }
    const pathKey = nodePathKey(scopePrefix, node);
    if (node.type === 'foreach' || node.type === 'parallel' || node.type === 'loop') {
      const result = await this.runContainer(input, compiled, node, currentContext, pathKey);
      return containerTransition(compiled, result, lastOutput);
    }
    return await this.leafTransition(input, compiled, node, currentContext, pathKey, lastOutput);
  }

  private async runContainer(
    input: RunGraphInput,
    compiled: CompiledWorkflowNode,
    node: ContainerNode,
    currentContext: WorkflowExpressionContext,
    pathKey: string,
  ): Promise<GraphResult> {
    const base = {
      session: input.session,
      compiledNode: compiled,
      parentGraph: input.graph,
      scopePrefix: input.scopePrefix,
      pathKey,
      expressionContext: currentContext,
      deps: this.deps.containerDeps,
      runGraph: (next: RunGraphInput) => this.runGraph(next),
    };
    switch (node.type) {
      case 'foreach':
        return await runForeachContainer({ ...base, node });
      case 'parallel':
        return await runParallelContainer({ ...base, node });
      case 'loop':
        return await runLoopContainer({ ...base, node });
    }
  }

  private async leafTransition(
    input: RunGraphInput,
    compiled: CompiledWorkflowNode,
    node: WorkflowNode,
    currentContext: WorkflowExpressionContext,
    pathKey: string,
    previousLastOutput: unknown,
  ): Promise<TraversalStep> {
    const leaf = await this.deps.nodeExecutor.runLeaf({
      session: input.session,
      graph: input.graph,
      node,
      pathKey,
      scopePrefix: input.scopePrefix,
      expressionContext: currentContext,
    });
    if (leaf.kind === 'pending') {
      return { kind: 'return', result: { kind: 'pending' } };
    }
    if (leaf.kind === 'blocked') {
      return { kind: 'return', result: leaf };
    }
    const stopAdvancing =
      input.session.run.status === 'paused' || input.session.run.stopReason === 'user-stop';
    if (leaf.kind === 'skipped') {
      if (stopAdvancing) {
        return { kind: 'return', result: { kind: 'pending' } };
      }
      return handleTransition(compiled, 'out', leaf.output ?? null);
    }
    if (leaf.kind === 'ok') {
      if (stopAdvancing) {
        return { kind: 'return', result: { kind: 'pending' } };
      }
      return handleTransition(compiled, branchHandleOf(node, leaf.output), leaf.output);
    }
    if (leaf.kind === 'failed') {
      return failedLeafTransition(compiled, node, leaf, previousLastOutput);
    }
    if (leaf.kind === 'cancelled') {
      return {
        kind: 'return',
        result: {
          kind: 'cancelled',
          ...(leaf.error === undefined ? {} : { error: leaf.error }),
        },
      };
    }
    return { kind: 'return', result: { kind: 'indeterminate', error: leaf.error } };
  }

  private async settleEndNode(
    session: WorkflowExecutionSession,
    node: Extract<WorkflowNode, { type: 'end' }>,
    scopePrefix: string,
    expressionContext: WorkflowExpressionContext,
    lastOutput: unknown,
  ): Promise<unknown> {
    await session.assertActiveRun();
    const pathKey = nodePathKey(scopePrefix, node);
    const existing = session.getStep(pathKey);
    if (existing !== undefined && existing.status === 'ok') {
      return existing.output ?? null;
    }
    const output =
      node.output !== undefined
        ? renderTemplatesDeep(node.output, expressionContext)
        : (lastOutput ?? null);
    const inputHash = computeStepInputHash({ node, input: lastOutput ?? null });
    const nowIso = session.nowIso();
    if (existing === undefined) {
      await session.insertStep({
        id: session.newId(),
        runId: session.run.id,
        pathKey,
        nodeId: node.id,
        nodeType: 'end',
        status: 'ok',
        currentAttempt: 0,
        inputHash,
        input: lastOutput ?? null,
        output,
        artifactRefs: [],
        error: null,
        startedAt: nowIso,
        settledAt: nowIso,
        pendingIdempotencyKey: null,
      });
    } else {
      await session.updateStep(pathKey, {
        status: 'ok',
        inputHash,
        input: lastOutput ?? null,
        output,
        error: null,
        settledAt: nowIso,
      });
    }
    await session.record('step.succeeded', {
      pathKey,
      nodeId: node.id,
      nodeType: 'end',
      outputPreview: summarize(output),
    });
    session.emitRun('updated');
    return output;
  }
}

function handleTransition(
  compiled: CompiledWorkflowNode,
  handle: string,
  lastOutput: unknown,
  resultHandle?: WorkflowHandle,
): TraversalStep {
  const next = compiled.route[handle];
  if (next === undefined) {
    return {
      kind: 'return',
      result: {
        kind: 'ok',
        output: lastOutput,
        ...(resultHandle === undefined ? {} : { handle: resultHandle }),
      },
    };
  }
  return { kind: 'move', nodeId: next, lastOutput };
}

function containerTransition(
  compiled: CompiledWorkflowNode,
  result: GraphResult,
  previousLastOutput: unknown,
): TraversalStep {
  if (
    result.kind === 'pending' ||
    result.kind === 'blocked' ||
    result.kind === 'cancelled' ||
    result.kind === 'indeterminate'
  ) {
    return { kind: 'return', result };
  }
  if (result.kind === 'failed') {
    if (result.handle === 'error') {
      const next = compiled.route.error;
      if (next !== undefined && compiled.node.onError !== 'fail') {
        return { kind: 'move', nodeId: next, lastOutput: previousLastOutput };
      }
    }
    return { kind: 'return', result };
  }
  return handleTransition(compiled, result.handle ?? 'done', result.output, result.handle);
}

function failedLeafTransition(
  compiled: CompiledWorkflowNode,
  node: WorkflowNode,
  leaf: { error: WorkflowRunError; handle: 'error' | 'fail' },
  previousLastOutput: unknown,
): TraversalStep {
  if (leaf.handle === 'error') {
    const next = compiled.route.error;
    if (next !== undefined && node.onError !== 'fail') {
      return { kind: 'move', nodeId: next, lastOutput: previousLastOutput };
    }
  }
  return {
    kind: 'return',
    result: {
      kind: 'failed',
      error: leaf.error,
      handle: 'fail',
      stopReason: stopReasonForErrorCode(leaf.error.code),
      cancelRun: shouldCancelRun(node, leaf.error),
    },
  };
}

function branchHandleOf(node: WorkflowNode, output: unknown): string {
  if (
    node.type === 'branch' &&
    output !== null &&
    typeof output === 'object' &&
    typeof (output as { handle?: unknown }).handle === 'string'
  ) {
    return (output as { handle: string }).handle;
  }
  return 'out';
}

function shouldCancelRun(node: WorkflowNode, error: WorkflowRunError): boolean {
  return node.type === 'human' && error.code === 'human_timeout' && node.onTimeout === 'cancel';
}

function contextExtrasOf(context: WorkflowExpressionContext): {
  item?: unknown;
  index?: number;
  items?: readonly unknown[];
  iteration?: number;
} {
  return {
    ...(context.item === undefined ? {} : { item: context.item }),
    ...(context.index === undefined ? {} : { index: context.index }),
    ...(context.items === undefined ? {} : { items: context.items }),
    ...(context.iteration === undefined ? {} : { iteration: context.iteration }),
  };
}

function summarize(output: unknown): unknown {
  try {
    const text = JSON.stringify(output ?? null);
    if (text.length <= 200) {
      return JSON.parse(text) as unknown;
    }
    return text.slice(0, 200);
  } catch {
    return null;
  }
}

export type { WorkflowRunCanceller };
