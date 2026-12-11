import type { WorkspaceRef } from '@harnesys/contracts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { runChangeSetTool } from './change-set-park.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { nonEmpty, validateReason } from './mode-input.ts';
import { scopeFor } from './scope-for.ts';

type Result<T> = T | { error: string };
type ResetTarget = 'thread' | 'agent-default';

async function switchWorkspace(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as Record<string, unknown>;
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  if (input.target !== undefined) {
    return await switchByTarget(input, reason.reason, deps, ctx);
  }
  return await switchByPath(input, reason.reason, deps, ctx);
}

async function switchByTarget(
  input: Record<string, unknown>,
  reason: string,
  deps: CreateAgentsToolsParams,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const target = resetTargetOf(input.target);
  if (typeof target !== 'string') {
    return target;
  }
  if (input.path !== undefined || input.subpath !== undefined || input.branch !== undefined) {
    return { error: 'use either target or path/subpath/branch, not both' };
  }
  return await switchTo(workspaceRefOf(target), reason, deps, ctx);
}

async function switchByPath(
  input: Record<string, unknown>,
  reason: string,
  deps: CreateAgentsToolsParams,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const path = nonEmpty(input.path, 'path');
  if ('error' in path) {
    return path;
  }
  if (samePath(path.value, ctx.paths?.threadDir)) {
    if (input.subpath !== undefined || input.branch !== undefined) {
      return { error: 'thread directory does not accept subpath or branch; use target "thread"' };
    }
    return await switchTo({ kind: 'thread' }, reason, deps, ctx);
  }
  const subpath = input.subpath === undefined ? undefined : nonEmpty(input.subpath, 'subpath');
  if (subpath !== undefined && 'error' in subpath) {
    return subpath;
  }
  const branch = input.branch === undefined ? undefined : nonEmpty(input.branch, 'branch');
  if (branch !== undefined && 'error' in branch) {
    return branch;
  }
  if (deps.agents.resolveWorkspace === undefined) {
    return { error: 'thread workspace switching is not available on this host' };
  }
  const workspace = await deps.agents.resolveWorkspace(scopeFor(deps, ctx), {
    kind: 'folder',
    path: path.value,
    ...(subpath === undefined ? {} : { subpath: subpath.value }),
  });
  return await switchTo(workspace, reason, deps, ctx, branch?.value);
}

async function switchTo(
  workspace: WorkspaceRef,
  reason: string,
  deps: CreateAgentsToolsParams,
  ctx: ToolContext,
  branch?: string,
): Promise<Result<unknown>> {
  if (deps.agents.switchThreadWorkspace === undefined) {
    return { error: 'thread workspace switching is not available on this host' };
  }
  return await deps.agents.switchThreadWorkspace(
    scopeFor(deps, ctx),
    {
      workspace,
      ...(branch === undefined ? {} : { branch }),
      reason,
    },
    ctx.runId ?? null,
    ctx.threadId ?? null,
  );
}

function resetTargetOf(value: unknown): ResetTarget | { error: string } {
  return value === 'thread' || value === 'agent-default'
    ? value
    : { error: 'target must be "thread" or "agent-default"' };
}

function workspaceRefOf(target: ResetTarget): WorkspaceRef {
  return target === 'thread' ? { kind: 'thread' } : { kind: 'inherit' };
}

function samePath(left: string, right: string | undefined): boolean {
  if (right === undefined) {
    return false;
  }
  return trimTrailingSlash(left) === trimTrailingSlash(right);
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

export function createWorkspaceTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('workspace_switch', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Move this thread to another working location for future runs. Pass path for an absolute directory or source root on this run host: an exact source root resolves to that source, a path inside a source or worktree resolves to it, a path outside every source is a folder on a normal thread, and the thread directory itself restores the thread location. Pass target instead to restore a default: target "thread" returns to the thread directory, target "agent-default" clears the thread binding and uses the agent default. On an issue thread the issue owns the location: only a connected source or worktree is accepted, and a switch is refused while the issue has an attached worktree. A switch always becomes a pending owner approval: this run parks, nothing changes in it, and the approval decision starts a new run in the new location. reason is required. Use source_list to find source roots. Returns { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description:
              'Absolute directory, source root or this thread directory on the run host.',
          },
          target: {
            enum: ['thread', 'agent-default'],
            description:
              'Restore a default location instead of passing path: thread directory or agent default.',
          },
          subpath: {
            type: 'string',
            description: 'Relative subfolder inside the resolved source or worktree.',
          },
          branch: {
            type: 'string',
            description:
              'For a source target, the branch whose worktree should be used; omit to run in the source checkout.',
          },
          reason: {
            type: 'string',
            description: 'Why this thread needs the other location, shown to the owner.',
          },
        },
        required: ['reason'],
        anyOf: [{ required: ['path'] }, { required: ['target'] }],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await switchWorkspace(deps, raw, ctx)),
    }),
  ];
}
