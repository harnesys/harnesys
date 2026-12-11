import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import { extractArchive, removeCreated, sha256OfFile } from './org-data-pack.fs.ts';
import { readPackManifest } from './org-data-pack.manifest.ts';
import { normalizeRemap } from './org-data-pack.paths.ts';
import { planRestore } from './org-data-pack.plan.ts';
import { rebindRestoredRows } from './org-data-pack.rebind.ts';
import { restoreDataDirectories } from './org-data-pack.restore.ts';
import type { OrgDataPackContext } from './org-data-pack.types.ts';
import { repairWorktrees } from './org-data-pack.worktrees.ts';

interface UnpackParams {
  orgId: string;
  archivePath: string;
  sources: OrgBackupSourceEntry[];
  originDataDir: string;
  originHostId: string;
  externalRemap?: ReadonlyMap<string, string>;
}

export async function unpackOrgData(ctx: OrgDataPackContext, params: UnpackParams): Promise<void> {
  const targetHostId = ctx.machineConfig.get().id;
  const targetDataDir = ctx.layout.orgDataDir(params.orgId);
  const work = await mkdtemp(join(tmpdir(), 'harnesys-org-restore-pack-'));
  const created: string[] = [];
  try {
    const unpacked = join(work, 'unpacked');
    await mkdir(unpacked);
    await extractArchive(params.archivePath, unpacked);
    const internal = await readPackManifest(unpacked);
    const manifestSources = params.sources.length > 0 ? params.sources : internal.sources;
    const manifestOriginDataDir = params.originDataDir || internal.originDataDir;
    const manifestOriginHostId = params.originHostId || internal.originHostId;
    const archiveId = await sha256OfFile(params.archivePath);
    const remap = normalizeRemap(params.externalRemap);
    const plans = await planRestore(ctx, {
      orgId: params.orgId,
      targetHostId,
      targetDataDir,
      originDataDir: manifestOriginDataDir,
      originHostId: manifestOriginHostId,
      sources: manifestSources,
      remap,
      archiveId,
    });
    await restoreDataDirectories({
      targetDataDir,
      unpacked,
      originHostId: manifestOriginHostId,
      sources: manifestSources,
      plans,
      created,
      archiveId,
    });
    await rebindRestoredRows(ctx, {
      orgId: params.orgId,
      targetHostId,
      originDataDir: manifestOriginDataDir,
      targetDataDir,
      originHostId: manifestOriginHostId,
      plans,
    });
    await repairWorktrees(ctx, params.orgId, plans);
    await writeFile(join(work, 'restore-journal.json'), JSON.stringify(created));
  } catch (error) {
    await removeCreated(created);
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
