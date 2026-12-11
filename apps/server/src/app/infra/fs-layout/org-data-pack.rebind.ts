import { resolve } from 'node:path';
import { sql } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { rebindAvailability, rebindDistribution } from './org-data-pack.manifest.ts';
import { isPrimary, rewriteManaged } from './org-data-pack.paths.ts';
import {
  type MaterializationRow,
  NOT_INCLUDED,
  type OrgDataPackContext,
  type PlannedSource,
  type ProjectionRow,
  type WorktreeRow,
} from './org-data-pack.types.ts';

interface RebindParams {
  orgId: string;
  targetHostId: string;
  originDataDir: string;
  targetDataDir: string;
  originHostId: string;
  plans: Map<string, PlannedSource>;
  now: string;
}

interface SourceRebindRow {
  id: string;
  distribution_json: string;
  availability_json: string;
}

type Executor = ReturnType<typeof writeExecutorFor>;

export async function rebindRestoredRows(
  ctx: OrgDataPackContext,
  params: Omit<RebindParams, 'now'>,
): Promise<void> {
  await orgTransactions().runInTransaction(
    params.orgId,
    async () => {
      await ctx.persistence.openOrg(params.orgId);
      await rebindInTransaction(writeExecutorFor(params.orgId), {
        ...params,
        now: new Date().toISOString(),
      });
    },
    'org backup restore rebind',
  );
}

async function rebindInTransaction(db: Executor, params: RebindParams): Promise<void> {
  const materials = await db
    .selectFrom('source_materializations')
    .selectAll()
    .where('org_id', '=', params.orgId)
    .execute();
  for (const material of materials) {
    await rebindMaterialization(db, params, material);
  }
  const projections = await db
    .selectFrom('source_materialization_projections')
    .selectAll()
    .where('org_id', '=', params.orgId)
    .execute();
  for (const projection of projections) {
    await rebindProjection(db, params, projection);
  }
  const worktrees = await db
    .selectFrom('repository_worktrees')
    .selectAll()
    .where('org_id', '=', params.orgId)
    .execute();
  for (const worktree of worktrees) {
    await rebindWorktree(db, params, worktree);
  }
  const sources = await db
    .selectFrom('sources')
    .selectAll()
    .where('org_id', '=', params.orgId)
    .execute();
  for (const source of sources) {
    await rebindSource(db, params, source);
  }
  await db
    .updateTable('permission_rules')
    .set({ host_id: params.targetHostId })
    .where('org_id', '=', params.orgId)
    .where('host_id', '=', params.originHostId)
    .execute();
  await remapFolderReferences(db, params.orgId, params.originDataDir, params.targetDataDir);
}

async function rebindSource(
  db: Executor,
  params: RebindParams,
  source: SourceRebindRow,
): Promise<void> {
  const distribution = rebindDistribution(
    source.distribution_json,
    params.originHostId,
    params.targetHostId,
  );
  const availability = rebindAvailability(
    source.availability_json,
    params.originHostId,
    params.targetHostId,
  );
  if (distribution === null && availability === null) {
    return;
  }
  await db
    .updateTable('sources')
    .set({
      ...(distribution === null ? {} : { distribution_json: distribution }),
      ...(availability === null ? {} : { availability_json: availability }),
    })
    .where('org_id', '=', params.orgId)
    .where('id', '=', source.id)
    .execute();
}

async function rebindMaterialization(
  db: Executor,
  params: RebindParams,
  row: MaterializationRow,
): Promise<void> {
  if (row.host_id !== params.originHostId) {
    await db
      .updateTable('source_materializations')
      .set({ state: 'absent', last_error: NOT_INCLUDED, updated_at: params.now })
      .where('org_id', '=', params.orgId)
      .where('source_id', '=', row.source_id)
      .where('host_id', '=', row.host_id)
      .execute();
    return;
  }
  const plan = params.plans.get(row.source_id);
  const path =
    plan?.root ?? rewriteManaged(row.local_path, params.originDataDir, params.targetDataDir);
  await db
    .updateTable('source_materializations')
    .set({
      host_id: params.targetHostId,
      local_path: path,
      path_key: sourcePathKey(path),
      layout_version: 2,
      state: plan ? 'ready' : 'absent',
      last_error: plan ? null : NOT_INCLUDED,
      updated_at: params.now,
    })
    .where('org_id', '=', params.orgId)
    .where('source_id', '=', row.source_id)
    .where('host_id', '=', params.originHostId)
    .execute();
}

