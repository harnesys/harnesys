import { randomUUID } from 'node:crypto';
import { Configuration, Injectable } from '@harnesys/brix';
import type { PrepareGitSourceResponse } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { vaultStorageKey } from '../../domain/secret/vault-keys.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceDriverMismatchException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  SourcePathInvalidException,
  SourcePrimaryWorktreeMissingException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import {
  type MaterializationProjectionRecord,
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { SourceOperationGrantPort } from '../../domain/source/source-operation-grant.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs, sourceHostAvailability } from '../../domain/source/vcs-capability.ts';
import { ensureGitCredentialKey, gitCredentialUrl } from './git-credential-url.ts';
import { materializeGitSourceOnHost } from './materialize-git-source.ts';
import { dispatchRemotePrepare, resolvePrepareTarget } from './prepare-git-source.dispatch.ts';

export interface PrepareGitSourceInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  destinationPath?: string;
  operationId?: string;
}

export type PrepareGitSourceResult = PrepareGitSourceResponse;

@Injectable()
export class PrepareGitSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly grants: SourceOperationGrantPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly nodes: NodeRepository,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly secrets: SecretStorePort,
    private readonly locks: SourcePathLockPort,
    private readonly destinations: SourceDestinationPort,
    private readonly pathRegistry: SourcePathRegistryPort,
    @Configuration() private readonly config: AppConfig & { server?: { port?: number } },
  ) {}

  async execute(input: PrepareGitSourceInput): Promise<PrepareGitSourceResult> {
    const row = await this.loadSource(input);
    const existing = await this.materializations.find(input.orgId, input.sourceId, input.hostId);
    const projection = await this.materializations.findProjection(
      input.orgId,
      input.sourceId,
      input.hostId,
    );
    if (unsupportedLayout(existing, projection)) {
      throw new LegacyLayoutUnsupportedException(input.sourceId);
    }
    const operationId = resolveOperationId(existing, projection, input.operationId);
    if (existing?.state === 'ready' || projection?.state === 'ready') {
      return await this.resolveReady(
        input,
        existing?.localPath ?? projection?.localPath ?? null,
        operationId,
      );
    }
    const target = await resolvePrepareTarget({
      destinations: this.destinations,
      input,
      row,
      existing,
      projection,
    });
    const localHostId = this.machineConfig.get().id;
    await this.locks.acquire({
      orgId: input.orgId,
      hostId: input.hostId,
      operationId,
      kind: 'materialize',
      now: new Date().toISOString(),
    });
    let releaseLock = true;
    try {
      const validated =
        existing?.state === 'materializing'
          ? target
          : await this.destinations.validate({
              orgId: input.orgId,
              hostId: input.hostId,
              path: target,
            });
      const pathKey = sourcePathKey(validated);
      await this.pathRegistry.assertAvailable(input.orgId, input.hostId, validated, {
        allowEqualSourceId: input.sourceId,
      });
      const nextRevision = Math.max(existing?.revision ?? 0, projection?.revision ?? 0) + 1;
      const now = new Date().toISOString();
      await this.materializations.upsertProjection({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        state: 'materializing',
        localPath: validated,
        pathKey,
        layoutVersion: 2,
        operationId,
        revision: nextRevision,
        lastConfirmedAt: now,
        lastErrorCode: null,
        lastConflictPaths: [],
        refreshRequired: false,
      });
      this.materializationEvents.emit({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
      });
      if (input.hostId === localHostId) {
        return await this.materializeLocal(row, input, validated, operationId, nextRevision);
      }
      const result = await dispatchRemotePrepare({
        row,
        input,
        target: validated,
        operationId,
        nextRevision,
        grants: this.grants,
        revisions: this.revisions,
        commands: this.commands,
        hub: this.hub,
      });
      releaseLock = false;
      return result;
    } finally {
      if (releaseLock) {
        await this.locks.release(input.orgId, input.hostId, operationId).catch(() => undefined);
      }
    }
  }

  private async loadSource(input: PrepareGitSourceInput): Promise<SourceRecord> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(row)) {
      throw new SourceDriverMismatchException(input.sourceId, 'git', 'no-vcs');
    }
    const availability = sourceHostAvailability(row, input.hostId);
    if (!availability.allowed) {
      throw new SourceDriverMismatchException(input.sourceId, 'host', availability.reason);
    }
    if (!(await this.nodes.findById(input.orgId, input.hostId))) {
      throw new SourcePathInvalidException(`unknown host: ${input.hostId}`);
    }
    return row;
  }

  private async resolveReady(
    input: PrepareGitSourceInput,
    localPath: string | null,
    operationId: string,
  ): Promise<PrepareGitSourceResult> {
    if (localPath === null) {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    const primary = await this.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
    if (primary) {
      return {
        sourceId: input.sourceId,
        hostId: input.hostId,
        operationId,
        state: 'ready',
        worktreeId: primary.id,
        path: localPath,
      };
    }
    if (input.hostId === this.machineConfig.get().id && localPath) {
      const observation = await this.driver.observeWorktree(localPath).catch(() => null);
      if (observation?.branch && observation.head) {
        const now = new Date().toISOString();
        const byOperation = await this.worktrees.findByOperationId(input.orgId, operationId);
        const created = await this.worktrees.upsert({
          id: byOperation?.id ?? randomUUID(),
          orgId: input.orgId,
          sourceId: input.sourceId,
          hostId: input.hostId,
          branch: observation.branch,
          baseCommit: observation.head,
          path: localPath,
          pathKey: sourcePathKey(localPath),
          isPrimary: true,
          layoutVersion: 2,
          state: 'ready',
          activeRunId: null,
          operationId,
          issueId: null,
          lastErrorCode: null,
          createdAt: byOperation?.createdAt ?? now,
          updatedAt: now,
        });
        return {
          sourceId: input.sourceId,
          hostId: input.hostId,
          operationId,
          state: 'ready',
          worktreeId: created.id,
          path: localPath,
        };
      }
    }
    throw new SourcePrimaryWorktreeMissingException(input.sourceId, input.hostId);
  }

  private async materializeLocal(
    row: SourceRecord,
    input: PrepareGitSourceInput,
    target: string,
    operationId: string,
    revision: number,
  ): Promise<PrepareGitSourceResult> {
    const result = await materializeGitSourceOnHost({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      sourcePath: target,
      url: row.vcs?.remoteUrl ?? '',
      branch: row.vcs?.defaultBranch ?? undefined,
      operationId,
      driver: this.driver,
      materializations: this.materializations,
      worktrees: this.worktrees,
      resolveCredential: async (credRef) => {
        const direct = await this.secrets.get(input.orgId, credRef);
        if (direct !== null) {
          return direct;
        }
        return this.secrets.get(input.orgId, vaultStorageKey('secret', credRef));
      },
      credRef: row.vcs?.credRef ?? undefined,
      accountId: row.vcs?.accountId ?? undefined,
      credentialUrl: await this.gitCredentialUrl(input.orgId, row),
    });
    await this.materializations.upsertProjection({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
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
    this.materializationEvents.emit({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
    });
    return {
      sourceId: input.sourceId,
      hostId: input.hostId,
      operationId,
      state: result.state,
      worktreeId: result.worktreeId,
      path: result.path ?? target,
    };
  }

  private async gitCredentialUrl(orgId: string, row: SourceRecord): Promise<string | undefined> {
    const vcs = row.vcs;
    if (!vcs?.accountId) {
      return undefined;
    }
    const key = ensureGitCredentialKey(vcs.credentialKey);
    if (key !== vcs.credentialKey) {
      await this.sources.updateVcs(orgId, row.id, { ...vcs, credentialKey: key });
    }
    return gitCredentialUrl(this.config, orgId, row.id, key);
  }
}

function unsupportedLayout(
  existing: MaterializationRecord | null,
  projection: MaterializationProjectionRecord | null,
): boolean {
  if (existing) {
    return existing.layoutVersion < 2;
  }
  return projection !== null && (projection.layoutVersion ?? 1) < 2;
}

function resolveOperationId(
  existing: MaterializationRecord | null,
  projection: MaterializationProjectionRecord | null,
  requested: string | undefined,
): string {
  const sameHostOperationId = existing?.operationId ?? projection?.operationId ?? null;
  if (sameHostOperationId !== null) {
    return sameHostOperationId;
  }
  if (existing || projection) {
    return requested ?? randomUUID();
  }
  return randomUUID();
}
