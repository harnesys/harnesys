import { dirname, resolve } from 'node:path';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import {
  ExternalPathRemapRequiredException,
  SourcePathTakenException,
} from '../../domain/source/source-path.error.ts';
import { isSameOrNestedPath, sourcePathKey } from '../../domain/source/source-path.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { assertEmptyTarget, assertSafeTarget } from './org-data-pack.fs.ts';
import { isInside, pathExists, planPath } from './org-data-pack.paths.ts';
import type { OrgDataPackContext, PlannedSource } from './org-data-pack.types.ts';

interface PlanParams {
  orgId: string;
  targetHostId: string;
  targetDataDir: string;
  originDataDir: string;
  originHostId: string;
  sources: OrgBackupSourceEntry[];
  remap: Map<string, string>;
  archiveId: string;
}

export async function planRestore(
  ctx: OrgDataPackContext,
  params: PlanParams,
): Promise<Map<string, PlannedSource>> {
  const missingParents: string[] = [];
  const plans = new Map<string, PlannedSource>();
  for (const entry of params.sources) {
    if (entry.hostId !== params.originHostId) {
      continue;
    }
    const root = planPath({
      recorded: entry.path,
      originDataDir: params.originDataDir,
      targetDataDir: params.targetDataDir,
      remap: params.remap,
      sourceRoot: entry.path,
      worktreePath: null,
    });
    if (!isInside(params.originDataDir, entry.path) && !(await pathExists(dirname(root)))) {
      missingParents.push(entry.path);
    }
    const worktrees = new Map<string, string>();
    for (const worktree of entry.worktrees) {
      worktrees.set(
        worktree.id,
        planPath({
          recorded: worktree.path,
          originDataDir: params.originDataDir,
          targetDataDir: params.targetDataDir,
          remap: params.remap,
          sourceRoot: entry.path,
          worktreePath: worktree.path,
        }),
      );
    }
    plans.set(entry.sourceId, { entry, root, worktrees });
  }
  if (missingParents.length > 0) {
    throw new ExternalPathRemapRequiredException(missingParents, params.archiveId);
  }
  await validateTargets(ctx, {
    orgId: params.orgId,
    targetHostId: params.targetHostId,
    targetDataDir: params.targetDataDir,
    plans,
  });
  return plans;
}

interface ValidateParams {
  orgId: string;
  targetHostId: string;
  targetDataDir: string;
  plans: Map<string, PlannedSource>;
}

async function validateTargets(ctx: OrgDataPackContext, params: ValidateParams): Promise<void> {
  await assertEmptyTarget(params.targetDataDir);
  const targets: string[] = [];
  for (const plan of params.plans.values()) {
    targets.push(plan.root, ...plan.worktrees.values());
  }
  for (const target of targets) {
    await assertSafeTarget(target);
    await assertEmptyTarget(target);
    assertNoOverlap(target, targets);
  }
  const occupied = await existingTargetPaths(ctx, params.orgId, params.targetHostId);
  for (const target of targets) {
    assertNotOccupied(target, occupied);
  }
}

function assertNoOverlap(target: string, targets: string[]): void {
  for (const other of targets) {
    if (other === target) {
      continue;
    }
    if (isSameOrNestedPath(sourcePathKey(target), sourcePathKey(other))) {
      throw new SourcePathTakenException(other);
    }
  }
}

function assertNotOccupied(target: string, occupied: string[]): void {
  for (const path of occupied) {
    if (isSameOrNestedPath(sourcePathKey(target), sourcePathKey(path))) {
      throw new SourcePathTakenException(path);
    }
  }
}

async function existingTargetPaths(
  ctx: OrgDataPackContext,
  orgId: string,
  targetHostId: string,
): Promise<string[]> {
  const session = await ctx.persistence.openOrg(orgId);
  const executor = kyselyExecutorFor(orgId, session);
  const materials = await executor
    .selectFrom('source_materializations')
    .select('local_path')
    .where('org_id', '=', orgId)
    .where('host_id', '=', targetHostId)
    .where('local_path', 'is not', null)
    .execute();
  const worktrees = await executor
    .selectFrom('repository_worktrees')
    .select('path')
    .where('org_id', '=', orgId)
    .where('host_id', '=', targetHostId)
    .where('path', 'is not', null)
    .execute();
  return [...materials, ...worktrees]
    .map((row) => ('local_path' in row ? row.local_path : row.path))
    .filter((path): path is string => path !== null)
    .map((path) => resolve(path));
}
