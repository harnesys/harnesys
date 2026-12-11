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
  const path = nonEmpty(input.path, 'path');
  if ('error' in path) {
    return path;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  const subpath = input.subpath === undefined ? undefined : nonEmpty(input.subpath, 'subpath');
  if (subpath !== undefined && 'error' in subpath) {
    return subpath;
  }
  const branch = input.branch === undefined ? undefined : nonEmpty(input.branch, 'branch');
  if (branch !== undefined && 'error' in branch) {
    return branch;
  }
  if (
    deps.agents.resolveWorkspace === undefined ||
    deps.agents.switchThreadWorkspace === undefined
  ) {
    return { error: 'thread workspace switching is not available on this host' };
  }
  const scope = scopeFor(deps, ctx);
  const workspace = await deps.agents.resolveWorkspace(scope, {
    kind: 'folder',
    path: path.value,
    ...(subpath === undefined ? {} : { subpath: subpath.value }),
  });
  return await deps.agents.switchThreadWorkspace(
    scope,
    {
      workspace,
      ...(branch === undefined ? {} : { branch: branch.value }),
      reason: reason.reason,
    },
    ctx.runId ?? null,
    ctx.threadId ?? null,
  );
}

export function createWorkspaceTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('workspace_switch', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Move this thread to another working location for future runs. path must be an absolute path on this run host: an exact source root resolves to that source, a path inside a source or worktree resolves to it, and a path outside every source is a folder on a normal thread. On an issue thread the issue owns the location: the path must resolve to a connected source or worktree, and a switch is refused while the issue has an attached worktree. A switch always becomes a pending owner approval: this run parks, nothing changes in it, and the approval decision starts a new run in the new location. reason is required. Use source_list to find source roots. Returns { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute directory or source root on this run host.',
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
        required: ['path', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await switchWorkspace(deps, raw, ctx)),
    }),
  ];
}
