import { resolve, sep } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { SourceBackupListResponse, SourceBackupSelection } from '@harnesys/contracts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourceBackupSelectionPort } from '../../domain/source/source-backup-selection.port.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { backupSourceKind } from './backup-source-kind.ts';

export interface ListBackupSourcesInput {
  orgId: string;
}

const SSH_REASON = 'SSH source data lives on the remote host; back it up there.';
const LEGACY_REASON = 'Legacy source layout; recreate the source to include it.';
const MISSING_REASON = 'Source path is missing on this host.';
const NO_MATERIALIZATION_REASON = 'Source has no materialization on this host.';

type BackupLayoutStatus = 'v2' | 'legacy' | 'missing';

@Injectable()
export class ListBackupSourcesUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly selection: SourceBackupSelectionPort,
    private readonly destination: SourceDestinationPort,
    private readonly nodes: NodeRepository,
    private readonly machineConfig: MachineConfigPort,
    private readonly layout: HostFsLayoutPort,
  ) {}

  async execute(input: ListBackupSourcesInput): Promise<SourceBackupListResponse> {
    const hostId = this.machineConfig.get().id;
    const [sources, materializations, selection, nodes, workspace] = await Promise.all([
      this.sources.list(input.orgId),
      this.materializations.listForHost(input.orgId, hostId),
      this.selection.listForOrg(input.orgId),
      this.nodes.list(input.orgId),
      this.sources.findManagedWorkspace(input.orgId),
    ]);
    const stored = new Map(selection.map((row) => [row.sourceId, row.include]));
    const nodeNames = new Map(nodes.map((node) => [node.id, node.name]));
    const rows: SourceBackupSelection[] = [];
    for (const source of sources) {
      rows.push(
        await this.row({
          orgId: input.orgId,
          hostId,
          source,
          workspace,
          stored,
          nodeNames,
          materialization: materializations.find((row) => row.sourceId === source.id) ?? null,
        }),
      );
    }
    return { sources: rows };
  }

  private async row(params: {
    orgId: string;
    hostId: string;
    source: SourceRecord;
    workspace: SourceRecord | null;
    stored: ReadonlyMap<string, boolean>;
    nodeNames: ReadonlyMap<string, string>;
    materialization: {
      localPath: string | null;
      layoutVersion: number;
      state: string;
    } | null;
  }): Promise<SourceBackupSelection> {
    const { orgId, hostId, source, workspace, stored, nodeNames, materialization } = params;
    const isWorkspace = workspace?.id === source.id;
    const kind = backupSourceKind({
      name: source.name,
      distribution: source.distribution,
      vcs: source.vcs,
      managed: source.managed,
    });
    if (source.distribution.kind === 'ssh') {
      return {
        sourceId: source.id,
        name: source.name,
        hostId: null,
        path: null,
        kind,
        layoutStatus: 'missing',
        external: false,
        include: false,
        availableHere: false,
        reason: SSH_REASON,
      };
    }
    if (materialization === null) {
      const remoteHost =
        source.distribution.kind === 'host-bound' && source.distribution.hostId !== hostId
          ? nodeNames.get(source.distribution.hostId)
          : null;
      return {
        sourceId: source.id,
        name: source.name,
        hostId: source.distribution.kind === 'host-bound' ? source.distribution.hostId : null,
        path: null,
        kind,
        layoutStatus: 'missing',
        external: false,
        include: isWorkspace,
        availableHere: false,
        reason:
          remoteHost === undefined || remoteHost === null
            ? NO_MATERIALIZATION_REASON
            : `Source lives on remote host ${remoteHost}; back it up on that host.`,
      };
    }
    const layoutStatus = await this.layoutStatus(
      orgId,
      hostId,
      materialization.layoutVersion,
      materialization.localPath,
    );
    const availableHere = layoutStatus === 'v2' && materialization.state === 'ready';
    const include = isWorkspace || (availableHere && (stored.get(source.id) ?? true));
    return {
      sourceId: source.id,
      name: source.name,
      hostId,
      path: materialization.localPath,
      kind,
      layoutStatus,
      external: this.isExternal(orgId, materialization.localPath),
      include,
      availableHere,
      reason: this.reason(layoutStatus, materialization.state, availableHere),
    };
  }

  private isExternal(orgId: string, path: string | null): boolean {
    if (path === null) {
      return false;
    }
    const root = resolve(this.layout.orgDataDir(orgId));
    const candidate = resolve(path);
    return candidate !== root && !candidate.startsWith(`${root}${sep}`);
  }

  private async layoutStatus(
    orgId: string,
    hostId: string,
    layoutVersion: number,
    path: string | null,
  ): Promise<BackupLayoutStatus> {
    if (layoutVersion < 2) {
      return 'legacy';
    }
    if (path === null) {
      return 'missing';
    }
    const info = await this.destination.stat({ orgId, hostId, path });
    if (!info.exists || info.kind !== 'directory') {
      return 'missing';
    }
    return 'v2';
  }

  private reason(
    layoutStatus: BackupLayoutStatus,
    state: string,
    availableHere: boolean,
  ): string | null {
    if (layoutStatus === 'legacy') {
      return LEGACY_REASON;
    }
    if (layoutStatus === 'missing') {
      return MISSING_REASON;
    }
    if (!availableHere) {
      return `Source is ${state} on this host.`;
    }
    return null;
  }
}
