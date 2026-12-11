import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { Source, UiVisibility } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type NodePrincipal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  SourcePathOwnedByOtherOrgException,
  SourcePathTakenException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import {
  type InsertSourceInput,
  type SourceRecord,
  SourceRegistryPort,
} from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { hashNodeToken } from '../fleet/hash-node-token.ts';
import {
  existingLocalResult,
  type LocalGitProbe,
  probeLocalGit,
  resolveAttestedRemotePath,
} from './attach-local-folder.helpers.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface AttachLocalFolderInput {
  orgId: string;
  absolutePath: string;
  name?: string;
  hostId?: string;
  uiVisibility?: UiVisibility;
  operationId?: string;
  callerBearerToken?: string;
}

@Injectable()
export class AttachLocalFolderUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly transactions: OrgTransactionPort,
    private readonly locks: SourcePathLockPort,
    private readonly destinations: SourceDestinationPort,
    private readonly pathRegistry: SourcePathRegistryPort,
    private readonly pathOwners: SourcePathOwnerPort,
    private readonly nodes: NodeRepository,
    private readonly hub: FleetHubPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: AttachLocalFolderInput): Promise<Source> {
    const localHostId = this.machineConfig.get().id;
    const hostId = input.hostId?.trim() || localHostId;
    const operationId = input.operationId ?? randomUUID();
    await this.locks.acquire({
      orgId: input.orgId,
      hostId,
      operationId,
      kind: 'attach',
      now: new Date().toISOString(),
    });
    let releaseLock = true;
    try {
      const existing = await this.materializations.findByOperationId(
        input.orgId,
        hostId,
        operationId,
      );
      if (existing) {
        return await existingLocalResult({
          sources: this.sources,
          sourceView: this.sourceView,
          orgId: input.orgId,
          hostId,
          localHostId,
          existing,
        });
      }
      const isLocal = hostId === localHostId;
      const attested = !isLocal && (await this.callerIsTargetHost(input, hostId));
      const absolutePath = await this.resolveDestination(input, hostId, isLocal, attested);
      const pathKey = sourcePathKey(absolutePath);
      await this.pathRegistry.assertAvailable(input.orgId, hostId, absolutePath);
      await this.assertOwnerAvailable(input.orgId, hostId, absolutePath, pathKey);
      const probe = isLocal ? await probeLocalGit(this.git, this.driver, absolutePath) : null;
      const now = new Date().toISOString();
      const id = randomUUID();
      const name = input.name?.trim() || basename(absolutePath) || 'Folder';
      const record: SourceRecord = {
        id,
        orgId: input.orgId,
        name,
        description: null,
        distribution: { kind: 'host-bound', hostId },
        uiVisibility: input.uiVisibility ?? 'org',
        managed: false,
        vcs: probe?.vcs ?? null,
        availability: { hostIds: [] },
        lspJson: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.pathOwners.claim(pathKey, input.orgId, id, hostId);
      try {
        if (isLocal) {
          await this.writeLocal({
            orgId: input.orgId,
            hostId,
            record,
            absolutePath,
            pathKey,
            operationId,
            probe,
            now,
          });
        } else {
          await this.writeRemote({
            orgId: input.orgId,
            hostId,
            record,
            absolutePath,
            pathKey,
            operationId,
            now,
          });
          releaseLock = false;
        }
      } catch (err) {
        await this.pathOwners.release(pathKey, hostId).catch(() => undefined);
        throw err;
      }
      this.registryEvents.emit({ orgId: input.orgId, sourceId: id });
      return this.sourceView.toPublicSource(record, undefined, {
        path: absolutePath,
        pathKind: isLocal ? 'local' : 'remote',
      });
    } finally {
      if (releaseLock) {
        await this.locks.release(input.orgId, hostId, operationId).catch(() => undefined);
      }
    }
  }

  private async resolveDestination(
    input: AttachLocalFolderInput,
    hostId: string,
    isLocal: boolean,
    attested: boolean,
  ): Promise<string> {
    if (!isLocal && attested) {
      return resolveAttestedRemotePath(input.absolutePath);
    }
    return await this.destinations.validate({
      orgId: input.orgId,
      hostId,
      path: input.absolutePath,
      mustExist: true,
    });
  }

  private async assertOwnerAvailable(
    orgId: string,
    hostId: string,
    path: string,
    pathKey: string,
  ): Promise<void> {
    const owner = await this.pathOwners.findOwner(pathKey, hostId);
    if (!owner) {
      return;
    }
    if (owner.orgId !== orgId) {
      throw new SourcePathOwnedByOtherOrgException(path, owner.orgId);
    }
    if (await this.sources.findById(orgId, owner.sourceId)) {
      throw new SourcePathTakenException(path);
    }
  }

  private async writeLocal(params: {
    orgId: string;
    hostId: string;
    record: InsertSourceInput;
    absolutePath: string;
    pathKey: string;
    operationId: string;
    probe: LocalGitProbe | null;
    now: string;
  }): Promise<void> {
    const { orgId, hostId, record, absolutePath, pathKey, operationId, probe, now } = params;
    await this.transactions.runInTransaction(orgId, async () => {
      await this.sources.insert(record);
      await this.materializations.upsert({
        orgId,
        sourceId: record.id,
        hostId,
        origin: 'attached',
        localPath: absolutePath,
        pathKey,
        layoutVersion: 2,
        operationId,
        state: 'ready',
        revision: 1,
        updatedAt: now,
      });
      await this.materializations.upsertProjection({
        orgId,
        sourceId: record.id,
        hostId,
        state: 'ready',
        localPath: absolutePath,
        pathKey,
        layoutVersion: 2,
        operationId,
        revision: 1,
        lastConfirmedAt: now,
        lastErrorCode: null,
        lastConflictPaths: [],
        refreshRequired: false,
      });
      if (probe?.branch && probe.baseCommit) {
        await this.worktrees.upsert({
          id: randomUUID(),
          orgId,
          sourceId: record.id,
          hostId,
          branch: probe.branch,
          baseCommit: probe.baseCommit,
          path: absolutePath,
          pathKey,
          isPrimary: true,
          layoutVersion: 2,
          state: 'ready',
          activeRunId: null,
          operationId,
          issueId: null,
          lastErrorCode: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    });
  }

  private async writeRemote(params: {
    orgId: string;
    hostId: string;
    record: InsertSourceInput;
    absolutePath: string;
    pathKey: string;
    operationId: string;
    now: string;
  }): Promise<void> {
    const { orgId, hostId, record, absolutePath, pathKey, operationId, now } = params;
    await this.transactions.runInTransaction(orgId, async () => {
      await this.sources.insert(record);
      await this.materializations.upsert({
        orgId,
        sourceId: record.id,
        hostId,
        origin: 'attached',
        localPath: absolutePath,
        pathKey,
        layoutVersion: 2,
        operationId,
        state: 'materializing',
        revision: 1,
        updatedAt: now,
      });
      await this.materializations.upsertProjection({
        orgId,
        sourceId: record.id,
        hostId,
        state: 'materializing',
        localPath: absolutePath,
        pathKey,
        layoutVersion: 2,
        operationId,
        revision: 1,
        lastConfirmedAt: now,
        lastErrorCode: null,
        lastConflictPaths: [],
        refreshRequired: false,
      });
    });
    if (!this.hub.hasPeer(hostId)) {
      throw new HostOfflineException(hostId);
    }
    const command: WorkerCommand = {
      type: 'SOURCE_ATTACH',
      operationId,
      sourceId: record.id,
      localPath: absolutePath,
      pathKey,
      layoutVersion: 2,
      branch: null,
      baseCommit: null,
      revision: 1,
    };
    await this.commands.enqueue(orgId, hostId, command);
    await this.hub.routeCommand(hostId, command);
  }

  private async callerIsTargetHost(
    input: AttachLocalFolderInput,
    hostId: string,
  ): Promise<boolean> {
    const token = input.callerBearerToken?.trim();
    if (!token) {
      return false;
    }
    const row = await this.nodes.findByTokenHash(input.orgId, hashNodeToken(token));
    if (!row) {
      return false;
    }
    const principal: NodePrincipal = { kind: 'node', nodeId: row.id, orgId: input.orgId };
    if (!authorize(principal, 'source.materialize')) {
      throw new ForbiddenException('source.materialize action is required for nodes');
    }
    return row.id === hostId;
  }
}
