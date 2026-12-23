import type {
  WorkflowForeachNode,
  WorkflowRunError,
  WorkflowWorkspaceRef,
  WorkflowWorktreePolicy,
  WorkflowWorktreeResult,
} from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  collectForeachResults,
  type ForeachExecutionPlan,
  type ForeachItem,
  resolveForeachPlan,
  type WorkflowExpressionContext,
  type WorkflowExpressionPort,
  type WorkflowItemResult,
} from 'harnesys';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import {
  failContainerWithError,
  initialItemOutcome,
  semanticErrorToRunError,
} from './workflow-container.results.ts';
import { restoreItemWorktree } from './workflow-container.worktrees.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult } from './workflow-graph.types.ts';
import { attachItemWorktree } from './workflow-workspace.context.ts';

export interface ForeachRunState {
  results: Map<number, WorkflowItemResult>;
  worktrees: Map<number, WorkflowWorktreeResult>;
  active: Set<number>;
}

function expressionOptions(session: WorkflowExecutionSession, pathKey: string) {
  const startedMs = Date.parse(session.run.startedAt ?? session.run.createdAt);
  return {
    now: Number.isFinite(startedMs) ? startedMs : session.nowMs(),
    randomSeed: `${session.run.id}:${pathKey}:0`,
  };
}

export async function planForForeach(input: {
  session: WorkflowExecutionSession;
  node: WorkflowForeachNode;
  pathKey: string;
  expressionContext: WorkflowExpressionContext;
  expressions: WorkflowExpressionPort;
  parentGraph: CompiledWorkflowGraph;
}): Promise<{ ok: true; plan: ForeachExecutionPlan } | { ok: false; result: GraphResult }> {
  try {
    const plan = await resolveForeachPlan(input.node, input.expressions, input.expressionContext, {
      limits: { agentConcurrencyDefault: input.session.settings.workflowAgentConcurrency },
      expression: expressionOptions(input.session, input.pathKey),
    });
    return { ok: true, plan };
  } catch (error) {
    return {
      ok: false,
      result: await failContainerWithError({
        session: input.session,
        node: input.node,
        pathKey: input.pathKey,
        parentGraph: input.parentGraph,
        error: semanticErrorToRunError(error, input.node.id, input.pathKey),
      }),
    };
  }
}

export async function initializeForeachState(input: {
  session: WorkflowExecutionSession;
  workspaces: WorkflowWorkspaceResolverPort | undefined;
  plan: ForeachExecutionPlan;
  itemPrefix: (item: ForeachItem) => string;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}): Promise<ForeachRunState> {
  const state: ForeachRunState = {
    results: new Map(),
    worktrees: new Map(),
    active: new Set(),
  };
  for (const item of input.plan.items) {
    await applyInitialItemOutcome({
      session: input.session,
      workspaces: input.workspaces,
      state,
      item,
      prefix: input.itemPrefix(item),
      itemWorkspace: input.itemWorkspace,
      worktreePolicy: input.worktreePolicy,
    });
  }
  return state;
}

async function applyInitialItemOutcome(input: {
  session: WorkflowExecutionSession;
  workspaces: WorkflowWorkspaceResolverPort | undefined;
  state: ForeachRunState;
  item: ForeachItem;
  prefix: string;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}): Promise<void> {
  const outcome = initialItemOutcome(input.session, input.prefix, input.item);
  if (outcome.kind === 'result') {
    input.state.results.set(input.item.index, outcome.result);
    await restoreWorktreeForItem(input);
    return;
  }
  if (outcome.kind === 'active') {
    input.state.active.add(input.item.index);
  }
}

async function restoreWorktreeForItem(input: {
  session: WorkflowExecutionSession;
  workspaces: WorkflowWorkspaceResolverPort | undefined;
  state: ForeachRunState;
  item: ForeachItem;
  prefix: string;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}): Promise<void> {
  if (input.itemWorkspace === undefined || input.workspaces === undefined) {
    return;
  }
  const restored = await restoreItemWorktree({
    session: input.session,
    workspaces: input.workspaces,
    prefix: input.prefix,
    policy: input.worktreePolicy,
  });
  if (restored !== undefined) {
    input.state.worktrees.set(input.item.index, restored);
  }
}

export function orderedForeachResults(
  plan: ForeachExecutionPlan,
  results: Map<number, WorkflowItemResult>,
): WorkflowItemResult[] {
  const ordered: WorkflowItemResult[] = [];
  for (const item of plan.items) {
    const result = results.get(item.index);
    if (result === undefined) {
      throw new Error(`foreach item ${item.index} has no result`);
    }
    ordered.push(result);
  }
  return ordered;
}

export async function cleanupForeachOnSuccess(input: {
  session: WorkflowExecutionSession;
  plan: ForeachExecutionPlan;
  state: ForeachRunState;
  itemPrefix: (item: ForeachItem) => string;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  workspaces: WorkflowWorkspaceResolverPort | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}): Promise<boolean> {
  if (
    input.itemWorkspace === undefined ||
    input.workspaces === undefined ||
    input.worktreePolicy !== 'cleanup-on-success'
  ) {
    return false;
  }
  for (const item of input.plan.items) {
    await cleanupItemWorktree(input, item, input.workspaces);
  }
  return true;
}

async function cleanupItemWorktree(
  input: {
    session: WorkflowExecutionSession;
    state: ForeachRunState;
    itemPrefix: (item: ForeachItem) => string;
    worktreePolicy: WorkflowWorktreePolicy;
  },
  item: ForeachItem,
  workspaces: WorkflowWorkspaceResolverPort,
): Promise<void> {
  const worktree = input.state.worktrees.get(item.index);
  if (worktree === undefined) {
    return;
  }
  const itemResult = input.state.results.get(item.index);
  const cleaned = await workspaces.cleanupItemWorktree({
    orgId: input.session.run.orgId,
    result: worktree,
    policy: input.worktreePolicy,
    success: itemResult?.ok === true,
  });
  input.state.worktrees.set(item.index, cleaned);
  input.session.setItemWorktree(input.itemPrefix(item), cleaned);
  if (itemResult?.ok) {
    input.state.results.set(item.index, {
      ...itemResult,
      output: attachItemWorktree(itemResult.output, cleaned),
    });
  }
}

export function collectedForeachResults(
  node: WorkflowForeachNode,
  plan: ForeachExecutionPlan,
  state: ForeachRunState,
) {
  return collectForeachResults(node.errorMode, orderedForeachResults(plan, state.results));
}

/**
 * Partial aggregate returned to error-edge consumers when a fail-fast foreach
 * aborts. Shape matches collect-errors `{ values, errors }`; items that have
 * not produced an output (failed, cancelled or not started) map to null.
 */
export function partialForeachOutput(
  plan: ForeachExecutionPlan,
  state: ForeachRunState,
): {
  values: unknown[];
  errors: Array<{ index: number; key?: string; error: WorkflowRunError }>;
} {
  const values = plan.items.map((item) => {
    const result = state.results.get(item.index);
    return result?.ok === true ? result.output : null;
  });
  const errors: Array<{
    index: number;
    key?: string;
    error: WorkflowRunError;
  }> = [];
  for (const item of plan.items) {
    const result = state.results.get(item.index);
    if (result === undefined || result.ok) {
      continue;
    }
    errors.push({
      index: item.index,
      ...(result.key === undefined ? {} : { key: result.key }),
      error: result.error ?? {
        code: 'internal_error',
        message: `foreach item ${item.index} failed without an error`,
      },
    });
  }
  return { values, errors };
}
