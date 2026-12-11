import { resolveThreadRunEnvironment } from '../../application/threads/resolve-thread-run-environment.ts';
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
    const environment = await resolveThreadRunEnvironment(
      {
        orgId: deps.orgId,
        threads: deps.threads,
        agents: deps.agents,
        sources: deps.sources,
        worktrees: deps.worktrees,
        layout: deps.layout,
        localHostId: deps.machineConfig.get().id,
        ...(deps.threadWorkspace === undefined ? {} : { workspace: deps.threadWorkspace }),
      },
      { threadId, agentId },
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
