import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ORG_BACKUP_VERSION } from '@harnesys/contracts';
import type {
  OrgBackupSourceEntry,
  OrgDataPackResult,
} from '../../domain/machine/org-data-pack.port.ts';
import { DefaultSourceBackupUnavailableException } from '../../domain/source/source-path.error.ts';
import { copyOrdinaryData, copyTree } from './org-data-pack.fs.ts';
import { releaseLease } from './org-data-pack.leases.ts';
import { assertDefaultSourceMaterialization } from './org-data-pack.manifest.ts';
import { sourceStagePath } from './org-data-pack.paths.ts';
import {
  findDefaultSource,
  readMaterializations,
  readSourceRows,
  readWorktrees,
  selectSources,
} from './org-data-pack.selection.ts';
import {
  type MaterializationRow,
  type OrgDataPackContext,
  PACK_MANIFEST_FILE,
  type PackManifest,
  type WorktreeRow,
} from './org-data-pack.types.ts';

const execFileAsync = promisify(execFile);

interface PackParams {
  orgId: string;
  dataDir: string;
  outPath: string;
  includeSourceIds: ReadonlySet<string>;
}

export async function packOrgData(
  ctx: OrgDataPackContext,
  params: PackParams,
): Promise<OrgDataPackResult> {
  const hostId = ctx.machineConfig.get().id;
  const rows = await readSourceRows(ctx, params.orgId);
  const materializations = await readMaterializations(ctx, params.orgId, hostId);
  const worktrees = await readWorktrees(ctx, params.orgId, hostId);
  const defaultSource = findDefaultSource(rows);
  if (defaultSource === null) {
    throw new DefaultSourceBackupUnavailableException('the default source is missing');
  }
  assertDefaultSourceMaterialization(
    materializations.find((row) => row.source_id === defaultSource.id),
  );
  const selected = await selectSources(ctx, {
    orgId: params.orgId,
    hostId,
    rows,
    materializations,
    worktrees,
    defaultSourceId: defaultSource.id,
    includeSourceIds: params.includeSourceIds,
  });
  const staging = await mkdtemp(join(tmpdir(), 'harnesys-org-pack-'));
  try {
    const dataStage = join(staging, 'data');
    await mkdir(dataStage, { recursive: true });
    await copyOrdinaryData(
      params.dataDir,
      dataStage,
      excludedPaths(materializations, worktrees),
      ctx.logger,
    );
    for (const entry of selected.entries) {
      await copySelectedSource(staging, params.dataDir, hostId, entry);
    }
    const manifest: PackManifest = {
      version: ORG_BACKUP_VERSION,
      originHostId: hostId,
      originDataDir: params.dataDir,
      sources: selected.entries,
    };
    await writeFile(join(staging, PACK_MANIFEST_FILE), JSON.stringify(manifest, null, 2));
    await mkdir(dirname(params.outPath), { recursive: true });
    await execFileAsync('tar', ['-czf', `${params.outPath}.tmp`, '-C', staging, '.']);
    await rename(`${params.outPath}.tmp`, params.outPath);
    return { sources: selected.entries };
  } finally {
    await rm(staging, { recursive: true, force: true });
    for (const sourceId of selected.leased) {
      await releaseLease(ctx, params.orgId, sourceId).catch(() => undefined);
    }
  }
}

function excludedPaths(
  materializations: MaterializationRow[],
  worktrees: WorktreeRow[],
): Set<string> {
  const excluded = new Set<string>();
  for (const row of materializations) {
    if (row.local_path) {
      excluded.add(resolve(row.local_path));
    }
  }
  for (const row of worktrees) {
    if (row.path) {
      excluded.add(resolve(row.path));
    }
  }
  return excluded;
}

async function copySelectedSource(
  staging: string,
  dataDir: string,
  hostId: string,
  entry: OrgBackupSourceEntry,
): Promise<void> {
  const rootTarget = sourceStagePath(staging, dataDir, hostId, entry, null);
  await copyTree(entry.path, rootTarget);
  for (const worktree of entry.worktrees) {
    const target = sourceStagePath(staging, dataDir, hostId, entry, worktree);
    await copyTree(worktree.path, target);
  }
}
