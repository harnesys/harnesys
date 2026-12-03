import type { ThreadKind, ThreadVisibility } from '@harnesys/contracts';
import type { ThreadPatch } from '../../domain/thread/thread.ts';
import { projectLegacyRunDirectory, type SourceRoot } from './legacy-workspace-ref.ts';

export interface ThreadPatchUpdates {
  title?: string;
  kind?: ThreadKind;
  visibility?: ThreadVisibility;
  auto_reply_agent_id?: string | null;
  policy?: string;
  metadata?: string;
  issue_id?: string | null;
  run_profile_id?: string | null;
  run_directory?: string | null;
  workspace_ref?: string | null;
  updated_at: string;
}

export function threadPatchUpdates(
  patch: ThreadPatch,
  sourceRoots: ReadonlyArray<SourceRoot> = [],
): ThreadPatchUpdates {
  const updates: ThreadPatchUpdates = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) {
    updates.title = patch.title;
  }
  if (patch.kind !== undefined) {
    updates.kind = patch.kind;
  }
  if (patch.visibility !== undefined) {
    updates.visibility = patch.visibility;
  }
  if (patch.autoReplyAgentId !== undefined) {
    updates.auto_reply_agent_id = patch.autoReplyAgentId;
  }
  if (patch.policy !== undefined) {
    updates.policy = JSON.stringify(patch.policy);
  }
  if (patch.metadata !== undefined) {
    updates.metadata = JSON.stringify(patch.metadata);
  }
  if (patch.issueId !== undefined) {
    updates.issue_id = patch.issueId;
  }
  if (patch.runProfileId !== undefined) {
    updates.run_profile_id = patch.runProfileId;
  }
  if (patch.workspaceRef !== undefined) {
    updates.workspace_ref = patch.workspaceRef === null ? null : JSON.stringify(patch.workspaceRef);
    const legacy = projectLegacyRunDirectory(patch.workspaceRef, sourceRoots);
    if (legacy !== null) {
      updates.run_directory = legacy;
    }
  } else if (patch.runDirectory !== undefined) {
    updates.run_directory = patch.runDirectory;
  }
  return updates;
}
