import { type RunEnvironment, RunEnvironmentSchema } from '@harnesys/contracts';
import type { RunLifecycleStore } from 'harnesys';
import { resolveThreadRunEnvironment } from '../../application/threads/resolve-thread-run-environment.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export interface RunSelector {
  runId?: string;
}

export async function environmentOf(
  deps: OrgRuntimeDeps,
  lifecycle: RunLifecycleStore,
  selector: RunSelector | undefined,
): Promise<RunEnvironment | undefined> {
  if (selector?.runId === undefined) {
    return undefined;
  }
  const run = await lifecycle.get(selector.runId);
  const stored = parseEnvironment(run?.environmentJson);
  if (run === null || stored !== undefined || run.agentId == null) {
    return stored;
  }
  const threadId = run.threadId;
  const agentId = run.agentId;
  if (threadId === undefined || deps.worktrees === undefined) {
    return undefined;
  }
  return await resolveThreadRunEnvironment(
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
}

function parseEnvironment(json: string | undefined): RunEnvironment | undefined {
  if (json === undefined) {
    return undefined;
  }
  try {
    const parsed = RunEnvironmentSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
