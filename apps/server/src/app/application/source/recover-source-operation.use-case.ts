import { existsSync, renameSync, rmSync } from 'node:fs';
import { Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourcePathLockPort, type SourcePathLockRecord } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import {
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import {
  SourceDeleteConfirmationMismatchException,
  SourceRelocateAmbiguousException,
} from '../../domain/source/source-path.error.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  type ClassifiedMove,
  journalMoves,
  messageOf,
  ownsOperation,
  removeOwnedPartial,
  statusOf,
} from './recover-source-operation.helpers.ts';

const EXPIRED_ERROR_CODE = 'SOURCE_OPERATION_EXPIRED';
const DETACHED_HEAD_ERROR_CODE = 'SOURCE_DETACHED_HEAD';

export interface SourceOperationRecoverySummary {
  recovered: number;
  failed: number;
}

@Injectable()
export class RecoverSourceOperationUseCase implements ModuleInitHook {
  private readonly log: Logger;

  constructor(
    private readonly locks: SourcePathLockPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly sources: SourceRegistryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly machineConfig: MachineConfigPort,
    logger: Logger,
  ) {
    this.log = logger.child('source-recovery');
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.execute();
    } catch (error) {
      this.log.warn({ error: messageOf(error) }, 'source operation recovery skipped');
    }
  }

  async execute(): Promise<SourceOperationRecoverySummary> {
    const now = new Date().toISOString();
    const hostId = this.machineConfig.get().id;
    const expired = await this.locks.findExpired(now);
    let recovered = 0;
    let failed = 0;
    for (const candidate of expired) {
      if (candidate.hostId !== hostId) {
        continue;
      }
      const lock = await this.locks.find(candidate.orgId, candidate.hostId);
      if (lock === null || lock.operationId !== candidate.operationId) {
        continue;
      }
      try {
        await this.recover(lock, now);
        await this.locks.release(lock.orgId, lock.hostId, lock.operationId);
        recovered += 1;
      } catch (error) {
        failed += 1;
        this.log.warn(
          {
            orgId: lock.orgId,
            hostId: lock.hostId,
            operationId: lock.operationId,
            kind: lock.kind,
            phase: lock.phase,
            error: messageOf(error),
          },
          'source operation recovery left for the operator',
        );
      }
    }
    if (recovered > 0 || failed > 0) {
      this.log.info({ recovered, failed }, 'source operation recovery finished');
    }
    return { recovered, failed };
  }

  private async recover(lock: SourcePathLockRecord, now: string): Promise<void> {
    switch (lock.kind) {
      case 'attach':
      case 'materialize':
      case 'worktree.create':
        await this.recoverUnfinishedRow(lock, now);
        return;
      case 'relocate':
        await this.recoverRelocate(lock, now);
        return;
      case 'detach':
        await this.recoverDetach(lock);
        return;
      case 'switch':
        await this.recoverSwitch(lock, now);
        return;
      case 'backup':
        this.recoverBackup(lock);
        return;
      default:
        this.log.info(
          {
            orgId: lock.orgId,
            hostId: lock.hostId,
            kind: lock.kind,
            operationId: lock.operationId,
          },
          'source operation recovery has no handler, releasing lock',
        );
    }
  }

  private async recoverUnfinishedRow(lock: SourcePathLockRecord, now: string): Promise<void> {
    const materialization = lock.sourceId
      ? await this.materializations.find(lock.orgId, lock.sourceId, lock.hostId)
      : await this.materializations.findByOperationId(lock.orgId, lock.hostId, lock.operationId);
    if (
      materialization?.state === 'materializing' &&
      ownsOperation(materialization.operationId, lock.operationId) &&
      materialization.localPath
    ) {
      await this.materializations.upsert({
        ...materialization,
        state: 'failed',
        lastError: EXPIRED_ERROR_CODE,
        revision: materialization.revision + 1,
        updatedAt: now,
        operationId: materialization.operationId ?? lock.operationId,
        layoutVersion: 2,
        localPath: materialization.localPath,
        pathKey: materialization.pathKey ?? sourcePathKey(materialization.localPath),
      });
      removeOwnedPartial(materialization.localPath, lock.operationId);
    }
    const worktree = lock.worktreeId
      ? await this.worktrees.findById(lock.orgId, lock.worktreeId)
      : await this.worktrees.findByOperationId(lock.orgId, lock.operationId);
    if (worktree?.state === 'creating' && ownsOperation(worktree.operationId, lock.operationId)) {
      await this.worktrees.setState(lock.orgId, worktree.id, {
        state: 'failed',
        lastErrorCode: EXPIRED_ERROR_CODE,
        updatedAt: now,
      });
      removeOwnedPartial(worktree.path, lock.operationId);
    }
  }

  private async recoverRelocate(lock: SourcePathLockRecord, now: string): Promise<void> {
    const sourceId = lock.sourceId;
    if (!sourceId) {
      return;
    }
    const materialization = await this.materializations.find(lock.orgId, sourceId, lock.hostId);
    if (!materialization?.localPath) {
      return;
    }
    if (lock.phase === 'db-committed') {
      return;
    }
    const moves = journalMoves(lock.journal);
    if (moves.length === 0) {
      return;
    }
    const classified = moves.map((move) => ({ move, status: statusOf(move) }));
    const ambiguous = classified.filter((entry) => entry.status === 'ambiguous');
    if (ambiguous.length > 0) {
      throw new SourceRelocateAmbiguousException(
        sourceId,
        ambiguous.flatMap((entry) => [entry.move.from, entry.move.to]),
      );
    }
    const rootMove = classified.find((entry) => entry.move.from === materialization.localPath);
    if (!rootMove) {
      if (classified.some((entry) => entry.move.to === materialization.localPath)) {
        return;
      }
      throw new SourceRelocateAmbiguousException(sourceId, [materialization.localPath]);
    }
    if (rootMove.status === 'pending') {
      this.rollbackMovedWorktrees(rootMove, classified);
      return;
    }
    await this.commitRelocatedPaths(lock, materialization, rootMove, classified, now);
  }

  private rollbackMovedWorktrees(rootMove: ClassifiedMove, classified: ClassifiedMove[]): void {
    for (const entry of classified) {
      if (entry.status !== 'moved' || entry === rootMove) {
        continue;
      }
      if (existsSync(entry.move.to) && !existsSync(entry.move.from)) {
        renameSync(entry.move.to, entry.move.from);
      }
    }
  }

  private async commitRelocatedPaths(
    lock: SourcePathLockRecord,
    materialization: MaterializationRecord,
    rootMove: ClassifiedMove,
    classified: ClassifiedMove[],
    now: string,
  ): Promise<void> {
    const sourceId = lock.sourceId as string;
    const newRoot = rootMove.move.to;
    const mapping = new Map<string, string>();
    for (const entry of classified) {
      if (entry.status === 'moved') {
        mapping.set(entry.move.from, entry.move.to);
      }
    }
    await this.transactions.runInTransaction(lock.orgId, async () => {
      await this.materializations.upsert({
        ...materialization,
        state: materialization.state,
        localPath: newRoot,
        pathKey: sourcePathKey(newRoot),
        layoutVersion: 2,
        operationId: materialization.operationId ?? lock.operationId,
        revision: materialization.revision + 1,
        updatedAt: now,
      });
      for (const row of await this.worktrees.listForHost(lock.orgId, sourceId, lock.hostId)) {
        const next = mapping.get(row.path);
        if (!next || next === row.path) {
          continue;
        }
        await this.worktrees.upsert({
          ...row,
          path: next,
          pathKey: sourcePathKey(next),
          layoutVersion: 2,
          updatedAt: now,
        });
      }
    });
  }

  private async recoverDetach(lock: SourcePathLockRecord): Promise<void> {
    const sourceId = lock.sourceId;
    if (!sourceId) {
      return;
    }
    if (!(await this.sources.findById(lock.orgId, sourceId))) {
      return;
    }
    if (
      lock.phase === 'files-removed' ||
      lock.phase === 'db-committed' ||
      lock.phase === 'cleaning'
    ) {
      await this.removeSourceRows(lock.orgId, sourceId);
      return;
    }
    const removals = lock.journal
      .filter((entry) => entry.kind === 'remove')
      .map((entry) => entry.path);
    const missing = removals.filter((path) => !existsSync(path));
    if (removals.length === 0 || missing.length > 0) {
      throw new SourceDeleteConfirmationMismatchException(removals);
    }
    for (const path of removals) {
      rmSync(path, { recursive: true, force: true });
    }
    await this.removeSourceRows(lock.orgId, sourceId);
  }

  private async removeSourceRows(orgId: string, sourceId: string): Promise<void> {
    for (const worktree of await this.worktrees.listForSource(orgId, sourceId)) {
      await this.worktrees.remove(orgId, worktree.id);
    }
    await this.materializations.removeForSource(orgId, sourceId);
    await this.sources.remove(orgId, sourceId);
  }

  private async recoverSwitch(lock: SourcePathLockRecord, now: string): Promise<void> {
    if (!lock.worktreeId) {
      return;
    }
    const row = await this.worktrees.findById(lock.orgId, lock.worktreeId);
    if (!row) {
      return;
    }
    const observed = await this.driver.observeWorktree(row.path).catch(() => null);
    if (!observed?.branch || !observed.head) {
      await this.worktrees.setState(lock.orgId, row.id, {
        state: 'failed',
        lastErrorCode: DETACHED_HEAD_ERROR_CODE,
        updatedAt: now,
      });
      return;
    }
    await this.worktrees.upsert({
      ...row,
      branch: observed.branch,
      baseCommit: observed.head,
      layoutVersion: 2,
      state: 'ready',
      lastErrorCode: null,
      updatedAt: now,
    });
  }

  private recoverBackup(lock: SourcePathLockRecord): void {
    for (const entry of lock.journal) {
      if (entry.kind === 'move') {
        continue;
      }
      if (existsSync(entry.path)) {
        rmSync(entry.path, { recursive: true, force: true });
      }
    }
  }
}
