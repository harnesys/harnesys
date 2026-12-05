import type { JsonSchema, Node, ToolCallBatch, ToolCallFixed } from 'harnesys';

export type ToolCallNode = Extract<Node, { type: 'tool:call' }>;
export type ToolCallMode = 'batch' | 'fixed';

export const DEFAULT_TOOL_CALLS_EXPR = '$output.toolCalls';

export interface ToolCallApproval {
  tools: string[];
  reason: string;
  resumeSchema: JsonSchema;
}

export const APPROVE_RESUME_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { approved: { type: 'boolean' } },
  required: ['approved'],
};

export function isToolCallBatch(node: Node): node is ToolCallBatch {
  return node.type === 'tool:call' && typeof node.calls === 'string' && node.name === undefined;
}

export function isToolCallFixed(node: Node): node is ToolCallFixed {
  return (
    node.type === 'tool:call' &&
    typeof node.name === 'string' &&
    node.calls === undefined &&
    isArgsObject(node.args)
  );
}

function isArgsObject(args: unknown): boolean {
  return args === undefined || (typeof args === 'object' && args !== null && !Array.isArray(args));
}

export function toToolCallBatch(node: ToolCallNode): ToolCallBatch {
  const { name, args, ...rest } = node;
  return { ...rest, type: 'tool:call', calls: DEFAULT_TOOL_CALLS_EXPR, concurrency: 'parallel' };
}

export function toToolCallFixed(node: ToolCallNode, toolName: string): ToolCallFixed {
  const rest: Record<string, unknown> = { ...node };
  for (const key of ['name', 'args', 'calls', 'concurrency', 'approve', 'barrier']) {
    delete rest[key];
  }
  return { ...rest, type: 'tool:call', name: toolName, args: {} };
}

export function defaultApproval(): ToolCallApproval {
  return { tools: [], reason: '', resumeSchema: APPROVE_RESUME_SCHEMA };
}

export function withApproval(
  node: ToolCallBatch,
  approval: ToolCallApproval | undefined,
): ToolCallBatch {
  if (approval === undefined) {
    const { approve: current, ...rest } = node;
    return rest;
  }
  return { ...node, approve: approval };
}

export interface ToolArgRow {
  key: string;
  value: string;
}

export type ToolArgValue = string | number | boolean | null | object;

export function argRows(args: Record<string, unknown> | undefined): ToolArgRow[] {
  return Object.entries(args ?? {}).map(([key, value]) => ({ key, value: argValueAsText(value) }));
}

/** Rebuilds args from rows; an untouched string stays a string even when it parses as JSON. */
export function rowsToArgs(
  rows: readonly ToolArgRow[],
  previous: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const row of rows) {
    if (row.key.trim() === '') {
      continue;
    }
    const kept = previous?.[row.key];
    args[row.key] =
      typeof kept === 'string' && kept === row.value ? kept : parseArgValue(row.value);
  }
  return args;
}

export function parseArgValue(raw: string): ToolArgValue {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isJsonValue(parsed)) {
      return parsed;
    }
  } catch {
    return raw;
  }
  return raw;
}

export function argValueAsText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

function isJsonValue(value: unknown): value is ToolArgValue {
  return value === null || ['string', 'number', 'boolean', 'object'].includes(typeof value);
}
