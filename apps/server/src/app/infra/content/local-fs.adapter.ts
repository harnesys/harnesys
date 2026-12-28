import { Injectable } from '@harnesys/brix';
import type {
  ContentReplaceSourceResult,
  ContentSearchSourceResult,
  ContentStat,
  ContentTreeResult,
} from '@harnesys/contracts';
import {
  assertImportPathNotProtected,
  isPathWithinRoot,
  resolveOrgImportRoots,
} from '../../application/content/import-path-guard.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import {
  type ContentDownload,
  type ContentReadResult,
  type ContentReplaceRequest,
  type ContentSearchOptions,
  type ContentWriteResult,
  OrgContentPort,
} from '../../domain/content/org-content.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { WorktreeNotFoundException } from '../../domain/source/source.error.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { createContentEngine } from './content-engine.ts';
import { LocalContentFs } from './local-content-fs.ts';
import { downloadLocalDirectory, importContent, revealContent } from './local-content-ops.ts';

@Injectable()
export class LocalFsContentAdapter extends OrgContentPort {
  private readonly fs: ContentFs = new LocalContentFs();
  private readonly engine = createContentEngine(this.fs, {
    zipDirectory: (root, relPath) => downloadLocalDirectory(this.fs, root, relPath),
  });

  constructor(
    private readonly sourceLocation: SourceLocationPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly layout: HostFsLayoutPort,
    private readonly sourcePaths: SourcePathRegistryPort,
  ) {
    super();
  }

  async listTree(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
    options?: { includeIgnored?: boolean; depth?: number },
  ): Promise<ContentTreeResult> {
    return await this.engine.tree(
      await this.contentRoot(orgId, sourceId, worktreeId),
      relPath,
      options,
    );
  }

  async read(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentReadResult> {
    return await this.engine.read(await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async write(
    orgId: string,
    sourceId: string,
    relPath: string,
    bytes: Uint8Array,
    options?: { ifMatch?: string | null; createOnly?: boolean; worktreeId?: string },
  ): Promise<ContentWriteResult> {
    return await this.engine.write(
      await this.contentRoot(orgId, sourceId, options?.worktreeId),
      relPath,
      bytes,
      options?.ifMatch,
      options?.createOnly,
    );
  }

  async mkdir(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await this.engine.mkdir(await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async remove(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await this.engine.remove(await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async move(
    orgId: string,
    sourceId: string,
    fromRel: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    await this.engine.move(await this.contentRoot(orgId, sourceId, worktreeId), fromRel, toRel);
  }

  async copy(
    orgId: string,
    sourceId: string,
    fromRel: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    await this.engine.copy(await this.contentRoot(orgId, sourceId, worktreeId), fromRel, toRel);
  }

  async importPaths(
    orgId: string,
    sourceId: string,
    fromAbs: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    const destRoot = await this.contentRoot(orgId, sourceId, worktreeId);
    const orgRoots = await resolveOrgImportRoots(
      orgId,
      this.machineConfig.get().id,
      this.sourcePaths,
      this.layout,
    );
    await importContent(this.fs, destRoot, fromAbs, toRel, {
      assertSourceAllowed: async (fromReal) => {
        if (orgRoots.some((root) => isPathWithinRoot(root, fromReal))) {
          return;
        }
        await assertImportPathNotProtected(fromReal, fromAbs, this.layout, orgId);
      },
    });
  }

  async stat(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentStat> {
    return await this.engine.stat(await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async duplicate(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentStat> {
    return await this.engine.duplicate(
      await this.contentRoot(orgId, sourceId, worktreeId),
      relPath,
    );
  }

  async reveal(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await revealContent(this.fs, await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async download(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentDownload> {
    return await this.engine.download(await this.contentRoot(orgId, sourceId, worktreeId), relPath);
  }

  async search(
    orgId: string,
    sourceId: string,
    query: string,
    options: ContentSearchOptions,
    worktreeId?: string,
  ): Promise<ContentSearchSourceResult> {
    return await this.engine.search(
      sourceId,
      await this.contentRoot(orgId, sourceId, worktreeId),
      options.dir ?? '',
      query,
      options,
    );
  }

  async replace(
    orgId: string,
    sourceId: string,
    request: ContentReplaceRequest,
    worktreeId?: string,
  ): Promise<ContentReplaceSourceResult> {
    return await this.engine.replace(
      await this.contentRoot(orgId, sourceId, worktreeId),
      request.options.dir ?? '',
      request.query,
      request.replacement,
      request.options,
    );
  }

  async contentRoot(orgId: string, sourceId: string, worktreeId?: string): Promise<string> {
    if (worktreeId !== undefined) {
      const row = await this.worktrees.findById(orgId, worktreeId);
      if (
        row === null ||
        row.state !== 'ready' ||
        row.layoutVersion !== 2 ||
        row.sourceId !== sourceId ||
        row.hostId !== this.machineConfig.get().id ||
        row.path.length === 0
      ) {
        throw new WorktreeNotFoundException(worktreeId);
      }
      return row.path;
    }
    return (
      await this.sourceLocation.resolve({
        orgId,
        sourceId,
        hostId: this.machineConfig.get().id,
      })
    ).absoluteRoot;
  }
}
