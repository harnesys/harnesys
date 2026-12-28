import { randomUUID } from 'node:crypto';
import { Configuration, Injectable } from '@harnesys/brix';
import type { Source, SourceVcs, UiVisibility } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { vaultStorageKey } from '../../domain/secret/vault-keys.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  SourcePathInvalidException,
  SourcePathTakenException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceOperationGrantPort } from '../../domain/source/source-operation-grant.port.ts';
import { safeFolderName, sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import {
  type InsertSourceInput,
  type SourceRecord,
  SourceRegistryPort,
} from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import {
  assertOwnerAvailable,
  existingAttachResult,
  guessNameFromUrl,
  isUniqueViolation,
  resolveAttachTarget,
  resolveVcs,
} from './attach-git.helpers.ts';
import { insertAttachRows } from './attach-git.persist.ts';
import { ensureGitCredentialKey, gitCredentialUrl } from './git-credential-url.ts';
import { materializeGitSourceOnHost } from './materialize-git-source.ts';
import { SOURCE_OPERATION_GRANT_TTL_MS } from './source-credentials.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface AttachGitInput {
  orgId: string;
  url?: string;
  name?: string;
  hostId?: string;
  uiVisibility?: UiVisibility;
  branch?: string;
  credRef?: string;
  accountId?: string;
  repo?: string;
  destinationPath?: string;
  operationId?: string;
}

