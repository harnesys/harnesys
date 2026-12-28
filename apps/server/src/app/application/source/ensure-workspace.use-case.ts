import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { SourceAlreadyExistsException } from '../../domain/source/source.error.ts';
import {
  type MaterializationProjectionRecord,
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

const WORKSPACE_NAME = 'Workspace';

@Injectable()
export class EnsureWorkspaceUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly transactions: OrgTransactionPort,
    private readonly locks: SourcePathLockPort,
    private readonly pathOwners: SourcePathOwnerPort,
  ) {}

  async execute(orgId: string): Promise<boolean> {
    const hostId = this.machineConfig.get().id;
    const operationId = randomUUID();
    await this.locks.acquire({
      orgId,
      hostId,
      operationId,
      kind: 'provision',
      now: new Date().toISOString(),
    });
    try {
      return await this.ensure(orgId, hostId, operationId);
    } finally {
      await this.locks.release(orgId, hostId, operationId);
    }
  }

  private async ensure(orgId: string, hostId: string, operationId: string): Promise<boolean> {
    const existing = await this.sources.findDefaultSource(orgId);
    if (existing) {
      await this.healExisting(orgId, hostId, existing.id, operationId);
      return true;
    }
    const localPath = this.layout.ensureOrgWorkspaceSource(orgId);
    chmodSync(localPath, 0o700);
    const now = new Date().toISOString();
    const id = randomUUID();
    const pathKey = sourcePathKey(localPath);
    await this.pathOwners.claim(pathKey, orgId, id, hostId);
    try {
      await this.transactions.runInTransaction(orgId, async () => {
        await this.sources.insert({
          id,
          orgId,
          name: WORKSPACE_NAME,
          distribution: { kind: 'host-bound', hostId },
          uiVisibility: 'org',
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        });
        await this.materializations.upsert({
          orgId,
          sourceId: id,
          hostId,
          origin: 'managed',
          localPath,
          pathKey,
          layoutVersion: 2,
          operationId,
          state: 'ready',
          revision: 1,
          updatedAt: now,
        });
        await this.materializations.upsertProjection({
          orgId,
          sourceId: id,
          hostId,
          state: 'ready',
          localPath,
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
      return true;
    } catch (error) {
      if (error instanceof SourceAlreadyExistsException) {
        const winner = await this.sources.findDefaultSource(orgId);
        if (winner) {
          await this.pathOwners.claim(pathKey, orgId, winner.id, hostId);
          return true;
        }
      }
      await this.pathOwners.release(pathKey, hostId).catch(() => undefined);
      throw error;
    }
  }

  private async healExisting(
    orgId: string,
    hostId: string,
    sourceId: string,
    operationId: string,
  ): Promise<void> {
    const claimPathKey = await this.transactions.runInTransaction(orgId, async () => {
      const materialization = await this.materializations.find(orgId, sourceId, hostId);
      const projection = await this.materializations.findProjection(orgId, sourceId, hostId);
      if (skipHeal(materialization, projection)) {
        return null;
      }
      const workspacePath = this.layout.orgWorkspaceSourcePath(orgId);
      if (materialization !== null && materialization.localPath !== workspacePath) {
        return null;
      }
      const localPath = materialization?.localPath ?? projection?.localPath ?? workspacePath;
      mkdirSync(localPath, { recursive: true, mode: 0o700 });
      chmodSync(localPath, 0o700);
      const now = new Date().toISOString();
      const pathKey = sourcePathKey(localPath);
      if (materialization?.state !== 'ready') {
        await this.upsertReadyMaterialization({
          orgId,
          hostId,
          sourceId,
          localPath,
          pathKey,
          operationId,
          materialization,
          now,
        });
      }
      if (projection?.state === 'ready' && (projection.layoutVersion ?? 1) >= 2) {
        return pathKey;
      }
      await this.upsertReadyProjection({
        orgId,
        hostId,
        sourceId,
        localPath,
        pathKey,
        operationId,
        materialization,
        projection,
        now,
      });
      return pathKey;
    });
    if (claimPathKey !== null) {
      await this.pathOwners.claim(claimPathKey, orgId, sourceId, hostId);
    }
  }

  private async upsertReadyMaterialization(input: {
    orgId: string;
    hostId: string;
    sourceId: string;
    localPath: string;
    pathKey: string;
    operationId: string;
    materialization: MaterializationRecord | null;
    now: string;
  }): Promise<void> {
    await this.materializations.upsert({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      origin: 'managed',
      localPath: input.localPath,
      pathKey: input.pathKey,
      layoutVersion: 2,
      operationId: input.materialization?.operationId ?? input.operationId,
      state: 'ready',
      revision: (input.materialization?.revision ?? 0) + 1,
      updatedAt: input.now,
    });
  }

  private async upsertReadyProjection(input: {
    orgId: string;
    hostId: string;
    sourceId: string;
    localPath: string;
    pathKey: string;
    operationId: string;
    materialization: MaterializationRecord | null;
    projection: MaterializationProjectionRecord | null;
    now: string;
  }): Promise<void> {
    await this.materializations.upsertProjection({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      state: 'ready',
      localPath: input.localPath,
      pathKey: input.pathKey,
      layoutVersion: 2,
      operationId:
        input.projection?.operationId ?? input.materialization?.operationId ?? input.operationId,
      revision: Math.max(input.materialization?.revision ?? 0, input.projection?.revision ?? 0),
      lastConfirmedAt: input.materialization?.updatedAt ?? input.now,
      lastErrorCode: null,
      lastConflictPaths: input.materialization?.lastConflictPaths ?? [],
      refreshRequired: false,
    });
  }
}

function skipHeal(
  materialization: MaterializationRecord | null,
  projection: MaterializationProjectionRecord | null,
): boolean {
  if (materialization && materialization.layoutVersion < 2) {
    return true;
  }
  return !materialization && projection !== null && (projection.layoutVersion ?? 1) < 2;
}
