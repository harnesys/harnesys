import { cp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { SourceDistribution } from '@harnesys/contracts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  SourceAdoptMismatchException,
  SourceMutationUnsupportedException,
  SshRelocateMoveUnsupportedException,
  WorktreeBusyException,
} from '../../domain/source/source.error.ts';
import type { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import type { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';

export interface PathMove {
  from: string;
  to: string;
}

export interface Placement {
  row: RepositoryWorktree;
  path: string;
}

export function planMoves(
  oldRoot: string,
  newRoot: string,
  rows: readonly RepositoryWorktree[],
): PathMove[] {
  const moves: PathMove[] = [{ from: oldRoot, to: newRoot }];
  for (const row of rows) {
    if (row.isPrimary || row.layoutVersion !== 2) {
      continue;
    }
    moves.push({ from: row.path, to: remapWorktreePath(oldRoot, row.path, newRoot) });
  }
  return moves;
}

export function planMovedPlacements(
  newRoot: string,
  rows: readonly RepositoryWorktree[],
  moves: readonly PathMove[],
): Placement[] {
  const placements: Placement[] = [];
  for (const row of rows) {
    if (row.layoutVersion !== 2) {
      continue;
    }
    const move = row.isPrimary ? { to: newRoot } : moves.find((entry) => entry.from === row.path);
    if (move) {
      placements.push({ row, path: move.to });
    }
  }
  return placements;
}

export function planAdoptedPlacements(
  rows: readonly RepositoryWorktree[],
  newRoot: string,
  discovered: readonly { path: string; branch: string | null }[],
): { placements: Placement[]; missing: RepositoryWorktree[] } {
  const placements: Placement[] = [];
  const missing: RepositoryWorktree[] = [];
  for (const row of rows) {
    if (row.layoutVersion !== 2) {
      continue;
    }
    if (row.isPrimary) {
      placements.push({ row, path: newRoot });
      continue;
    }
    const entry = discovered.find(
      (candidate) =>
        candidate.branch === row.branch && resolve(candidate.path) !== resolve(newRoot),
    );
    if (entry) {
      placements.push({ row, path: entry.path });
    } else {
      missing.push(row);
    }
  }
  return { placements, missing };
}

export async function relocateSshSource(input: {
  orgId: string;
  sourceId: string;
  mode: 'move' | 'adopt';
  targetPath: string;
  distribution: Extract<SourceDistribution, { kind: 'ssh' }>;
  sources: SourceRegistryPort;
  transactions: OrgTransactionPort;
  events: SourceRegistryEventsPort;
}): Promise<{ sourceId: string; path: string; worktrees: [] }> {
  if (input.mode === 'move') {
    throw new SshRelocateMoveUnsupportedException(input.sourceId);
  }
  const target = input.targetPath.trim();
  if (!target.startsWith('/') || target.split('/').includes('..')) {
    throw new SourceAdoptMismatchException(input.sourceId, 'remote path must be absolute');
  }
  await input.transactions.runInTransaction(input.orgId, async () => {
    await input.sources.updateDistribution(input.orgId, input.sourceId, {
      ...input.distribution,
      remotePath: target,
    });
  });
  input.events.emit({ orgId: input.orgId, sourceId: input.sourceId });
  return { sourceId: input.sourceId, path: target, worktrees: [] };
}

export function assertRelocatableRoot(oldRoot: string, newRoot: string): void {
  if (isInside(newRoot, oldRoot) || isInside(oldRoot, newRoot)) {
    throw new SourceMutationUnsupportedException('target overlaps the current source path');
  }
}

export async function assertMovedTargets(input: {
  orgId: string;
  hostId: string;
  sourceId: string;
  oldRoot: string;
  moves: readonly PathMove[];
  destination: SourceDestinationPort;
  registry: SourcePathRegistryPort;
}): Promise<void> {
  for (const move of input.moves) {
    if (move.from === input.oldRoot) {
      continue;
    }
    await input.destination.validate({
      orgId: input.orgId,
      hostId: input.hostId,
      path: move.to,
    });
    await input.registry.assertAvailable(input.orgId, input.hostId, move.to, {
      allowEqualSourceId: input.sourceId,
    });
  }
}

export async function assertAdoptedTargets(input: {
  orgId: string;
  hostId: string;
  sourceId: string;
  placements: readonly Placement[];
  registry: SourcePathRegistryPort;
}): Promise<void> {
  for (const entry of input.placements) {
    if (entry.row.isPrimary) {
      continue;
    }
    await input.registry.assertAvailable(input.orgId, input.hostId, entry.path, {
      allowEqualSourceId: input.sourceId,
    });
  }
}

export async function moveTree(from: string, to: string, operationId: string): Promise<void> {
  await rm(to, { recursive: true, force: true });
  try {
    await rename(from, to);
    return;
  } catch (err) {
    if (!isCrossDevice(err)) {
      throw err;
    }
  }
  const partial = `${to}.harnesys-partial-${operationId}`;
  await cp(from, partial, { recursive: true, preserveTimestamps: true, force: true });
  await rename(partial, to);
}

export async function rollbackMoves(moved: readonly PathMove[]): Promise<void> {
  for (const move of [...moved].reverse()) {
    await rename(move.to, move.from).catch(() => undefined);
  }
}

export async function relinkWorktrees(repoPath: string, moves: readonly PathMove[]): Promise<void> {
  for (const move of moves) {
    const gitFile = join(move.to, '.git');
    const raw = await readFile(gitFile, 'utf8').catch(() => null);
    if (!raw?.trim().startsWith('gitdir:')) {
      continue;
    }
    const pointer = raw.trim().slice('gitdir:'.length).trim();
    const id = basename(pointer);
    const gitdir = join(repoPath, '.git', 'worktrees', id);
    await writeFile(gitFile, `gitdir: ${gitdir}\n`);
    await writeFile(join(gitdir, 'gitdir'), `${join(move.to, '.git')}\n`);
  }
}

export function remapWorktreePath(oldRoot: string, oldPath: string, newRoot: string): string {
  const oldBase = basename(oldRoot);
  const name = basename(oldPath);
  const label = name.startsWith(`${oldBase}.`) ? name.slice(oldBase.length + 1) : name;
  return join(dirname(newRoot), `${basename(newRoot)}.${label}`);
}

export async function assertRelocateQuiescent(input: {
  orgId: string;
  sourceId: string;
  root: string;
  rows: readonly RepositoryWorktree[];
  executions: IssueExecutionPort;
  indexer: KnowledgeIndexerPort;
  terminals: TerminalSessionsPort;
}): Promise<void> {
  const ids = new Set(input.rows.map((row) => row.id));
  const active = (await input.executions.listActive(input.orgId)).find(
    (execution) => execution.worktreeId !== null && ids.has(execution.worktreeId),
  );
  const busy = input.rows.find((row) => row.activeRunId !== null);
  if (active || busy) {
    throw new WorktreeBusyException(busy?.id ?? active?.worktreeId ?? input.sourceId, 'active run');
  }
  const terminal = input.terminals
    .listAll(input.orgId)
    .find(
      (session) =>
        isInside(session.cwd, input.root) ||
        input.rows.some((row) => isInside(session.cwd, row.path)),
    );
  if (terminal) {
    throw new SourceMutationUnsupportedException(
      `terminal sessions are open for the source: ${terminal.cwd}`,
    );
  }
  const state = await input.indexer.getState(input.orgId, input.sourceId);
  if (state.status === 'running') {
    await input.indexer.cancel(input.orgId, input.sourceId);
  }
}

export function normalizeRemote(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.endsWith('.git') ? trimmed.slice(0, -4) : trimmed;
}

export function isInside(candidate: string, root: string): boolean {
  return candidate === root || candidate.startsWith(`${root}/`);
}

function isCrossDevice(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'EXDEV';
}
