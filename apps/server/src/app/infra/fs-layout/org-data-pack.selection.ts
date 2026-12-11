import { resolve } from 'node:path';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import { WorkspaceBackupUnavailableException } from '../../domain/source/source-path.error.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { acquireLease } from './org-data-pack.leases.ts';
import { sourceKind, sourceUnavailable } from './org-data-pack.manifest.ts';
import { isPrimary, pathExists } from './org-data-pack.paths.ts';
import {
  type MaterializationRow,
  type OrgDataPackContext,
  type SourceRow,
  WORKSPACE_SOURCE_NAME,
  type WorktreeRow,
} from './org-data-pack.types.ts';

export async function readSourceRows(ctx: OrgDataPackContext, orgId: string): Promise<SourceRow[]> {
  const session = await ctx.persistence.openOrg(orgId);
  const rows = await kyselyExecutorFor(orgId, session)
    .selectFrom('sources')
    .select(['id', 'org_id', 'name', 'distribution_json', 'managed', 'vcs_json'])
    .where('org_id', '=', orgId)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    org_id: row.org_id,
    name: row.name,
    distributed: row.distribution_json,
    managed: row.managed,
    vcs_json: row.vcs_json,
  }));
}

export async function readMaterializations(
  ctx: OrgDataPackContext,
  orgId: string,
  hostId: string,
): Promise<MaterializationRow[]> {
  const session = await ctx.persistence.openOrg(orgId);
  return kyselyExecutorFor(orgId, session)
    .selectFrom('source_materializations')
    .select([
      'source_id',
      'host_id',
      'local_path',
      'path_key',
      'layout_version',
      'operation_id',
      'state',
      'last_error',
    ])
    .where('org_id', '=', orgId)
    .where('host_id', '=', hostId)
    .execute();
}

export async function readWorktrees(
  ctx: OrgDataPackContext,
  orgId: string,
  hostId: string,
): Promise<WorktreeRow[]> {
  const session = await ctx.persistence.openOrg(orgId);
  return kyselyExecutorFor(orgId, session)
    .selectFrom('repository_worktrees')
    .select([
      'id',
      'source_id',
      'host_id',
      'path',
      'path_key',
      'is_primary',
      'layout_version',
      'state',
      'operation_id',
    ])
    .where('org_id', '=', orgId)
    .where('host_id', '=', hostId)
    .execute();
}

export function findWorkspace(rows: SourceRow[]): SourceRow | null {
  return (
    rows.find((row) => row.managed === 1 && row.name === WORKSPACE_SOURCE_NAME) ??
    rows.find((row) => row.name === WORKSPACE_SOURCE_NAME) ??
    null
  );
}

interface SelectParams {
  orgId: string;
  hostId: string;
  rows: SourceRow[];
  materializations: MaterializationRow[];
  worktrees: WorktreeRow[];
  workspaceId: string;
  includeSourceIds: ReadonlySet<string>;
}

export interface SelectedSources {
  entries: OrgBackupSourceEntry[];
  leased: string[];
}

export async function selectSources(
  ctx: OrgDataPackContext,
  params: SelectParams,
): Promise<SelectedSources> {
  const entries: OrgBackupSourceEntry[] = [];
  const leased: string[] = [];
  for (const row of params.rows) {
    if (row.id !== params.workspaceId && !params.includeSourceIds.has(row.id)) {
      continue;
    }
    const selected = await selectSource(ctx, params, row);
    if (selected.leased) {
      leased.push(row.id);
    }
    if (selected.entry !== null) {
      entries.push(selected.entry);
    }
  }
  return { entries, leased };
}

interface SelectOutcome {
  entry: OrgBackupSourceEntry | null;
  leased: boolean;
}

async function selectSource(
  ctx: OrgDataPackContext,
  params: SelectParams,
  row: SourceRow,
): Promise<SelectOutcome> {
  const isWorkspace = row.id === params.workspaceId;
  const materialization = params.materializations.find((item) => item.source_id === row.id);
  const unavailable = sourceUnavailable(materialization);
  if (unavailable !== null) {
    if (isWorkspace) {
      throw new WorkspaceBackupUnavailableException(unavailable);
    }
    ctx.logger.warn(
      { orgId: params.orgId, sourceId: row.id, reason: unavailable },
      'source skipped from backup',
    );
    return { entry: null, leased: false };
  }
  if (materialization === undefined) {
    return { entry: null, leased: false };
  }
  if (!(await acquireLease(ctx, params.orgId, row.id, params.hostId))) {
    if (isWorkspace) {
      throw new WorkspaceBackupUnavailableException('the workspace source cannot be quiesced');
    }
    ctx.logger.warn(
      { orgId: params.orgId, sourceId: row.id },
      'source could not be quiesced for backup',
    );
    return { entry: null, leased: false };
  }
  const path = resolve(materialization.local_path ?? '');
  if (!(await pathExists(path))) {
    if (isWorkspace) {
      throw new WorkspaceBackupUnavailableException('the workspace path is missing');
    }
    ctx.logger.warn(
      { orgId: params.orgId, sourceId: row.id, path },
      'source path missing from backup',
    );
    return { entry: null, leased: true };
  }
  const sourceWorktrees = params.worktrees
    .filter(
      (item) =>
        item.source_id === row.id &&
        !isPrimary(item.is_primary) &&
        item.layout_version === 2 &&
        item.path !== null,
    )
    .map((item) => ({ id: item.id, path: resolve(item.path ?? '') }));
  return {
    entry: {
      sourceId: row.id,
      hostId: params.hostId,
      name: row.name,
      path,
      kind: sourceKind(row),
      include: true,
      worktrees: sourceWorktrees,
    },
    leased: true,
  };
}
