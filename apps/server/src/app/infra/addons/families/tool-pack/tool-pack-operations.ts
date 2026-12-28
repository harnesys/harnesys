import type { ToolDescriptor, ToolOperation, ToolOperationsSpec } from '@harnesys/sdk';
import type { FileAction, SideEffect, ToolContext, ToolGate } from 'harnesys';
import { canonicalizePathAsync, fileAccessGate } from 'harnesys';

const READ_ONLY_OPERATIONS = new Set<ToolOperation>(['fs.read', 'read']);

export interface ToolOperationBindings {
  operations?: string[];
  operationsFor?: (input: unknown) => string[] | undefined;
  sideEffectFor?: (input: unknown) => SideEffect;
  gate?: ToolGate;
  filePathField?: string;
}

function staticOperationsOf(spec: ToolOperationsSpec): ToolOperation[] {
  if (Array.isArray(spec)) {
    return [...new Set(spec)];
  }
  const union = new Set<ToolOperation>();
  for (const ops of Object.values(spec)) {
    for (const op of ops) {
      union.add(op);
    }
  }
  return [...union];
}

function actionOperationsResolver(
  spec: Record<string, ToolOperation[]>,
  fallback: readonly ToolOperation[],
): (input: unknown) => string[] {
  return (input: unknown): string[] => {
    const action =
      typeof input === 'object' && input !== null
        ? (input as Record<string, unknown>).action
        : undefined;
    if (typeof action === 'string' && Object.hasOwn(spec, action)) {
      const ops = spec[action];
      if (ops !== undefined) {
        return [...ops];
      }
    }
    return [...fallback];
  };
}

function fileActionForOperations(ops: readonly string[]): FileAction | undefined {
  if (ops.includes('fs.write')) {
    return 'edit';
  }
  if (ops.includes('fs.read')) {
    return 'read';
  }
  return undefined;
}

function pathOfField(input: unknown, field: string): string | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const value = (input as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

export function buildToolOperationBindings(tool: ToolDescriptor): ToolOperationBindings {
  if (tool.operations === undefined) {
    return {};
  }
  const staticOps = staticOperationsOf(tool.operations);
  const operationsFor = Array.isArray(tool.operations)
    ? undefined
    : actionOperationsResolver(tool.operations, staticOps);
  const sideEffectFor =
    operationsFor === undefined
      ? undefined
      : (input: unknown): SideEffect => {
          const ops = operationsFor(input);
          if (ops.length > 0 && ops.every((op) => READ_ONLY_OPERATIONS.has(op as ToolOperation))) {
            return 'read';
          }
          return tool.effect;
        };
  const hasFileOps = staticOps.includes('fs.read') || staticOps.includes('fs.write');
  if (!hasFileOps) {
    return { operations: staticOps, operationsFor, sideEffectFor };
  }
  const pathField = tool.pathField ?? 'path';
  const readGate = fileAccessGate('read', (input) => pathOfField(input, pathField));
  const editGate = fileAccessGate('edit', (input) => pathOfField(input, pathField));
  const gate: ToolGate = async (input, ctx) => {
    const ops = operationsFor ? operationsFor(input) : staticOps;
    const action = fileActionForOperations(ops);
    if (action === 'edit') {
      return await editGate(input, ctx);
    }
    if (action === 'read') {
      return await readGate(input, ctx);
    }
    return undefined;
  };
  return {
    operations: staticOps,
    operationsFor,
    sideEffectFor,
    gate,
    filePathField: pathField,
  };
}

export async function resolveToolInputPath(
  input: Record<string, unknown>,
  pathField: string | undefined,
  toolCtx: ToolContext | undefined,
): Promise<Record<string, unknown>> {
  if (pathField === undefined || !toolCtx?.cwd) {
    return input;
  }
  const rawPath = input[pathField];
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    return input;
  }
  const canonical = await canonicalizePathAsync(toolCtx.cwd, rawPath);
  if (canonical === rawPath) {
    return input;
  }
  return { ...input, [pathField]: canonical };
}
