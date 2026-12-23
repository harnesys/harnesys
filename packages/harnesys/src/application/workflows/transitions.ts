import {
  type BranchNode,
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  type WorkflowErrorMode,
  type WorkflowForeachNode,
  type WorkflowHandle,
  type WorkflowLimits,
  type WorkflowRunError,
} from '@harnesys/contracts';
import { deriveExpressionContext } from './context.ts';
import { evaluateCheckedExpression } from './expression-eval.ts';
import type {
  WorkflowExpressionContext,
  WorkflowExpressionOptions,
  WorkflowExpressionPort,
} from './types.ts';
import { WorkflowSemanticError } from './types.ts';

export interface ForeachItem {
  index: number;
  key: string;
  value: unknown;
}

export interface ForeachExecutionPlan {
  items: ForeachItem[];
  keys: string[];
  concurrency: number;
}

export interface ForeachPlanOptions {
  limits?: Partial<
    Pick<
      WorkflowLimits,
      'fanoutMaxItems' | 'agentConcurrencyMin' | 'agentConcurrencyMax' | 'agentConcurrencyDefault'
    >
  >;
  expression?: WorkflowExpressionOptions;
}

export interface BranchDecision {
  handle: WorkflowHandle;
  caseId?: string;
  matched: boolean;
  value?: unknown;
}

export interface WorkflowItemResult {
  index: number;
  key?: string;
  ok: boolean;
  output?: unknown;
  error?: WorkflowRunError;
}

export interface WorkflowBranchResult {
  branchId: string;
  ok: boolean;
  output?: unknown;
  error?: WorkflowRunError;
}

export interface CollectedContainerError {
  index?: number;
  key?: string;
  branchId?: string;
  error: WorkflowRunError;
}

export interface CollectedContainerResult {
  ok: boolean;
  output?: unknown;
  error?: WorkflowRunError;
  errors: CollectedContainerError[];
  failedIndex?: number;
  failedKey?: string;
  failedBranchId?: string;
}

export async function evaluateCondition(
  expression: string,
  port: WorkflowExpressionPort,
  context: WorkflowExpressionContext,
  options?: WorkflowExpressionOptions,
): Promise<boolean> {
  return Boolean(await evaluateCheckedExpression(port, expression, context, options));
}

function branchCaseError(node: BranchNode, caseId: string, error: unknown): WorkflowSemanticError {
  if (error instanceof WorkflowSemanticError) {
    const existingDetails =
      typeof error.details === 'object' && error.details !== null && !Array.isArray(error.details)
        ? (error.details as Record<string, unknown>)
        : {};
    return new WorkflowSemanticError({
      code: error.code,
      message: `branch "${node.id}" case "${caseId}" condition evaluation failed: ${error.message}`,
      nodeId: node.id,
      ...(error.pathKey === undefined ? {} : { pathKey: error.pathKey }),
      details: { ...existingDetails, branchId: node.id, caseId },
    });
  }
  return new WorkflowSemanticError({
    code: 'expression_evaluation_failed',
    message: `branch "${node.id}" case "${caseId}" condition evaluation failed: ${error instanceof Error ? error.message : String(error)}`,
    nodeId: node.id,
    details: { branchId: node.id, caseId },
  });
}

export async function decideBranch(
  node: BranchNode,
  port: WorkflowExpressionPort,
  context: WorkflowExpressionContext,
  options?: WorkflowExpressionOptions,
): Promise<BranchDecision> {
  for (const entry of node.cases) {
    let value: unknown;
    try {
      value = await evaluateCheckedExpression(port, entry.when, context, options);
    } catch (error) {
      throw branchCaseError(node, entry.id, error);
    }
    if (value) {
      return { handle: `case:${entry.id}`, caseId: entry.id, matched: true, value };
    }
  }
  return { handle: 'default', matched: false };
}

