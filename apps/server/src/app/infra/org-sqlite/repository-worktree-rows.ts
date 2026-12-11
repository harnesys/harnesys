import type {
  RepositoryWorktree,
  RepositoryWorktreeState,
} from '../../domain/source/repository-worktree.ts';
import type { LayoutVersion } from '../../domain/source/source-path.ts';

export function mapRepositoryWorktreeRow(row: {
  id: string;
  org_id: string;
  source_id: string;
  host_id: string;
  branch: string;
  base_commit: string | null;
  path: string | null;
  path_key: string | null;
  is_primary: number | boolean;
  layout_version: number;
  state: string;
  active_run_id: string | null;
  operation_id: string;
  issue_id: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}): RepositoryWorktree {
  return {
    id: row.id,
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    branch: row.branch,
    baseCommit: row.base_commit,
    path: row.path ?? '',
    pathKey: row.path_key ?? '',
    isPrimary: row.is_primary === true || row.is_primary === 1,
    layoutVersion: row.layout_version as LayoutVersion,
    state: row.state as RepositoryWorktreeState,
    activeRunId: row.active_run_id,
    operationId: row.operation_id,
    issueId: row.issue_id,
    lastErrorCode: row.last_error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
