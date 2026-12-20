import type { WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  computeStepInputHash,
  nodePathKey,
  renderTemplatesDeep,
  stopReasonForErrorCode,
  type CompiledWorkflowGraph,
  type WorkflowExpressionContext,
} from 'harnesys';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import type { ContainerRunDeps } from './workflow-container.runner.ts';
import { runForeachContainer } from './workflow-container.runner.ts';
import { runParallelContainer } from './workflow-parallel.runner.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { runLoopContainer } from './workflow-loop.runner.ts';
import type { WorkflowNodeExecutor } from './workflow-node-executor.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

const MAX_TRANSITIONS_PER_TICK = 50_000;

export interface WorkflowGraphRunnerDeps {
  nodeExecutor: WorkflowNodeExecutor;
  containerDeps: ContainerRunDeps;
}

export class WorkflowGraphRunner {
  constructor(private readonly deps: WorkflowGraphRunnerDeps) {}

  async runGraph(input: RunGraphInput): Promise<GraphResult> {
    const { session, graph, scopePrefix, expressionContext } = input;
    let currentNodeId = graph.startId;
    let lastOutput: unknown = input.lastOutput ?? null;
    let transitions = 0;
    while (currentNodeId.length > 0) {
      transitions += 1;
      if (transitions > MAX_TRANSITIONS_PER_TICK) {
        return {
          kind: 'failed',
          error: {
            code: 'internal_error',
            message: `graph traversal exceeded ${MAX_TRANSITIONS_PER_TICK} transitions in scope ${scopePrefix}`,
            pathKey: scopePrefix,
          },
          handle: 'fail',
          stopReason: 'step-error',
        };
      }
      const compiled = graph.nodes[currentNodeId];
      if (compiled === undefined) {
        return {
          kind: 'failed',
          error: {
            code: 'internal_error',
            message: `node "${currentNodeId}" is not part of graph ${scopePrefix}`,
            pathKey: scopePrefix,
          },
          handle: 'fail',
          stopReason: 'step-error',
        };
      }
      const node = compiled.node;
      if (node.type === 'start') {
        const next = compiled.route.out;
        if (next === undefined) {
          return { kind: 'ok', output: lastOutput };
        }
        currentNodeId = next;
        continue;
      }
      const currentContext = session.buildContext(scopePrefix, contextExtrasOf(expressionContext));
      if (node.type === 'end') {
        const output = await this.settleEndNode(session, node, scopePrefix, currentContext, lastOutput);
        return { kind: 'ok', output };
      }
      const pathKey = nodePathKey(scopePrefix, node);
      if (node.type === 'foreach' || node.type === 'parallel' || node.type === 'loop') {
        const result =
          node.type === 'foreach'
            ? await runForeachContainer({
                session,
                node,
                compiledNode: compiled,
                parentGraph: graph,
                scopePrefix,
                pathKey,
                expressionContext: currentContext,
                deps: this.deps.containerDeps,
                runGraph: (next) => this.runGraph(next),
              })
            : node.type === 'parallel'
              ? await runParallelContainer({
                  session,
                  node,
                  compiledNode: compiled,
                  parentGraph: graph,
                  scopePrefix,
                  pathKey,
                  expressionContext: currentContext,
                  deps: this.deps.containerDeps,
                  runGraph: (next) => this.runGraph(next),
                })
              : await runLoopContainer({
                  session,
                  node,
                  compiledNode: compiled,
                  parentGraph: graph,
                  scopePrefix,
                  pathKey,
                  expressionContext: currentContext,
                  deps: this.deps.containerDeps,
                  runGraph: (next) => this.runGraph(next),
                });
        if (result.kind === 'pending' || result.kind === 'blocked') {
          return result;
        }
        if (result.kind === 'cancelled' || result.kind === 'indeterminate') {
          return result;
        }
        if (result.kind === 'failed') {
          if (result.handle === 'error') {
            const next = compiled.route.error;
            if (next !== undefined && node.onError !== 'fail') {
              currentNodeId = next;
              continue;
            }
          }
          return result;
        }
        lastOutput = result.output;
        const handle = result.handle ?? 'done';
        const next = compiled.route[handle];
        if (next === undefined) {
          return { kind: 'ok', output: lastOutput, ...(result.handle === undefined ? {} : { handle: result.handle }) };
        }
        currentNodeId = next;
        continue;
      }
      const leaf = await this.deps.nodeExecutor.runLeaf({
        session,
        graph,
        node,
        pathKey,
        scopePrefix,
        expressionContext: currentContext,
      });
      if (leaf.kind === 'pending') {
        return { kind: 'pending' };
      }
      if (leaf.kind === 'blocked') {
        return leaf;
      }
      const stopAdvancing =
        session.run.status === 'paused' || session.run.stopReason === 'user-stop';
      if (leaf.kind === 'skipped') {
        lastOutput = leaf.output ?? null;
        if (stopAdvancing) {
          return { kind: 'pending' };
        }
        const next = compiled.route.out;
        if (next === undefined) {
          return { kind: 'ok', output: lastOutput };
        }
        currentNodeId = next;
        continue;
      }
      if (leaf.kind === 'ok') {
        lastOutput = leaf.output;
        if (stopAdvancing) {
          return { kind: 'pending' };
        }
        const handle = branchHandleOf(node, leaf.output);
        const next = compiled.route[handle];
        if (next === undefined) {
          return { kind: 'ok', output: lastOutput };
        }
        currentNodeId = next;
        continue;
      }
      if (leaf.kind === 'failed') {
        if (leaf.handle === 'error') {
          const next = compiled.route.error;
          if (next !== undefined && node.onError !== 'fail') {
            currentNodeId = next;
            continue;
          }
        }
        return {
          kind: 'failed',
          error: leaf.error,
          handle: 'fail',
          stopReason: stopReasonForErrorCode(leaf.error.code),
          cancelRun: shouldCancelRun(node, leaf.error),
        };
      }
      if (leaf.kind === 'cancelled') {
        return {
          kind: 'cancelled',
          ...(leaf.error === undefined ? {} : { error: leaf.error }),
        };
      }
      return { kind: 'indeterminate', error: leaf.error };
    }
    return { kind: 'ok', output: lastOutput };
  }

  private async settleEndNode(
    session: WorkflowExecutionSession,
    node: Extract<WorkflowNode, { type: 'end' }>,
    scopePrefix: string,
    expressionContext: WorkflowExpressionContext,
    lastOutput: unknown,
  ): Promise<unknown> {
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
