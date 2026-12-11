import type { WorkspaceRef } from '@harnesys/contracts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { runChangeSetTool } from './change-set-park.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { nonEmpty, validateReason } from './mode-input.ts';
import { scopeFor } from './scope-for.ts';

type Result<T> = T | { error: string };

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
  const path = nonEmpty(input.path, 'path');
  if ('error' in path) {
    return path;
  }
  const workspace = samePath(path.value, ctx.paths?.threadDir)
    ? ({ kind: 'thread' } as const)
    : await resolvePathWorkspace(deps, ctx, path.value);
  if (!('kind' in workspace)) {
    return workspace;
  }
  return await switchTo(workspace, reason.reason, deps, ctx);
}

async function resolvePathWorkspace(
  deps: CreateAgentsToolsParams,
  ctx: ToolContext,
  path: string,
): Promise<WorkspaceRef | { error: string }> {
  if (deps.agents.resolveWorkspace === undefined) {
    return { error: 'thread workspace switching is not available on this host' };
  }
  return await deps.agents.resolveWorkspace(scopeFor(deps, ctx), {
    kind: 'folder',
    path,
  });
}

async function switchTo(
  workspace: WorkspaceRef,
  reason: string,
  deps: CreateAgentsToolsParams,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  if (deps.agents.switchThreadWorkspace === undefined) {
    return { error: 'thread workspace switching is not available on this host' };
  }
  return await deps.agents.switchThreadWorkspace(
    scopeFor(deps, ctx),
    { workspace, reason },
    ctx.runId ?? null,
    ctx.threadId ?? null,
  );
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
        'Move this thread to an absolute directory for future runs. Pass the absolute path on this run host: an exact source root resolves to that source, a path inside a source or worktree resolves to it plus the relative subpath, a path outside every source is a folder, and this thread directory resets the thread location. A plain folder is a location only: reads and edits there still need file access rules. On an issue thread the issue owns the location: the path must resolve to a connected source or worktree, and a switch is refused while the issue has an attached worktree. A switch always becomes a pending owner approval: this run parks, nothing changes in it, and the approval decision starts a new run in the new location. reason is required. Use source_list to find source roots. Returns { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description:
              'Absolute directory, source root, worktree path or this thread directory on the run host.',
          },
          reason: {
            type: 'string',
            description: 'Why this thread needs the other location, shown to the owner.',
          },
        },
        required: ['path', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await switchWorkspace(deps, raw, ctx)),
    }),
  ];
}