async function rebindProjection(
  db: Executor,
  params: RebindParams,
  row: ProjectionRow,
): Promise<void> {
  if (row.host_id !== params.originHostId) {
    await db
      .updateTable('source_materialization_projections')
      .set({ state: 'absent', last_error_code: NOT_INCLUDED, last_confirmed_at: params.now })
      .where('org_id', '=', params.orgId)
      .where('source_id', '=', row.source_id)
      .where('host_id', '=', row.host_id)
      .execute();
    return;
  }
  const plan = params.plans.get(row.source_id);
  const path =
    plan?.root ?? rewriteManaged(row.local_path, params.originDataDir, params.targetDataDir);
  await db
    .updateTable('source_materialization_projections')
    .set({
      host_id: params.targetHostId,
      local_path: path,
      path_key: sourcePathKey(path),
      layout_version: 2,
      state: plan ? 'ready' : 'absent',
      last_error_code: plan ? null : NOT_INCLUDED,
      last_confirmed_at: params.now,
    })
    .where('org_id', '=', params.orgId)
    .where('source_id', '=', row.source_id)
    .where('host_id', '=', params.originHostId)
    .execute();
}

async function rebindWorktree(db: Executor, params: RebindParams, row: WorktreeRow): Promise<void> {
  if (row.host_id !== params.originHostId) {
    if (!isPrimary(row.is_primary)) {
      await db
        .updateTable('repository_worktrees')
        .set({ state: 'failed', last_error_code: NOT_INCLUDED, updated_at: params.now })
        .where('org_id', '=', params.orgId)
        .where('id', '=', row.id)
        .execute();
    }
    return;
  }
  const plan = params.plans.get(row.source_id);
  const path = worktreeRestorePath(params, row, plan);
  const state = worktreeRestored(row, plan) ? 'ready' : 'failed';
  await db
    .updateTable('repository_worktrees')
    .set({
      host_id: params.targetHostId,
      path,
      path_key: sourcePathKey(path),
      layout_version: 2,
      state,
      last_error_code: state === 'ready' ? null : NOT_INCLUDED,
      updated_at: params.now,
    })
    .where('org_id', '=', params.orgId)
    .where('id', '=', row.id)
    .execute();
}

function worktreeRestorePath(
  params: RebindParams,
  row: WorktreeRow,
  plan: PlannedSource | undefined,
): string {
  const worktreePath = plan?.worktrees.get(row.id);
  if (worktreePath !== undefined) {
    return worktreePath;
  }
  if (plan !== undefined && isPrimary(row.is_primary)) {
    return plan.root;
  }
  return rewriteManaged(row.path, params.originDataDir, params.targetDataDir);
}

function worktreeRestored(row: WorktreeRow, plan: PlannedSource | undefined): boolean {
  return plan !== undefined && (plan.worktrees.has(row.id) || isPrimary(row.is_primary));
}

async function remapFolderReferences(
  db: Executor,
  orgId: string,
  originDataDir: string,
  targetDataDir: string,
): Promise<void> {
  if (resolve(originDataDir) === resolve(targetDataDir)) {
    return;
  }
  await sql`
    UPDATE threads SET workspace_ref = replace(workspace_ref, ${originDataDir}, ${targetDataDir})
    WHERE org_id = ${orgId} AND workspace_ref LIKE ${`%${originDataDir}%`}
  `.execute(db);
  await sql`
    UPDATE agents SET config = replace(config, ${originDataDir}, ${targetDataDir})
    WHERE org_id = ${orgId} AND config LIKE ${`%${originDataDir}%`}
  `.execute(db);
}
