import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { ForbiddenException, Injectable, ValidationException } from '@harnesys/brix';
import type { Source, UiVisibility } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { HostConnectionException, HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { SftpError, SftpPort } from '../../domain/host/sftp.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface AttachSshSourceInput {
  principal: Principal;
  orgId: string;
  connectionId: string;
  remotePath: string;
  name?: string;
  uiVisibility?: UiVisibility;
}

@Injectable()
export class AttachSshSourceUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly sftp: SftpPort,
    private readonly sources: SourceRegistryPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: AttachSshSourceInput): Promise<Source> {
    if (!authorize(input.principal, 'source.write', { orgId: input.orgId })) {
      throw new ForbiddenException('source.write capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    if (input.uiVisibility === 'host') {
      throw new ValidationException(
        'SSH sources are visible to the organization. Host visibility requires a fleet node.',
      );
    }
    const connection = await this.connections.findById(input.orgId, input.connectionId);
    if (!connection) {
      throw new HostNotFoundException(input.connectionId);
    }
    if (connection.hostKeys.length === 0) {
      throw new HostConnectionException(
        'HOST_KEY_UNTRUSTED',
        `Host keys are not trusted for ${connection.name}. Trust the host key first.`,
      );
    }
    const remotePath = posix.normalize(input.remotePath.trim());
    await this.assertRemoteDir(input.orgId, input.connectionId, remotePath);
    const now = new Date().toISOString();
    const record: SourceRecord = {
      id: randomUUID(),
      orgId: input.orgId,
      name: input.name?.trim() || posix.basename(remotePath) || 'Folder',
      description: null,
      distribution: {
        kind: 'ssh',
        connectionId: input.connectionId,
        remotePath,
      },
      uiVisibility: input.uiVisibility ?? 'org',
      isDefault: false,
      vcs: null,
      availability: { hostIds: [] },
      lspJson: null,
      fingerprintJson: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.sources.insert(record);
    this.registryEvents.emit({ orgId: input.orgId, sourceId: record.id });
    return this.sourceView.toPublicSource(record, undefined, {
      path: remotePath,
      pathKind: 'remote',
    });
  }

  private async assertRemoteDir(
    orgId: string,
    connectionId: string,
    remotePath: string,
  ): Promise<void> {
    try {
      const session = await this.sftp.open(orgId, connectionId);
      const entry = await session.stat(remotePath);
      if (entry.kind !== 'directory') {
        throw new SourcePathInvalidException(`remote path is not a directory: ${remotePath}`);
      }
    } catch (error) {
      if (error instanceof SourcePathInvalidException) {
        throw error;
      }
      if (error instanceof HostConnectionException) {
        throw error;
      }
      if (error instanceof SftpError) {
        throw new SourcePathInvalidException(error.message);
      }
      const cause = error instanceof Error ? error.message : String(error);
      throw new SourcePathInvalidException(`remote path is unavailable: ${remotePath}: ${cause}`);
    }
  }
}
