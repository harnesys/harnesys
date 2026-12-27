import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { Source, SourceDistribution, UiVisibility } from '@harnesys/contracts';
import { AddonException } from '../../../domain/addons/errors.ts';
import { AddonCloudBackendPort } from '../../../domain/addons/ports/addon-cloud-backend.port.ts';
import type { AddonSourceKindView } from '../../../domain/addons/ports/addon-source-kinds.port.ts';
import { AddonSourceKindsPort } from '../../../domain/addons/ports/addon-source-kinds.port.ts';
import { BindingRepositoryPort } from '../../../domain/addons/ports/binding-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { SourcePathLockPort } from '../../../domain/source/path-lock.ts';
import {
  SourcePathInvalidException,
  SourcePathTakenException,
} from '../../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../../domain/source/source-destination.port.ts';
import { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import { safeFolderName, sourcePathKey } from '../../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../../domain/source/source-path-registry.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { AttachGitUseCase } from '../../source/attach-git.use-case.ts';
import { SourceViewMapper } from '../../source/source-view.mapper.ts';
import { AddonCloudMaterializer } from './addon-cloud.materializer.ts';
import {
  assertAddonPathAvailable,
  isUniqueSourcePathViolation,
  resolveAddonAccount,
} from './addon-source.helpers.ts';

interface CloudTarget {
  path: string;
  pathKey: string;
  name: string;
  distribution: SourceDistribution;
}

export interface AttachAddonSourceRequest {
  orgId: string;
  addonId: string;
  sourceKindId: string;
  folderId: string;
  name?: string;
  accountId?: string;
  destinationPath?: string;
  operationId?: string;
  hostId?: string;
  uiVisibility?: UiVisibility;
}

@Injectable()
export class AttachAddonSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly kinds: AddonSourceKindsPort,
    private readonly bindings: BindingRepositoryPort,
    private readonly machine: MachineConfigPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly transactions: OrgTransactionPort,
    private readonly locks: SourcePathLockPort,
    private readonly destinations: SourceDestinationPort,
    private readonly pathRegistry: SourcePathRegistryPort,
    private readonly pathOwners: SourcePathOwnerPort,
    private readonly materializer: AddonCloudMaterializer,
    private readonly backends: AddonCloudBackendPort,
    private readonly attachGit: AttachGitUseCase,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(request: AttachAddonSourceRequest): Promise<Source> {
    if (request.uiVisibility === 'host') {
      throw new AddonException(
        'invalid_params',
        400,
        'Add-on sources are visible to the organization. Host visibility requires a host-bound source.',
      );
    }
    const row = await this.orgAddons.find(request.orgId, request.addonId);
    if (!row?.enabled) {
      throw new AddonException('unavailable', 409, `add-on ${request.addonId} is not enabled`);
    }
    const kind = this.kinds.find(request.orgId, request.addonId, request.sourceKindId);
    if (!kind) {
      throw new AddonException(
        'not_found',
        404,
        `add-on ${request.addonId} declares no source kind '${request.sourceKindId}'`,
      );
    }
    const accountId = await resolveAddonAccount({
      bindings: this.bindings,
      orgId: request.orgId,
      addonId: request.addonId,
      connection: kind.connection,
      accountId: request.accountId,
    });
    if (kind.mount === 'git') {
      return this.attachGitSource(request, kind, accountId);
    }
    return this.attachCloudSource(request, kind, accountId);
  }

  private async attachCloudSource(
    request: AttachAddonSourceRequest,
    kind: AddonSourceKindView,
    accountId: string | undefined,
  ): Promise<Source> {
    const localHostId = this.machine.get().id;
    assertLocalHost(request.hostId, localHostId);
    const operationId = request.operationId ?? randomUUID();
    await this.locks.acquire({
      orgId: request.orgId,
      hostId: localHostId,
      operationId,
      kind: 'attach',
      now: new Date().toISOString(),
    });
    let claimedPathKey: string | null = null;
    try {
      const existing = await this.existingCloudSource(request, localHostId, operationId);
      if (existing !== null) {
        return existing;
      }
      const target = await this.resolveCloudTarget(request, kind, localHostId, accountId);
      const sourceId = randomUUID();
      const now = new Date().toISOString();
      await this.pathOwners.claim(target.pathKey, request.orgId, sourceId, localHostId);
      claimedPathKey = target.pathKey;
      const revision = 1;
      await this.transactions.runInTransaction(request.orgId, async () => {
        await this.sources.insert({
          id: sourceId,
          orgId: request.orgId,
          name: target.name,
          distribution: target.distribution,
          uiVisibility: request.uiVisibility ?? 'org',
          isDefault: false,
          createdAt: now,
          updatedAt: now,
        });
        await this.materializations.upsert({
          orgId: request.orgId,
          sourceId,
          hostId: localHostId,
          origin: 'managed',
          localPath: target.path,
          pathKey: target.pathKey,
          layoutVersion: 2,
          operationId,
          state: 'materializing',
          revision,
          updatedAt: now,
        });
        await this.materializations.upsertProjection({
          orgId: request.orgId,
          sourceId,
          hostId: localHostId,
          state: 'materializing',
          localPath: target.path,
          pathKey: target.pathKey,
          layoutVersion: 2,
          operationId,
          revision,
          lastConfirmedAt: now,
          lastErrorCode: null,
          lastConflictPaths: [],
          refreshRequired: false,
        });
      });
      const record = await this.sources.findById(request.orgId, sourceId);
      if (!record) {
        throw new AddonException('internal', 500, `source ${sourceId} was not persisted`);
      }
      await this.materializer.materialize(record, localHostId, {
        targetPath: target.path,
        operationId,
        locks: this.locks,
      });
      return this.sourceView.toPublicSource(record, undefined, {
        path: target.path,
        pathKind: 'local',
      });
    } catch (err) {
      if (claimedPathKey) {
        await this.pathOwners.release(claimedPathKey, localHostId).catch(() => undefined);
      }
      if (isUniqueSourcePathViolation(err)) {
        throw new SourcePathTakenException(
          request.destinationPath ?? request.name ?? request.folderId,
        );
      }
      throw err;
    } finally {
      await this.locks.release(request.orgId, localHostId, operationId).catch(() => undefined);
    }
  }

  private async existingCloudSource(
    request: AttachAddonSourceRequest,
    localHostId: string,
    operationId: string,
  ): Promise<Source | null> {
    const existing = await this.materializations.findByOperationId(
      request.orgId,
      localHostId,
      operationId,
    );
    if (!existing) {
      return null;
    }
    const record = await this.sources.findById(request.orgId, existing.sourceId);
    if (!record) {
      throw new SourcePathInvalidException(existing.sourceId);
    }
    return this.sourceView.toPublicSource(
      record,
      undefined,
      existing.localPath ? { path: existing.localPath, pathKind: 'local' } : null,
    );
  }

  private async resolveCloudTarget(
    request: AttachAddonSourceRequest,
    kind: AddonSourceKindView,
    localHostId: string,
    accountId: string | undefined,
  ): Promise<CloudTarget> {
    const remoteFolderId = request.folderId.trim() || 'root';
    const name = request.name?.trim() || kind.title;
    const requested =
      request.destinationPath?.trim() ||
      (await this.destinations.defaultPath({
        orgId: request.orgId,
        hostId: localHostId,
        folderName: safeFolderName(name),
      }));
    const path = await this.destinations.validate({
      orgId: request.orgId,
      hostId: localHostId,
      path: requested,
    });
    const pathKey = sourcePathKey(path);
    await this.pathRegistry.assertAvailable(request.orgId, localHostId, path);
    await assertAddonPathAvailable({
      owners: this.pathOwners,
      sources: this.sources,
      orgId: request.orgId,
      hostId: localHostId,
      path,
      pathKey,
    });
    return {
      path,
      pathKey,
      name,
      distribution: {
        kind: 'addon-cloud',
        addonId: request.addonId,
        sourceKindId: request.sourceKindId,
        ...(accountId === undefined ? {} : { accountId }),
        remoteFolderId,
      },
    };
  }

  private async attachGitSource(
    request: AttachAddonSourceRequest,
    kind: AddonSourceKindView,
    accountId: string | undefined,
  ): Promise<Source> {
    if (accountId === undefined) {
      throw new AddonException(
        'conflict',
        409,
        `source kind '${kind.id}' needs an account bound to its connection`,
      );
    }
    const backend = this.backends.create({
      orgId: request.orgId,
      addonId: request.addonId,
      sourceKindId: kind.id,
      accountId,
    });
    const entry = await backend.getMetadata(request.folderId.trim());
    const url = entry.url;
    if (url === undefined || !isHttpsUrl(url)) {
      throw new AddonException(
        'invalid_params',
        400,
        `entry '${request.folderId}' does not resolve to an HTTPS clone URL`,
      );
    }
    return this.attachGit.execute({
      orgId: request.orgId,
      url,
      name: request.name?.trim() || entry.name,
      hostId: request.hostId?.trim() || this.machine.get().id,
      accountId,
      destinationPath: request.destinationPath,
      operationId: request.operationId,
      uiVisibility: request.uiVisibility ?? 'org',
    });
  }
}

function assertLocalHost(requestedHostId: string | undefined, localHostId: string): void {
  const trimmed = requestedHostId?.trim();
  if (trimmed !== undefined && trimmed !== localHostId) {
    throw new AddonException(
      'unsupported',
      409,
      'add-on cloud sources materialize on the host that runs the add-on',
    );
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
