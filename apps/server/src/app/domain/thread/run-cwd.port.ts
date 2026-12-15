import type { WorkspaceRef } from '@harnesys/contracts';

export type ResolveRunCwdInput =
  | { orgId: string; threadId: string }
  | { orgId: string; workspace: WorkspaceRef };

export interface RunCwdQuery {
  orgId: string;
  threadId?: string;
  workspace?: WorkspaceRef;
}

export function runCwdInputOf(query: RunCwdQuery): ResolveRunCwdInput | null {
  if (query.threadId !== undefined) {
    return { orgId: query.orgId, threadId: query.threadId };
  }
  if (query.workspace !== undefined) {
    return { orgId: query.orgId, workspace: query.workspace };
  }
  return null;
}

export abstract class RunCwdResolverPort {
  /**
   * Absolute directory the next run of this thread will use, or null when the
   * workspace cannot be resolved or does not exist. Never falls back to home or
   * to the server working directory.
   */
  abstract resolve(input: ResolveRunCwdInput): Promise<string | null>;
}
