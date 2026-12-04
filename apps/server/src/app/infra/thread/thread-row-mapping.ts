import type { ThreadKind, ThreadVisibility, WorkspaceRef } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { parseThreadPolicy } from '../../domain/thread/thread-policy.ts';
import type { ThreadsTable } from '../persistence/schema/org-db.ts';
import { mapLegacyDirectory, parseWorkspaceRef, type SourceRoot } from './legacy-workspace-ref.ts';

export function toThread(row: Selectable<ThreadsTable>, sourceRoots: SourceRoot[]): ThreadRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    kind: row.kind as ThreadKind,
    visibility: row.visibility as ThreadVisibility,
    dmKey: row.dm_key ?? null,
    autoReplyAgentId: row.auto_reply_agent_id ?? null,
    policy: parseThreadPolicy(row.policy),
    lastThreadSeq: Number(row.last_thread_seq ?? 0),
    conversationCount: Number(row.conversation_count ?? 0),
    parentThreadId: row.parent_thread_id ?? null,
    forkAt: row.fork_at ?? null,
    inheritedEventCount: Number(row.inherited_event_count ?? '0'),
    metadata: parseMetadata(row.metadata),
    issueId: row.issue_id ?? null,
    runProfileId: row.run_profile_id ?? null,
    runDirectory: row.run_directory ?? null,
    workspaceRef: workspaceRefOf(row, sourceRoots),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function workspaceRefOf(
  row: Selectable<ThreadsTable>,
  sourceRoots: SourceRoot[],
): WorkspaceRef | null {
  const stored = parseWorkspaceRef(row.workspace_ref);
  if (stored !== null) {
    return stored;
  }
  if (row.run_directory === null || row.run_directory.length === 0) {
    return null;
  }
  return mapLegacyDirectory({ runDirectory: row.run_directory, sourceRoots });
}

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}
