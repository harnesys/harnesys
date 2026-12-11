import type { RunEnvironment } from '@harnesys/contracts';
import { resolveThreadRunEnvironment } from '../../application/threads/resolve-thread-run-environment.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function environmentForOf(
  deps: OrgRuntimeDeps,
): ((threadId: string, agentId: string) => Promise<RunEnvironment | undefined>) | undefined {
  const worktrees = deps.worktrees;
  if (worktrees === undefined) {
    return undefined;
  }
  return async (threadId, agentId) =>
    await resolveThreadRunEnvironment(
      {
        orgId: deps.orgId,
        threads: deps.threads,
        agents: deps.agents,
        sources: deps.sources,
        worktrees,
        layout: deps.layout,
        localHostId: deps.machineConfig.get().id,
        ...(deps.threadWorkspace === undefined ? {} : { workspace: deps.threadWorkspace }),
      },
      { threadId, agentId },
    );
}
