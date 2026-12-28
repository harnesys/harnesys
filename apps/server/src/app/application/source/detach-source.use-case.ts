import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { Injectable, Logger } from '@harnesys/brix';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { SourceWriteLeasePort } from '../../domain/fleet/source-write-lease.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  DefaultSourceDetachForbiddenException,
  SourceDeleteConfirmationMismatchException,
  SourceNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceBackupSelectionPort } from '../../domain/source/source-backup-selection.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourceWatchGatePort } from '../../domain/source/source-watch-gate.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { assertNotProtected, collectHostPaths, type HostPaths } from './detach-source.helpers.ts';
import {
  assertAllLocked,
  assertDetachIdle,
  journalRemovalPaths,
  releaseContainers,
  releaseLocks,
  releasePathOwners,
  releaseWriteLease,
  removeRows,
  stopTerminals,
} from './detach-source.support.ts';
import { startPathLockHeartbeat } from './path-lock-heartbeat.ts';

export interface DetachSourceInput {
  orgId: string;
  sourceId: string;
  deleteFiles?: boolean;
  confirmedPaths?: string[];
}

@Injectable()
export class DetachSourceUseCase {
  private readonly log: Logger;

  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly knowledge: KnowledgeStorePort,
    private readonly indexer: KnowledgeIndexerPort,
    private readonly sourceWatch: SourceWatchGatePort,
    private readonly terminals: TerminalSessionsPort,
    private readonly containers: WorkspaceContainerPort,
    private readonly leases: SourceWriteLeasePort,
    private readonly executions: IssueExecutionPort,
    private readonly locks: SourcePathLockPort,
    private readonly pathOwners: SourcePathOwnerPort,
    private readonly backupSelection: SourceBackupSelectionPort,
    private readonly driver: SourceDriverPort,
    private readonly hub: FleetHubPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly registryEvents: SourceRegistryEventsPort,
    logger: Logger,
  ) {
    this.log = logger.child('detach-source');
  }

  async execute(input: DetachSourceInput): Promise<void> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (row.isDefault) {
      throw new DefaultSourceDetachForbiddenException(input.sourceId);
    }
    if (row.distribution.kind === 'ssh') {
      await this.sourceWatch.stopSource(input.orgId, input.sourceId);
      await removeRows({
        worktrees: this.worktrees,
        materializations: this.materializations,
        sources: this.sources,
        orgId: input.orgId,
        sourceId: input.sourceId,
      });
      this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
      return;
    }
    const locals = await this.materializations.listForSource(input.orgId, input.sourceId);
    const projections = await this.materializations.listProjectionsForSource(
      input.orgId,
      input.sourceId,
    );
    const worktreeRows = await this.worktrees.listForSource(input.orgId, input.sourceId);
    await assertDetachIdle({
      executions: this.executions,
      orgId: input.orgId,
      name: row.name,
      locals,
      worktreeRows,
    });
    const distributionHostId =
      row.distribution.kind === 'host-bound' ? row.distribution.hostId : null;
    const hostPaths = collectHostPaths(locals, projections, worktreeRows, distributionHostId);
    const localHostId = this.machineConfig.get().id;
    const hosts = [...hostPaths.keys()].sort();
    const operationIds = new Map<string, string>();
    const acquired: string[] = [];
    try {
      await this.acquireLocks(input, hosts, operationIds, acquired);
      const current = await this.reloadPaths(input.orgId, input.sourceId, distributionHostId);
      await assertAllLocked({ paths: current.paths, acquired, name: row.name });
      const allPaths = [...new Set([...current.paths.values()].flatMap((entry) => entry.paths))];
      await this.applyFilePolicy({
        input,
        hostPaths: current.paths,
        worktreeRows: current.worktrees,
        allPaths,
        operationIds,
        localHostId,
      });
      stopTerminals(this.terminals, input.orgId, allPaths);
      await releaseContainers({
        containers: this.containers,
        logger: this.log,
        orgId: input.orgId,
        sourceId: input.sourceId,
        hosts,
        worktrees: current.worktrees,
      });
      await this.sourceWatch.stopSource(input.orgId, input.sourceId);
      await this.indexer.cancel(input.orgId, input.sourceId).catch(() => undefined);
      await this.knowledge.deleteForSource(input.orgId, input.sourceId);
      await this.backupSelection.removeForSource(input.orgId, input.sourceId);
      await releaseWriteLease(this.leases, input.orgId, input.sourceId);
      await removeRows({
        worktrees: this.worktrees,
        materializations: this.materializations,
        sources: this.sources,
        orgId: input.orgId,
        sourceId: input.sourceId,
        worktreeIds: new Set(current.worktrees.map((worktree) => worktree.id)),
      });
      await releasePathOwners(this.pathOwners, hostPaths);
      this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
    } finally {
      await releaseLocks(this.locks, input.orgId, acquired, operationIds);
    }
  }

  private async acquireLocks(
    input: DetachSourceInput,
    hosts: string[],
    operationIds: Map<string, string>,
    acquired: string[],
  ): Promise<void> {
    for (const hostId of hosts) {
      const operationId = randomUUID();
      operationIds.set(hostId, operationId);
      await this.locks.acquire({
        orgId: input.orgId,
        hostId,
        operationId,
        kind: 'detach',
        sourceId: input.sourceId,
        now: new Date().toISOString(),
      });
      acquired.push(hostId);
    }
  }

  private async applyFilePolicy(params: {
    input: DetachSourceInput;
    hostPaths: Map<string, HostPaths>;
    worktreeRows: RepositoryWorktree[];
    allPaths: string[];
    operationIds: Map<string, string>;
    localHostId: string;
  }): Promise<void> {
    const { input, hostPaths, worktreeRows, allPaths, operationIds, localHostId } = params;
    if (input.deleteFiles === true) {
      await this.deleteFiles({
        input,
        hostPaths,
        allPaths,
        operationIds,
        localHostId,
        worktreeRows,
      });
      return;
    }
    await this.releaseHosts(input, hostPaths, operationIds, localHostId, false);
    for (const entry of hostPaths.values()) {
      if (entry.hostId !== localHostId) {
        continue;
      }
      for (const partialPath of entry.partialPaths) {
        rmSync(partialPath, { recursive: true, force: true });
      }
    }
  }

  private async deleteFiles(params: {
    input: DetachSourceInput;
    hostPaths: Map<string, HostPaths>;
    allPaths: string[];
    operationIds: Map<string, string>;
    localHostId: string;
    worktreeRows: RepositoryWorktree[];
  }): Promise<void> {
    const { input, hostPaths, allPaths, operationIds, localHostId, worktreeRows } = params;
    const localOperationId = operationIds.get(localHostId);
    const heartbeat = localOperationId
      ? startPathLockHeartbeat(this.locks, {
          orgId: input.orgId,
          hostId: localHostId,
          operationId: localOperationId,
        })
      : null;
    try {
      for (const path of allPaths) {
        assertNotProtected(this.layout, input.orgId, path);
      }
      await this.assertDeleteConfirmed(input, allPaths);
      this.assertHostsOnline(input.orgId, hostPaths, localHostId);
      await journalRemovalPaths(this.locks, input.orgId, hostPaths, operationIds);
      await this.releaseHosts(input, hostPaths, operationIds, localHostId, true);
      await this.deleteLocalPaths(hostPaths, worktreeRows, localHostId);
    } finally {
      heartbeat?.stop();
    }
  }

  private async assertDeleteConfirmed(input: DetachSourceInput, allPaths: string[]): Promise<void> {
    const dataRoot = resolve(this.layout.orgDataDir(input.orgId)) + sep;
    const external = allPaths.some((path) => !`${resolve(path)}${sep}`.startsWith(dataRoot));
    if (!external) {
      return;
    }
    const expected = [...new Set(allPaths)].sort();
    const confirmed = [...new Set(input.confirmedPaths ?? [])].sort();
    if (
      expected.length !== confirmed.length ||
      expected.some((path, index) => path !== confirmed[index])
    ) {
      throw new SourceDeleteConfirmationMismatchException(expected);
    }
  }

  private assertHostsOnline(
    orgId: string,
    hostPaths: Map<string, HostPaths>,
    localHostId: string,
  ): void {
    for (const entry of hostPaths.values()) {
      if (entry.hostId !== localHostId && !this.hub.hasPeer(orgId, entry.hostId)) {
        throw new HostOfflineException(entry.hostId);
      }
    }
  }

  private async deleteLocalPaths(
    hostPaths: Map<string, HostPaths>,
    worktreeRows: RepositoryWorktree[],
    localHostId: string,
  ): Promise<void> {
    for (const entry of hostPaths.values()) {
      if (entry.hostId !== localHostId) {
        continue;
      }
      if (entry.sourcePath) {
        await this.removeStandaloneWorktrees(entry.sourcePath, worktreeRows, localHostId);
      }
      for (const path of [...entry.paths].sort((a, b) => b.length - a.length)) {
        rmSync(path, { recursive: true, force: true });
      }
    }
  }

  private async removeStandaloneWorktrees(
    repoPath: string,
    worktreeRows: RepositoryWorktree[],
    localHostId: string,
  ): Promise<void> {
    for (const worktree of worktreeRows) {
      if (worktree.hostId !== localHostId || worktree.isPrimary) {
        continue;
      }
      await this.driver
        .removeStandaloneWorktree({ repoPath, worktreePath: worktree.path })
        .catch(() => undefined);
    }
  }

  private async releaseHosts(
    input: DetachSourceInput,
    hostPaths: Map<string, HostPaths>,
    operationIds: Map<string, string>,
    localHostId: string,
    deleteFiles: boolean,
  ): Promise<void> {
    for (const entry of hostPaths.values()) {
      if (entry.hostId === localHostId || !this.hub.hasPeer(input.orgId, entry.hostId)) {
        continue;
      }
      const operationId = operationIds.get(entry.hostId) ?? randomUUID();
      const command: WorkerCommand = {
        type: 'SOURCE_REMOVE',
        operationId,
        paths: entry.paths,
        deleteFiles,
      };
      await this.commands.enqueue(input.orgId, entry.hostId, command);
      await this.hub.routeCommand(input.orgId, entry.hostId, command);
    }
  }

  private async reloadPaths(
    orgId: string,
    sourceId: string,
    distributionHostId: string | null,
  ): Promise<{ paths: Map<string, HostPaths>; worktrees: RepositoryWorktree[] }> {
    const locals = await this.materializations.listForSource(orgId, sourceId);
    const projections = await this.materializations.listProjectionsForSource(orgId, sourceId);
    const worktrees = await this.worktrees.listForSource(orgId, sourceId);
    return {
      paths: collectHostPaths(locals, projections, worktrees, distributionHostId),
      worktrees,
    };
  }
}
