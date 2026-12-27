import { Injectable } from '@harnesys/brix';
import type {
  ContentReplaceSourceResult,
  ContentSearchSourceResult,
  ContentStat,
  ContentTreeResult,
} from '@harnesys/contracts';
import {
  type ContentDownload,
  type ContentReadResult,
  type ContentReplaceRequest,
  type ContentSearchOptions,
  type ContentWriteResult,
  OrgContentPort,
} from '../../domain/content/org-content.port.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import { OrgExecutionReplicaPort } from '../../domain/fleet/org-execution-replica.port.ts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { SftpPort } from '../../domain/host/sftp.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  WorktreeNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { LocalFsContentAdapter } from './local-fs.adapter.ts';
import { type ContentPaths, fleetContentPort } from './routing-content.fleet.ts';
import {
  contentRouteTarget,
  findSourceForContentRoute,
  readyContentHostIds,
} from './routing-content.route.ts';
import { SshContentAdapter } from './ssh/ssh-content.adapter.ts';

@Injectable()
export class RoutingContentAdapter extends OrgContentPort {
  constructor(
    private readonly local: LocalFsContentAdapter,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly proxy: FleetContentProxyPort,
    private readonly replica: OrgExecutionReplicaPort,
    private readonly sftp: SftpPort,
    private readonly hostConnections: HostConnectionRepositoryPort,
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
    return await (await this.backend(orgId, sourceId)).listTree(
      orgId,
      sourceId,
      relPath,
      worktreeId,
      options,
    );
  }

  async read(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentReadResult> {
    return await (await this.backend(orgId, sourceId)).read(orgId, sourceId, relPath, worktreeId);
  }

  async write(
    orgId: string,
    sourceId: string,
    relPath: string,
    bytes: Uint8Array,
    options?: { ifMatch?: string | null; createOnly?: boolean; worktreeId?: string },
  ): Promise<ContentWriteResult> {
    return await (await this.backend(orgId, sourceId)).write(
      orgId,
      sourceId,
      relPath,
      bytes,
      options,
    );
  }

  async mkdir(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).mkdir(orgId, sourceId, relPath, worktreeId);
  }

  async remove(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).remove(orgId, sourceId, relPath, worktreeId);
  }

  async move(
    orgId: string,
    sourceId: string,
    fromRel: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).move(orgId, sourceId, fromRel, toRel, worktreeId);
  }

  async copy(
    orgId: string,
    sourceId: string,
    fromRel: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).copy(orgId, sourceId, fromRel, toRel, worktreeId);
  }

  async importPaths(
    orgId: string,
    sourceId: string,
    fromAbs: string,
    toRel: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).importPaths(
      orgId,
      sourceId,
      fromAbs,
      toRel,
      worktreeId,
    );
  }

  async stat(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentStat> {
    return await (await this.backend(orgId, sourceId)).stat(orgId, sourceId, relPath, worktreeId);
  }

  async duplicate(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentStat> {
    return await (await this.backend(orgId, sourceId)).duplicate(
      orgId,
      sourceId,
      relPath,
      worktreeId,
    );
  }

  async reveal(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<void> {
    await (await this.backend(orgId, sourceId)).reveal(orgId, sourceId, relPath, worktreeId);
  }

  async download(
    orgId: string,
    sourceId: string,
    relPath: string,
    worktreeId?: string,
  ): Promise<ContentDownload> {
    return await (await this.backend(orgId, sourceId)).download(
      orgId,
      sourceId,
      relPath,
      worktreeId,
    );
  }

  async search(
    orgId: string,
    sourceId: string,
    query: string,
    options: ContentSearchOptions,
    worktreeId?: string,
  ): Promise<ContentSearchSourceResult> {
    return await (await this.backend(orgId, sourceId)).search(
      orgId,
      sourceId,
      query,
      options,
      worktreeId,
    );
  }

  async replace(
    orgId: string,
    sourceId: string,
    request: ContentReplaceRequest,
    worktreeId?: string,
  ): Promise<ContentReplaceSourceResult> {
    return await (await this.backend(orgId, sourceId)).replace(
      orgId,
      sourceId,
      request,
      worktreeId,
    );
  }

  private async backend(orgId: string, sourceId: string): Promise<OrgContentPort> {
    const source = await findSourceForContentRoute({
      orgId,
      sourceId,
      local: await this.sources.findById(orgId, sourceId),
      snapshot: await this.replica.get(orgId),
    });
    if (!source) {
      throw new SourceNotFoundException(sourceId);
    }
    const localHostId = this.machineConfig.get().id;
    const target = contentRouteTarget({
      localHostId,
      distribution: source.distribution,
      readyHostIds: readyContentHostIds({
        localHostId,
        localReady:
          (await this.materializations.find(orgId, sourceId, localHostId))?.state === 'ready',
        projectionReadyHostIds: readyRowHostIds(
          await this.materializations.listProjectionsForSource(orgId, sourceId),
        ),
        materializationReadyHostIds: readyRowHostIds(
          await this.materializations.listForSource(orgId, sourceId),
        ),
      }),
    });
    switch (target.kind) {
      case 'local':
        return this.local;
      case 'fleet':
        return fleetContentPort(this.proxy, target.hostId, (worktreeId) =>
          this.storedPaths(orgId, sourceId, target.hostId, worktreeId),
        );
      case 'ssh':
        return await this.ssh(orgId, target.connectionId, target.remotePath);
    }
  }

  private async storedPaths(
    orgId: string,
    sourceId: string,
    hostId: string,
    worktreeId: string | undefined,
  ): Promise<ContentPaths> {
    const sourcePath = await this.storedSourcePath(orgId, sourceId, hostId);
    if (worktreeId === undefined) {
      return { sourcePath };
    }
    return {
      sourcePath,
      worktreePath: await this.storedWorktreePath(orgId, sourceId, hostId, worktreeId),
    };
  }

  private async storedSourcePath(orgId: string, sourceId: string, hostId: string): Promise<string> {
    const local = await this.materializations.find(orgId, sourceId, hostId);
    const projection =
      local ?? (await this.materializations.findProjection(orgId, sourceId, hostId));
    if (projection === null) {
      throw new SourceMaterializationAbsentException(sourceId, hostId);
    }
    if (projection.layoutVersion !== 2) {
      throw new LegacyLayoutUnsupportedException(`source ${sourceId} on host ${hostId}`);
    }
    if (projection.state !== 'ready' || projection.localPath === null) {
      throw new SourceMaterializationAbsentException(sourceId, hostId);
    }
    return projection.localPath;
  }

  private async storedWorktreePath(
    orgId: string,
    sourceId: string,
    hostId: string,
    worktreeId: string,
  ): Promise<string> {
    const row = await this.worktrees.findById(orgId, worktreeId);
    if (
      row === null ||
      row.sourceId !== sourceId ||
      row.hostId !== hostId ||
      row.layoutVersion !== 2 ||
      row.state !== 'ready' ||
      row.path.length === 0
    ) {
      throw new WorktreeNotFoundException(worktreeId);
    }
    return row.path;
  }

  private async ssh(
    orgId: string,
    connectionId: string,
    remotePath: string,
  ): Promise<OrgContentPort> {
    const connection = await this.hostConnections.findById(orgId, connectionId);
    if (connection === null) {
      throw new HostNotFoundException(connectionId);
    }
    return new SshContentAdapter(this.sftp, orgId, connection.id, connection.name, remotePath);
  }
}

function readyRowHostIds(rows: readonly { hostId: string; state: string }[]): string[] {
  return rows.filter((row) => row.state === 'ready').map((row) => row.hostId);
}
