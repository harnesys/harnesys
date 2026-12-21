import type { FileAction } from '../../ports/file-access.ts';
import type { ToolCallGate, ToolContext, ToolGate } from '../../ports/tools.ts';
import type { FilesOptions } from './files-options.ts';
import type { PathFilter } from './path-blocklist.ts';
import {
  canonicalizePath,
  canonicalizePathAsync,
  canonicalizePathNoFollow,
  canonicalizePathNoFollowAsync,
  isWithin,
  resolveAllowedPath,
  resolveAllowedPathAsync,
  resolveAllowedPathNoFollow,
  resolveAllowedPathNoFollowAsync,
} from './path-resolve.ts';

export function fileAccessGate(
  action: FileAction,
  pathOf: (input: unknown) => string | undefined,
): ToolGate {
  return fileAccessGateAll(action, [pathOf]);
}

interface GateOptions {
  noFollow?: boolean;
}

export function fileAccessGateAll(
  action: FileAction,
  pathsOf: Array<(input: unknown) => string | string[] | undefined>,
  options: GateOptions = {},
): ToolGate {
  const canonicalize = options.noFollow ? canonicalizePathNoFollowAsync : canonicalizePathAsync;
  return async (input, ctx) => {
    if (!ctx.fileAccess || ctx.cwd.length === 0) {
      return undefined;
    }
    const decisions: ToolCallGate[] = [];
    for (const pathOf of pathsOf) {
      const targets = pathOf(input);
      for (const target of typeof targets === 'string' ? [targets] : (targets ?? [])) {
        decisions.push(ctx.fileAccess({ path: await canonicalize(ctx.cwd, target), action }));
      }
    }
    return foldBatchDecisions(decisions);
  };
}

function foldBatchDecisions(decisions: ToolCallGate[]): ToolCallGate | undefined {
  if (decisions.length === 0) {
    return undefined;
  }
  for (const decision of decisions) {
    if (decision.decision === 'ask') {
      return decision;
    }
  }
  const denied = decisions.filter((decision) => decision.decision === 'deny');
  if (denied.length === decisions.length) {
    return denied[0];
  }
  return { decision: 'allow' };
}

export function combineGates(gates: readonly ToolGate[]): ToolGate {
  return async (input, ctx) => {
    const decisions = await Promise.all(gates.map((gate) => gate(input, ctx)));
    return strictestGate(decisions.filter((decision) => decision !== undefined));
  };
}

function strictestGate(decisions: ToolCallGate[]): ToolCallGate | undefined {
  if (decisions.length === 0) {
    return undefined;
  }
  for (const decision of decisions) {
    if (decision.decision === 'deny') {
      return decision;
    }
  }
  for (const decision of decisions) {
    if (decision.decision === 'ask') {
      return decision;
    }
  }
  return { decision: 'allow' };
}

export function ensureFileAccess(ctx: ToolContext, target: string, action: FileAction): string {
  const canonical = canonicalizePath(ctx.cwd, target);
  if (!ctx.fileAccess) {
    return canonical;
  }
  const gate = ctx.fileAccess({ path: canonical, action });
  if (gate.decision === 'deny') {
    throw new Error(`File access denied: ${target} (${gate.reason})`);
  }
  return canonical;
}

export async function ensureFileAccessAsync(
  ctx: ToolContext,
  target: string,
  action: FileAction,
): Promise<string> {
  const canonical = await canonicalizePathAsync(ctx.cwd, target);
  if (!ctx.fileAccess) {
    return canonical;
  }
  const gate = ctx.fileAccess({ path: canonical, action });
  if (gate.decision === 'deny') {
    throw new Error(`File access denied: ${target} (${gate.reason})`);
  }
  return canonical;
}

export function resolveFileTarget(
  ctx: ToolContext,
  target: string,
  action: FileAction,
  options: FilesOptions,
): string {
  if (ctx.fileAccess) {
    return ensureFileAccess(ctx, target, action);
  }
  return resolveAllowedPath(ctx.cwd, target, ctx.paths.allow, options.root);
}

export function resolveFileTargetNoFollow(
  ctx: ToolContext,
  target: string,
  action: FileAction,
  options: FilesOptions,
): string {
  if (ctx.fileAccess) {
    const canonical = canonicalizePathNoFollow(ctx.cwd, target);
    const gate = ctx.fileAccess({ path: canonical, action });
    if (gate.decision === 'deny') {
      throw new Error(`File access denied: ${target} (${gate.reason})`);
    }
    return canonical;
  }
  return resolveAllowedPathNoFollow(ctx.cwd, target, ctx.paths.allow, options.root);
}

export async function resolveFileTargetAsync(
  ctx: ToolContext,
  target: string,
  action: FileAction,
  options: FilesOptions,
): Promise<string> {
  if (ctx.fileAccess) {
    return ensureFileAccessAsync(ctx, target, action);
  }
  return resolveAllowedPathAsync(ctx.cwd, target, ctx.paths.allow, options.root);
}

export async function resolveFileTargetNoFollowAsync(
  ctx: ToolContext,
  target: string,
  action: FileAction,
  options: FilesOptions,
): Promise<string> {
  if (ctx.fileAccess) {
    const canonical = await canonicalizePathNoFollowAsync(ctx.cwd, target);
    const gate = ctx.fileAccess({ path: canonical, action });
    if (gate.decision === 'deny') {
      throw new Error(`File access denied: ${target} (${gate.reason})`);
    }
    return canonical;
  }
  return resolveAllowedPathNoFollowAsync(ctx.cwd, target, ctx.paths.allow, options.root);
}

export function fileAccessAllows(
  ctx: ToolContext,
  canonical: string,
  action: FileAction = 'read',
): boolean {
  if (!ctx.fileAccess) {
    return true;
  }
  return ctx.fileAccess({ path: canonical, action }).decision === 'allow';
}

export function scanKeepFilter(
  ctx: ToolContext,
  workdir: string,
  approvedRoot: string | undefined,
  action: FileAction,
): PathFilter {
  const fileAccess = ctx.fileAccess;
  if (!fileAccess) {
    return (canonical) => isWithin(workdir, canonical);
  }
  if (approvedRoot === undefined) {
    return (canonical) => fileAccessAllows(ctx, canonical, action);
  }
  return (canonical) => {
    const decision = fileAccess({ path: canonical, action }).decision;
    return decision === 'allow' || (decision === 'ask' && isWithin(approvedRoot, canonical));
  };
}