@Injectable()
export class AttachGitUseCase {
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
    private readonly grants: SourceOperationGrantPort,
    private readonly driver: SourceDriverPort,
    private readonly nodes: NodeRepository,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly secrets: SecretStorePort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly sourceView: SourceViewMapper,
    @Configuration() private readonly config: AppConfig & { server?: { port?: number } },
  ) {}

  async execute(input: AttachGitInput): Promise<Source> {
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
    let claimedPathKey: string | null = null;
    try {
      const existing = await existingAttachResult({
        materializations: this.materializations,
        sources: this.sources,
        sourceView: this.sourceView,
        orgId: input.orgId,
        hostId,
        localHostId,
        operationId,
      });
      if (existing !== null) {
        return existing;
      }
      const prepared = await this.prepareTarget(input, hostId);
      const now = new Date().toISOString();
      const sourceId = randomUUID();
      const record: SourceRecord = {
        id: sourceId,
        orgId: input.orgId,
        name: prepared.name,
        description: null,
        distribution: { kind: 'host-bound', hostId },
        uiVisibility: input.uiVisibility ?? 'org',
        isDefault: false,
        vcs: prepared.vcs,
        availability: { hostIds: [] },
        lspJson: null,
        fingerprintJson: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.pathOwners.claim(prepared.pathKey, input.orgId, sourceId, hostId);
      claimedPathKey = prepared.pathKey;
      const revision = 1;
      await insertAttachRows({
        sources: this.sources,
        materializations: this.materializations,
        transactions: this.transactions,
        record,
        hostId,
        target: prepared.target,
        pathKey: prepared.pathKey,
        operationId,
        now,
      });
      this.registryEvents.emit({ orgId: input.orgId, sourceId });
      const keepLock = await this.startMaterialization({
        input,
        record,
        hostId,
        localHostId,
        target: prepared.target,
        operationId,
        revision,
      });
      releaseLock = keepLock;
      return this.sourceView.toPublicSource(record, undefined, {
        path: prepared.target,
        pathKind: hostId === localHostId ? 'local' : 'remote',
      });
    } catch (err) {
      if (claimedPathKey) {
        await this.pathOwners.release(claimedPathKey, hostId).catch(() => undefined);
      }
      if (isUniqueViolation(err)) {
        throw new SourcePathTakenException(input.destinationPath ?? input.name ?? 'source path');
      }
      throw err;
    } finally {
      if (releaseLock) {
        await this.locks.release(input.orgId, hostId, operationId).catch(() => undefined);
      }
    }
  }

  private async prepareTarget(
    input: AttachGitInput,
    hostId: string,
  ): Promise<{ vcs: SourceVcs; name: string; target: string; pathKey: string }> {
    const vcs = resolveVcs(input);
    const name = input.name?.trim() || guessNameFromUrl(vcs.remoteUrl) || 'Git';
    const folderName = safeFolderName(name);
    const requested =
      input.destinationPath?.trim() ||
      (await this.destinations.defaultPath({ orgId: input.orgId, hostId, folderName }));
    const target = await resolveAttachTarget({
      destinations: this.destinations,
      pathRegistry: this.pathRegistry,
      orgId: input.orgId,
      hostId,
      requested,
    });
    const pathKey = sourcePathKey(target);
    await assertOwnerAvailable({
      pathOwners: this.pathOwners,
      sources: this.sources,
      orgId: input.orgId,
      hostId,
      path: target,
      pathKey,
    });
    return { vcs, name, target, pathKey };
  }

  private async startMaterialization(params: {
    input: AttachGitInput;
    record: SourceRecord;
    hostId: string;
    localHostId: string;
    target: string;
    operationId: string;
    revision: number;
  }): Promise<boolean> {
    const { input, record, hostId, localHostId, target, operationId, revision } = params;
    if (hostId === localHostId) {
      await this.materializeLocal({ input, record, hostId, target, operationId, revision });
      return true;
    }
    await this.enqueueMaterialize({ input, record, hostId, target, operationId, revision });
    return false;
  }

  private async materializeLocal(params: {
    input: AttachGitInput;
    record: InsertSourceInput;
    hostId: string;
    target: string;
    operationId: string;
    revision: number;
  }): Promise<void> {
    const { input, record, hostId, target, operationId, revision } = params;
    const result = await materializeGitSourceOnHost({
      orgId: input.orgId,
      sourceId: record.id,
      hostId,
      sourcePath: target,
      url: record.vcs?.remoteUrl ?? '',
      branch: record.vcs?.defaultBranch ?? undefined,
      operationId,
      driver: this.driver,
      materializations: this.materializations,
      worktrees: this.worktrees,
      locks: this.locks,
      resolveCredential: async (credRef) => {
        const direct = await this.secrets.get(input.orgId, credRef);
        if (direct !== null) {
          return direct;
        }
        return this.secrets.get(input.orgId, vaultStorageKey('secret', credRef));
      },
      credRef: record.vcs?.credRef ?? undefined,
      accountId: record.vcs?.accountId ?? undefined,
      credentialUrl: await this.credentialUrl(input.orgId, record),
    });
    await this.materializations.upsertProjection({
      orgId: input.orgId,
      sourceId: record.id,
      hostId,
      state: result.state,
      localPath: result.path ?? target,
      pathKey: sourcePathKey(result.path ?? target),
      layoutVersion: 2,
      operationId,
      revision: Math.max(revision, result.revision),
      lastConfirmedAt: new Date().toISOString(),
      lastErrorCode: result.errorCode ?? null,
      lastConflictPaths: [],
      refreshRequired: false,
    });
  }

  private async enqueueMaterialize(params: {
    input: AttachGitInput;
    record: InsertSourceInput;
    hostId: string;
    target: string;
    operationId: string;
    revision: number;
  }): Promise<void> {
    const { input, record, hostId, target, operationId, revision } = params;
    const node = await this.nodes.findById(input.orgId, hostId);
    if (!node) {
      throw new SourcePathInvalidException(hostId);
    }
    if (!this.hub.hasPeer(input.orgId, hostId)) {
      throw new HostOfflineException(hostId);
    }
    if (record.vcs?.credRef) {
      await this.grants.create({
        operationId,
        orgId: input.orgId,
        nodeId: hostId,
        sourceId: record.id,
        credRef: record.vcs.credRef,
        expiresAt: new Date(Date.now() + SOURCE_OPERATION_GRANT_TTL_MS).toISOString(),
      });
    }
    const sourceRevision = (await this.revisions.get(input.orgId)).revision;
    const command: WorkerCommand = {
      type: 'SOURCE_MATERIALIZE',
      operationId,
      sourceId: record.id,
      sourceRevision,
      projectionRevision: revision,
      sourcePath: target,
      destinationPath: target,
      ...(record.vcs?.defaultBranch ? { branch: record.vcs.defaultBranch } : {}),
      ...(record.vcs?.credRef ? { credential: record.vcs.credRef } : {}),
    };
    await this.commands.enqueue(input.orgId, hostId, command);
    await this.hub.routeCommand(input.orgId, hostId, command);
  }

  private async credentialUrl(
    orgId: string,
    record: InsertSourceInput,
  ): Promise<string | undefined> {
    const vcs = record.vcs;
    if (!vcs?.accountId) {
      return undefined;
    }
    const key = ensureGitCredentialKey(vcs.credentialKey);
    if (key !== vcs.credentialKey) {
      await this.sources.updateVcs(orgId, record.id, { ...vcs, credentialKey: key });
    }
    return gitCredentialUrl(this.config, orgId, record.id, key);
  }
}
