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
  LegacyLayoutUnsupportedException,
  SourceMaterializationAbsentException,
  SourceMutationUnsupportedException,
  SourceNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { MaterializationRecord } from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { validateFolderAdopt, validateGitAdopt } from './relocate-source.adopt.ts';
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
  relinkWorktrees,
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

export interface RelocateSourceResult {
  sourceId: string;
  path: string;
  worktrees: Array<{ worktreeId: string; path: string; state: string }>;
}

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
    private readonly terminals: TerminalSessionsPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly worktreeEvents: WorktreeEventsPort,
    private readonly registryEvents: SourceRegistryEventsPort,
  ) {}

  async execute(input: RelocateSourceInput): Promise<RelocateSourceResult> {
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (source.managed) {
      throw new SourceMutationUnsupportedException('the managed workspace cannot be relocated');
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
    try {
      const newRoot = await this.destination.validate({
        orgId: input.orgId,
        hostId: input.hostId,
        path: input.targetPath,
        mustExist: input.mode === 'adopt',
      });
      await this.registry.assertAvailable(input.orgId, input.hostId, newRoot, {
        allowEqualSourceId: input.sourceId,
      });
      return input.mode === 'move'
        ? await this.runMove(input, materialization, rows, newRoot, operationId)
        : await this.runAdopt({
            input,
            isGit: hasGitVcs(source),
            remoteUrl: source.vcs?.remoteUrl ?? null,
            materialization,
            rows,
            newRoot,
          });
    } finally {
      await this.locks.release(input.orgId, input.hostId, operationId);
    }
  }

  private async runMove(
    input: RelocateSourceInput,
    materialization: MaterializationRecord,
    rows: readonly RepositoryWorktree[],
    newRoot: string,
    operationId: string,
  ): Promise<RelocateSourceResult> {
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
      await relinkWorktrees(
        newRoot,
        moves.filter((move) => move.from !== oldRoot),
      );
      return await this.persist(
        input,
        materialization,
        newRoot,
        planMovedPlacements(newRoot, rows, moves),
        [],
      );
    } catch (err) {
      await rollbackMoves(moved);
      await relinkWorktrees(
        oldRoot,
        moves.map((move) => ({ from: move.to, to: move.from })),
      ).catch(() => undefined);
      throw err;
    }
  }

  private async runAdopt(params: {
    input: RelocateSourceInput;
    isGit: boolean;
    remoteUrl: string | null;
    materialization: MaterializationRecord;
    rows: readonly RepositoryWorktree[];
    newRoot: string;
  }): Promise<RelocateSourceResult> {
    const { input, isGit, remoteUrl, materialization, rows, newRoot } = params;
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
      await validateFolderAdopt({
        sourceId: input.sourceId,
        confirmAdopt: input.confirmAdopt,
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
    await relinkWorktrees(
      newRoot,
      placements.map((entry) => ({ from: entry.path, to: entry.path })),
    );
    return await this.persist(input, materialization, newRoot, placements, missing);
  }

  private async persist(
    input: RelocateSourceInput,
    materialization: MaterializationRecord,
    newRoot: string,
    placements: readonly Placement[],
    missing: readonly RepositoryWorktree[],
  ): Promise<RelocateSourceResult> {
    const now = new Date().toISOString();
    if (!materialization.pathKey || !materialization.operationId) {
      throw new LegacyLayoutUnsupportedException(input.sourceId);
    }
    await this.transactions.runInTransaction(
      input.orgId,
      async () => {
        await this.materializations.upsert({
          orgId: input.orgId,
          sourceId: input.sourceId,
          hostId: input.hostId,
          origin: materialization.origin,
          localPath: newRoot,
          pathKey: sourcePathKey(newRoot),
          layoutVersion: 2,
          operationId: materialization.operationId as string,
          state: materialization.state,
          lastError: materialization.lastError,
          revision: materialization.revision + 1,
          updatedAt: now,
          lastConflictPaths: materialization.lastConflictPaths,
          refreshRequired: materialization.refreshRequired,
        });
        for (const entry of placements) {
          await this.worktrees.upsert({
            ...entry.row,
            layoutVersion: 2,
            path: entry.path,
            pathKey: sourcePathKey(entry.path),
            updatedAt: now,
          });
        }
        for (const row of missing) {
          await this.worktrees.setState(input.orgId, row.id, {
            state: 'failed',
            lastErrorCode: 'RELOCATE_MISSING_WORKTREE',
            updatedAt: now,
          });
        }
      },
      'relocate source',
    );
    this.materializationEvents.emit({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
    });
    for (const entry of placements) {
      this.worktreeEvents.emit({
        orgId: input.orgId,
        worktreeId: entry.row.id,
        sourceId: input.sourceId,
        branch: entry.row.branch,
        issueId: entry.row.issueId,
        state: entry.row.state,
        lastErrorCode: entry.row.lastErrorCode,
      });
    }
    this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
    return {
      sourceId: input.sourceId,
      path: newRoot,
      worktrees: placements.map((entry) => ({
        worktreeId: entry.row.id,
        path: entry.path,
        state: entry.row.state,
      })),
    };
  }
}
