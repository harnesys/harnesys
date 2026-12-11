import type { SendThreadRunBody, WorkspaceRef } from '@harnesys/contracts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadWorkspaceService } from './thread-workspace.service.ts';

export interface WorkspaceIntentDeps {
  workspace: ThreadWorkspaceService;
}

export interface WorkspaceIntent {
  workspaceRef?: WorkspaceRef;
  branch?: string;
}

export async function workspaceIntentOf(
  deps: WorkspaceIntentDeps,
  orgId: string,
  thread: ThreadRecord,
  body: SendThreadRunBody,
): Promise<WorkspaceIntent> {
  if (thread.kind === 'issue' && thread.issueId !== null) {
    const snapshot = await deps.workspace.read(orgId, thread.id);
    return {
      ...(snapshot.ref === null ? {} : { workspaceRef: snapshot.ref }),
      ...(snapshot.branch === null ? {} : { branch: snapshot.branch }),
    };
  }
  return body.workspaceRef === undefined ? {} : { workspaceRef: body.workspaceRef };
}
