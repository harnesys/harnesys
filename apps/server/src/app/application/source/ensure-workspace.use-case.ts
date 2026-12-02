import { mkdirSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Injectable, Logger } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgWorkspacePathInvalidException } from '../../domain/org/org.error.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  SourceAlreadyExistsException,
  SourcePathInvalidException,
} from '../../domain/source/source.error.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

const WORKSPACE_NAME = 'Workspace';

export interface EnsureWorkspaceOptions {
  localPath?: string;
}

@Injectable()
export class EnsureWorkspaceUseCase {
  private readonly log: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly storage: DeploymentStoragePort,
    private readonly transactions: OrgTransactionPort,
    logger: Logger,
  ) {
    this.log = logger.child('ensure-workspace');
  }

  async execute(orgId: string, opts?: EnsureWorkspaceOptions): Promise<boolean> {
    if (!this.storage.sqliteAvailable()) {
      this.log.info(
        { orgId, storageMode: this.storage.mode() },
        'skipped default workspace: sources, workspaces and execution profiles still use the per-org SQLite database, which this deployment does not create; use STORAGE=sqlite for those domains or wait for their Postgres conversion',
      );
      return false;
    }
    try {
      return await this.transactions.runInTransaction(orgId, async () => {
        const existing = await this.sources.findManagedWorkspace(orgId);
        if (existing) {
          await this.healReadyProjection(orgId, existing.id);
          return true;
        }
        const localPath = this.resolveWorkspacePath(orgId, opts?.localPath);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const hostId = this.machineConfig.get().id;
        await this.sources.insert({
          id,
          orgId,
          name: WORKSPACE_NAME,
          distribution: { kind: 'host-bound', hostId },
          uiVisibility: 'org',
          managed: true,
          createdAt: now,
          updatedAt: now,
        });
        await this.materializations.upsert({
          orgId,
          sourceId: id,
          hostId,
          origin: 'managed',
          localPath,
          state: 'ready',
          revision: 1,
          updatedAt: now,
        });
        await this.materializations.upsertProjection({
          orgId,
          sourceId: id,
          hostId,
          state: 'ready',
          revision: 1,
          lastConfirmedAt: now,
          lastErrorCode: null,
          lastConflictPaths: [],
          refreshRequired: false,
        });
        return true;
      });
    } catch (error) {
      if (!(error instanceof SourceAlreadyExistsException)) {
        throw error;
      }
      const existing = await this.sources.findManagedWorkspace(orgId);
      if (!existing) {
        throw error;
      }
      return true;
    }
  }

  private resolveWorkspacePath(orgId: string, localPath?: string): string {
    try {
      if (localPath === undefined) {
        return this.layout.ensureOrgWorkspace(orgId);
      }
      const trimmed = localPath.trim();
      if (!isAbsolute(trimmed)) {
        throw new OrgWorkspacePathInvalidException(trimmed);
      }
      mkdirSync(trimmed, { recursive: true });
      return trimmed;
    } catch (error) {
      if (error instanceof OrgWorkspacePathInvalidException) {
        throw error;
      }
      const cause = error instanceof Error ? error.message : String(error);
      throw new SourcePathInvalidException(
        `failed to prepare workspace path${localPath ? ` ${localPath.trim()}` : ''}: ${cause}`,
      );
    }
  }

  private async healReadyProjection(orgId: string, sourceId: string): Promise<void> {
    const hostId = this.machineConfig.get().id;
    const local = await this.materializations.find(orgId, sourceId, hostId);
    if (local?.state !== 'ready') {
      return;
    }
    const projection = await this.materializations.findProjection(orgId, sourceId, hostId);
    if (projection?.state === 'ready') {
      return;
    }
    await this.materializations.upsertProjection({
      orgId,
      sourceId,
      hostId,
      state: 'ready',
      revision: Math.max(local.revision, projection?.revision ?? 0),
      lastConfirmedAt: local.updatedAt,
      lastErrorCode: null,
      lastConflictPaths: local.lastConflictPaths,
      refreshRequired: local.refreshRequired,
    });
  }
}