export function branchNoMatchError(node: BranchNode, pathKey?: string): WorkflowSemanticError {
  return new WorkflowSemanticError({
    code: 'branch_no_match',
    message: `branch "${node.id}" matched no case and has no default edge`,
    nodeId: node.id,
    pathKey,
  });
}

function itemKeyText(value: unknown, index: number): string {
  if (value === undefined || value === null) {
    return String(index);
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? String(index);
  } catch {
    return String(index);
  }
}

function resolveConcurrencyValue(
  node: WorkflowForeachNode,
  raw: unknown,
  itemCount: number,
  limits: WorkflowLimits,
): number {
  if (raw === undefined) {
    return Math.max(1, Math.min(limits.agentConcurrencyDefault, itemCount || 1));
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new WorkflowSemanticError({
      code: 'limit_max_concurrent_agents',
      message: `foreach "${node.id}" concurrency must evaluate to a finite number; got ${String(raw)}`,
      nodeId: node.id,
      details: { kind: 'foreach_concurrency_invalid', value: raw },
    });
  }
  const floored = Math.floor(raw);
  if (floored < 1 || floored > WORKFLOW_AGENT_CONCURRENCY_MAX) {
    throw new WorkflowSemanticError({
      code: 'limit_max_concurrent_agents',
      message: `foreach "${node.id}" concurrency must be between 1 and ${WORKFLOW_AGENT_CONCURRENCY_MAX}; got ${raw}`,
      nodeId: node.id,
      details: { kind: 'foreach_concurrency_out_of_range', value: raw },
    });
  }
  return Math.max(limits.agentConcurrencyMin, Math.min(limits.agentConcurrencyMax, floored));
}

export async function resolveForeachPlan(
  node: WorkflowForeachNode,
  port: WorkflowExpressionPort,
  context: WorkflowExpressionContext,
  options?: ForeachPlanOptions,
): Promise<ForeachExecutionPlan> {
  const limits: WorkflowLimits = { ...DEFAULT_WORKFLOW_LIMITS, ...options?.limits };
  const evaluated = await evaluateCheckedExpression(port, node.items, context, options?.expression);
  if (!Array.isArray(evaluated)) {
    const actualType = evaluated === null ? 'null' : typeof evaluated;
    throw new WorkflowSemanticError({
      code: 'foreach_items_not_array',
      message: `foreach "${node.id}" items expression must evaluate to an array, got ${actualType}`,
      nodeId: node.id,
      details: { kind: 'foreach_items_not_array', actualType },
    });
  }
  const maxItems = Math.min(node.maxItems, limits.fanoutMaxItems);
  if (evaluated.length > maxItems) {
    throw new WorkflowSemanticError({
      code: 'limit_max_items',
      message: `foreach "${node.id}" produced ${evaluated.length} items, exceeding maxItems ${maxItems} (fanoutMaxItems setting: ${limits.fanoutMaxItems})`,
      nodeId: node.id,
      details: {
        limit: 'fanoutMaxItems',
        maxItems,
        configuredLimit: limits.fanoutMaxItems,
        actual: evaluated.length,
      },
    });
  }
  const items: ForeachItem[] = [];
  const seenKeys = new Map<string, number>();
  for (const [index, value] of evaluated.entries()) {
    let key = String(index);
    if (node.itemKey !== undefined) {
      const itemContext = deriveExpressionContext(context, {
        item: value,
        index,
        items: evaluated,
      });
      const evaluatedKey = await evaluateCheckedExpression(
        port,
        node.itemKey,
        itemContext,
        options?.expression,
      );
      key = itemKeyText(evaluatedKey, index);
    }
    const firstIndex = seenKeys.get(key);
    if (firstIndex !== undefined) {
      throw new WorkflowSemanticError({
        code: 'duplicate_item_key',
        message: `foreach "${node.id}" itemKey produced duplicate key "${key}" for items ${firstIndex} and ${index}`,
        nodeId: node.id,
        details: { kind: 'duplicate_item_key', key, firstIndex, index },
      });
    }
    seenKeys.set(key, index);
    items.push({ index, key, value });
  }
  let concurrencyRaw: unknown = node.concurrency;
  if (typeof node.concurrency === 'string') {
    concurrencyRaw = await evaluateCheckedExpression(
      port,
      node.concurrency,
      context,
      options?.expression,
    );
  }
  const concurrency = resolveConcurrencyValue(node, concurrencyRaw, items.length, limits);
  return { items, keys: items.map((item) => item.key), concurrency };
}

