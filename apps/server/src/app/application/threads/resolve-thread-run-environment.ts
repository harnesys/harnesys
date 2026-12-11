import type { RunEnvironment, WorkspaceRef } from '@harnesys/contracts';
import {
  type ResolveRunEnvironmentDeps,
  resolveRunEnvironment,
} from './resolve-run-environment.ts';
import { ThreadWorkspaceService } from './thread-workspace.service.ts';

export interface ThreadRunEnvironmentDeps extends ResolveRunEnvironmentDeps {
  workspace?: ThreadWorkspaceService;
}

export interface ThreadRunEnvironmentInput {
  threadId: string;
  agentId: string;
  explicit?: WorkspaceRef;
  branch?: string;
}

export async function resolveThreadRunEnvironment(
  deps: ThreadRunEnvironmentDeps,
  input: ThreadRunEnvironmentInput,
): Promise<RunEnvironment> {
  const thread = await deps.threads.findById(deps.orgId, input.threadId);
  const issue = thread?.kind === 'issue';
  const workspace =
    issue && deps.workspace !== undefined
      ? await deps.workspace.read(deps.orgId, input.threadId, deps.localHostId)
      : null;
  const explicit = issue ? (workspace?.ref ?? undefined) : input.explicit;
  const branch = issue ? (workspace?.branch ?? undefined) : input.branch;
  return await resolveRunEnvironment(deps, {
    threadId: input.threadId,
    agentId: input.agentId,
    issue,
    ...(explicit === undefined ? {} : { explicit }),
    ...(branch === undefined ? {} : { branch }),
  });
}
