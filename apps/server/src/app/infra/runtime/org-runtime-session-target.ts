import { resolveRunEnvironment } from '../../application/threads/resolve-run-environment.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { prepareTarget, type TargetCache } from './prepare-org-target.ts';

export async function prepareSessionTarget(
  deps: OrgRuntimeDeps,
  threadId: string,
  agentId: string,
  targetCache: TargetCache,
) {
  if (deps.worktrees === undefined) {
    return await prepareTarget(deps, threadId, agentId, targetCache);
  }
  try {
    const workspace =
      deps.threadWorkspace === undefined
        ? null
        : await deps.threadWorkspace.read(deps.orgId, threadId);
    const issue = workspace?.owner === 'issue';
    const explicit = issue ? (workspace?.ref ?? undefined) : undefined;
    const branch = issue ? (workspace?.branch ?? undefined) : undefined;
    const environment = await resolveRunEnvironment(
      {
        orgId: deps.orgId,
        threads: deps.threads,
        agents: deps.agents,
        sources: deps.sources,
        worktrees: deps.worktrees,
        layout: deps.layout,
        localHostId: deps.machineConfig.get().id,
      },
      {
        threadId,
        agentId,
        issue,
        ...(explicit === undefined ? {} : { explicit }),
        ...(branch === undefined ? {} : { branch }),
      },
    );
    return await prepareTarget(deps, threadId, agentId, targetCache, { environment });
  } catch (error) {
    deps.logger?.warn(
      { error, threadId, agentId },
      'run environment unresolved; falling back to the thread dir, tools that read/write files may see a different root than an anchored run',
    );
    return await prepareTarget(deps, threadId, agentId, targetCache);
  }
}
