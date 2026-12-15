import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  SourceMaterializationAbsentException,
  SourceMutationUnsupportedException,
  SourceNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { MaterializationRecord } from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourceWatchGatePort } from '../../domain/source/source-watch-gate.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { computeFolderFingerprint } from './folder-fingerprint.ts';
import { startPathLockHeartbeat } from './path-lock-heartbeat.ts';
import { validateFolderAdopt, validateGitAdopt } from './relocate-source.adopt.ts';
import { persistRelocatedSource, type RelocateSourceResult } from './relocate-source.persist.ts';
import {
  assertAdoptedTargets,
  assertMovedTargets,
  assertRelocatableRoot,
  assertRelocateQuiescent,
  moveTree,
  type PathMove,
  type Placement,
  planAdoptedPlacements,
  planMovedPlacements,
  planMoves,
  relocateSshSource,
  rollbackMoves,
} from './relocate-source-paths.ts';

export interface RelocateSourceInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  mode: 'move' | 'adopt';
  targetPath: string;
  confirmAdopt?: boolean;
}

export type { RelocateSourceResult } from './relocate-source.persist.ts';

@Injectable()
export class RelocateSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
    private readonly locks: SourcePathLockPort,
    private readonly registry: SourcePathRegistryPort,
    private readonly destination: SourceDestinationPort,
    private readonly transactions: OrgTransactionPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly executions: IssueExecutionPort,
    private readonly indexer: KnowledgeIndexerPort,
    private readonly sourceWatch: SourceWatchGatePort,
    private readonly terminals: TerminalSessionsPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly worktreeEvents: WorktreeEventsPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly pathOwners: SourcePathOwnerPort,
  ) {}

  async execute(input: RelocateSourceInput): Promise<RelocateSourceResult> {
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (source.distribution.kind === 'ssh') {
      return await relocateSshSource({
        orgId: input.orgId,
        sourceId: input.sourceId,
        mode: input.mode,
        targetPath: input.targetPath,
        distribution: source.distribution,
        sources: this.sources,
        transactions: this.transactions,
        events: this.registryEvents,
      });
    }
    if (input.hostId !== this.machineConfig.get().id) {
      throw new SourceMutationUnsupportedException(
        'remote relocation needs the SOURCE_RELOCATE worker command',
      );
    }
    const materialization = await this.materializations.find(
      input.orgId,
      input.sourceId,
      input.hostId,
    );
    if (
      materialization?.state !== 'ready' ||
      materialization.layoutVersion !== 2 ||
      !materialization.localPath
    ) {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    const rows = await this.worktrees.listForHost(input.orgId, input.sourceId, input.hostId);
    await assertRelocateQuiescent({
      orgId: input.orgId,
      sourceId: input.sourceId,
      root: materialization.localPath,
      rows,
      executions: this.executions,
      indexer: this.indexer,
      sourceWatch: this.sourceWatch,
      terminals: this.terminals,
    });
    const operationId = randomUUID();
    await this.locks.acquire({
      orgId: input.orgId,
      hostId: input.hostId,
      operationId,
      kind: 'relocate',
      sourceId: input.sourceId,
      now: new Date().toISOString(),
    });
    const heartbeat = startPathLockHeartbeat(this.locks, {
      orgId: input.orgId,
      hostId: input.hostId,
      operationId,
    });
    try {
      const newRoot = await this.destination.validate({
        orgId: input.orgId,
        hostId: input.hostId,
        path: input.targetPath,
        mustExist: input.mode === 'adopt',
        allowWorkspaceTarget: source.isDefault,
      });
      await this.registry.assertAvailable(input.orgId, input.hostId, newRoot, {
        allowEqualSourceId: input.sourceId,
      });
      return input.mode === 'move'
        ? await this.runMove({
            input,
            source,
            materialization,
            rows,
            newRoot,
            operationId,
          })
        : await this.runAdopt({
            input,
            source,
            isGit: hasGitVcs(source),
            remoteUrl: source.vcs?.remoteUrl ?? null,
            materialization,
            rows,
            newRoot,
          });
    } finally {
      try {
        heartbeat.stop();
      } finally {
        await this.locks.release(input.orgId, input.hostId, operationId);
      }
    }
  }

  private async runMove(params: {
    input: RelocateSourceInput;
    source: SourceRecord;
    materialization: MaterializationRecord;
    rows: readonly RepositoryWorktree[];
    newRoot: string;
    operationId: string;
  }): Promise<RelocateSourceResult> {
    const { input, source, materialization, rows, newRoot, operationId } = params;
    const isGit = hasGitVcs(source);
    const oldRoot = materialization.localPath as string;
    assertRelocatableRoot(oldRoot, newRoot);
    const moves = planMoves(oldRoot, newRoot, rows);
    await assertMovedTargets({
      orgId: input.orgId,
      hostId: input.hostId,
      sourceId: input.sourceId,
      oldRoot,
      moves,
      destination: this.destination,
      registry: this.registry,
    });
    const moved: PathMove[] = [];
    try {
      for (const move of moves) {
        await moveTree(move.from, move.to, operationId);
        moved.push(move);
        await this.locks.appendJournal(input.orgId, input.hostId, operationId, {
          kind: 'move',
          from: move.from,
          to: move.to,
        });
      }
      await this.locks.setPhase(input.orgId, input.hostId, operationId, 'files-moved');
      const repairError = isGit ? await this.repairWorktrees(newRoot) : null;
      const fingerprintJson = isGit ? null : await computeFolderFingerprint(newRoot);
      return await this.persist({
        input,
        materialization,
        newRoot,
        placements: planMovedPlacements(newRoot, rows, moves),
        missing: [],
        fingerprintJson,
        repairError,
      });
    } catch (err) {
      await rollbackMoves(moved);
      if (isGit) {
        await this.driver.repairWorktrees({ repoPath: oldRoot }).catch(() => undefined);
      }
      throw err;
    }
  }

  private async runAdopt(params: {
    input: RelocateSourceInput;
    source: SourceRecord;
    isGit: boolean;
    remoteUrl: string | null;
    materialization: MaterializationRecord;
    rows: readonly RepositoryWorktree[];
    newRoot: string;
  }): Promise<RelocateSourceResult> {
    const { input, source, isGit, remoteUrl, materialization, rows, newRoot } = params;
    let fingerprintJson: string | null = null;
    if (isGit) {
      await validateGitAdopt({
        git: this.git,
        driver: this.driver,
        sourceId: input.sourceId,
        remoteUrl,
        rows,
        newRoot,
      });
    } else {
      fingerprintJson = await validateFolderAdopt({
        sourceId: input.sourceId,
        confirmAdopt: input.confirmAdopt,
        storedFingerprint: source.fingerprintJson,
        newRoot,
      });
    }
    const discovered = isGit ? await this.driver.listCheckedOutBranches(newRoot) : [];
    const { placements, missing } = planAdoptedPlacements(rows, newRoot, discovered);
    await assertAdoptedTargets({
      orgId: input.orgId,
      hostId: input.hostId,
      sourceId: input.sourceId,
      placements,
      registry: this.registry,
    });
    const repairError = isGit ? await this.repairWorktrees(newRoot) : null;
    return await this.persist({
      input,
      materialization,
      newRoot,
      placements,
      missing,
      fingerprintJson,
      repairError,
    });
  }

  private async repairWorktrees(repoPath: string): Promise<string | null> {
    try {
      await this.driver.repairWorktrees({ repoPath });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  private async persist(params: {
    input: RelocateSourceInput;
    materialization: MaterializationRecord;
    newRoot: string;
    placements: readonly Placement[];
    missing: readonly RepositoryWorktree[];
    fingerprintJson: string | null;
    repairError: string | null;
  }): Promise<RelocateSourceResult> {
    return await persistRelocatedSource(this.persistDeps(), {
      orgId: params.input.orgId,
      sourceId: params.input.sourceId,
      hostId: params.input.hostId,
      newRoot: params.newRoot,
      materialization: params.materialization,
      placements: params.placements,
      missing: params.missing,
      fingerprintJson: params.fingerprintJson,
      repairError: params.repairError,
    });
  }

  private persistDeps() {
    return {
      sources: this.sources,
      materializations: this.materializations,
      worktrees: this.worktrees,
      transactions: this.transactions,
      pathOwners: this.pathOwners,
      materializationEvents: this.materializationEvents,
      worktreeEvents: this.worktreeEvents,
      registryEvents: this.registryEvents,
    };
  }
}
