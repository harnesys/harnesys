import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { copyTree, replaceEmptyDirectory, restoreExternal } from './org-data-pack.fs.ts';
import { pathExists } from './org-data-pack.paths.ts';
import { EXTERNAL_DIR, type PlannedSource, RESTORE_SUFFIX } from './org-data-pack.types.ts';

interface RestoreParams {
  targetDataDir: string;
  unpacked: string;
  originHostId: string;
  sources: OrgBackupSourceEntry[];
  plans: Map<string, PlannedSource>;
  created: string[];
  archiveId: string;
}

export async function restoreDataDirectories(params: RestoreParams): Promise<void> {
  const stagedData = join(params.unpacked, 'data');
  if (!(await pathExists(stagedData))) {
    throw new OrgBackupInvalidException('data pack does not contain org data');
  }
  const dataTemp = `${params.targetDataDir}${RESTORE_SUFFIX}-${params.archiveId.slice(0, 12)}`;
  await rm(dataTemp, { recursive: true, force: true });
  await copyTree(stagedData, dataTemp);
  await replaceEmptyDirectory(params.targetDataDir, dataTemp);
  params.created.push(params.targetDataDir);
  for (const entry of params.sources) {
    if (entry.hostId !== params.originHostId) {
      continue;
    }
    const plan = params.plans.get(entry.sourceId);
    if (plan === undefined) {
      continue;
    }
    await restoreSourceExternals(params, entry, plan);
  }
}

async function restoreSourceExternals(
  params: RestoreParams,
  entry: OrgBackupSourceEntry,
  plan: PlannedSource,
): Promise<void> {
  const externalRoot = join(
    params.unpacked,
    EXTERNAL_DIR,
    entry.sourceId,
    params.originHostId,
    'root',
  );
  if (await pathExists(externalRoot)) {
    await restoreExternal(externalRoot, plan.root, params.archiveId, params.created);
  }
  for (const worktree of entry.worktrees) {
    const target = plan.worktrees.get(worktree.id);
    if (target === undefined) {
      continue;
    }
    const staged = join(
      params.unpacked,
      EXTERNAL_DIR,
      entry.sourceId,
      params.originHostId,
      'worktrees',
      worktree.id,
    );
    if (await pathExists(staged)) {
      await restoreExternal(staged, target, params.archiveId, params.created);
    }
  }
}