export function foreachStartsEmpty(plan: ForeachExecutionPlan): boolean {
  return plan.items.length === 0;
}

export function collectForeachResults(
  mode: WorkflowErrorMode,
  results: readonly WorkflowItemResult[],
): CollectedContainerResult {
  const sorted = [...results].sort((a, b) => a.index - b.index);
  const failures = sorted.filter((entry) => !entry.ok);
  if (mode === 'fail-fast') {
    const first = failures[0];
    if (first !== undefined) {
      const error = first.error ?? missingError('foreach item', first.index);
      const collected: CollectedContainerError = { index: first.index, error };
      if (first.key !== undefined) {
        collected.key = first.key;
      }
      const result: CollectedContainerResult = {
        ok: false,
        error,
        errors: [collected],
        failedIndex: first.index,
      };
      if (first.key !== undefined) {
        result.failedKey = first.key;
      }
      return result;
    }
    return { ok: true, output: sorted.map((entry) => entry.output), errors: [] };
  }
  const values = sorted.map((entry) => (entry.ok ? entry.output : null));
  const errors: CollectedContainerError[] = failures.map((entry) => {
    const collected: CollectedContainerError = {
      index: entry.index,
      error: entry.error ?? missingError('foreach item', entry.index),
    };
    if (entry.key !== undefined) {
      collected.key = entry.key;
    }
    return collected;
  });
  if (mode === 'collect-null') {
    return { ok: true, output: values, errors };
  }
  return {
    ok: true,
    output: {
      values,
      errors: errors.map((entry) => ({
        index: entry.index,
        ...(entry.key !== undefined ? { key: entry.key } : {}),
        error: entry.error,
      })),
    },
    errors,
  };
}

export function collectParallelResults(
  mode: WorkflowErrorMode,
  branchIds: readonly string[],
  results: readonly WorkflowBranchResult[],
): CollectedContainerResult {
  const byBranch = new Map(results.map((entry) => [entry.branchId, entry]));
  const ordered: Array<{ branchId: string; result: WorkflowBranchResult }> = branchIds.map(
    (branchId) => ({
      branchId,
      result: byBranch.get(branchId) ?? {
        branchId,
        ok: false,
        error: missingError('parallel branch', branchId),
      },
    }),
  );
  const failures = ordered.filter((entry) => !entry.result.ok);
  if (mode === 'fail-fast') {
    const first = failures[0];
    if (first !== undefined) {
      const error = first.result.error ?? missingError('parallel branch', first.branchId);
      return {
        ok: false,
        error,
        errors: [{ branchId: first.branchId, error }],
        failedBranchId: first.branchId,
      };
    }
    return {
      ok: true,
      output: Object.fromEntries(ordered.map((entry) => [entry.branchId, entry.result.output])),
      errors: [],
    };
  }
  const values: Record<string, unknown> = {};
  for (const entry of ordered) {
    values[entry.branchId] = entry.result.ok ? entry.result.output : null;
  }
  const errors: CollectedContainerError[] = failures.map((entry) => ({
    branchId: entry.branchId,
    error: entry.result.error ?? missingError('parallel branch', entry.branchId),
  }));
  if (mode === 'collect-null') {
    return { ok: true, output: values, errors };
  }
  return {
    ok: true,
    output: {
      values,
      errors: errors.map((entry) => ({ branchId: entry.branchId, error: entry.error })),
    },
    errors,
  };
}

function missingError(kind: string, identity: number | string): WorkflowRunError {
  return {
    code: 'internal_error',
    message: `missing ${kind} result for "${identity}"`,
  };
}
