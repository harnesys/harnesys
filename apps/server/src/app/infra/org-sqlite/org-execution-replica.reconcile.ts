import { resolve, sep } from 'node:path';
import type { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';

export interface ReconcilePorts {
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  containers?: WorkspaceContainerPort;
  terminals?: TerminalSessionsPort;
}

interface SourceIdRow {
  sourceId: string;
}

export function absentSourceIds(
  present: ReadonlySet<string>,
  groups: ReadonlyArray<ReadonlyArray<SourceIdRow>>,
): Set<string> {
  const absent = new Set<string>();
  for (const rows of groups) {
    for (const row of rows) {
      if (!present.has(row.sourceId)) {
        absent.add(row.sourceId);
      }
    }
  }
  return absent;
}

export async function markMaterializationsAbsent(input: {
  ports: ReconcilePorts;
  orgId: string;
  hostId: string;
  rows: MaterializationRecord[];
  absent: ReadonlySet<string>;
  roots: string[];
}): Promise<void> {
  const { ports, orgId, hostId, rows, absent, roots } = input;
  for (const row of rows) {
    if (!absent.has(row.sourceId) || row.state === 'absent' || row.layoutVersion < 2) {
      continue;
    }
    if (row.localPath) {
      roots.push(row.localPath);
    }
    await ports.materializations.upsert({
      orgId,
      sourceId: row.sourceId,
      hostId,
      origin: row.origin,
      localPath: row.localPath ?? '',
      pathKey: row.pathKey ?? '',
      layoutVersion: 2,
      operationId: row.operationId ?? '',
      state: 'absent',
      revision: row.revision + 1,
      updatedAt: new Date().toISOString(),
      lastError: row.lastError,
      lastConflictPaths: row.lastConflictPaths,
      refreshRequired: false,
    });
  }
}

export async function markProjectionsAbsent(input: {
  ports: ReconcilePorts;
  orgId: string;
  hostId: string;
  rows: MaterializationProjectionRecord[];
  absent: ReadonlySet<string>;
  roots: string[];
}): Promise<void> {
  const { ports, orgId, hostId, rows, absent, roots } = input;
  for (const row of rows) {
    if (!absent.has(row.sourceId) || row.state === 'absent') {
      continue;
    }
    if (row.localPath) {
      roots.push(row.localPath);
    }
    await ports.materializations.upsertProjection({
      orgId,
      sourceId: row.sourceId,
      hostId,
      state: 'absent',
      revision: row.revision + 1,
      lastConfirmedAt: new Date().toISOString(),
      lastErrorCode: row.lastErrorCode,
      lastConflictPaths: row.lastConflictPaths,
      refreshRequired: false,
    });
  }
}

export async function markWorktreesAbsent(
  ports: ReconcilePorts,
  orgId: string,
  rows: RepositoryWorktree[],
  absent: ReadonlySet<string>,
  roots: string[],
): Promise<void> {
  for (const row of rows) {
    if (!absent.has(row.sourceId) || row.layoutVersion < 2) {
      continue;
    }
    roots.push(row.path);
    if (row.state !== 'failed') {
      await ports.worktrees.setState(orgId, row.id, {
        state: 'failed',
        lastErrorCode: 'SOURCE_ABSENT',
        updatedAt: new Date().toISOString(),
      });
    }
    await ports.containers?.release(orgId, `worktree:${row.id}`).catch(() => undefined);
  }
}

export function stopTerminalsUnder(
  terminals: TerminalSessionsPort | undefined,
  orgId: string,
  roots: string[],
): void {
  if (!terminals) {
    return;
  }
  for (const session of terminals.listAll(orgId)) {
    if (!roots.some((root) => isUnder(session.cwd, root))) {
      continue;
    }
    terminals.stop(session.id);
    terminals.delete(session.id);
  }
}

function isUnder(cwd: string, root: string): boolean {
  const base = `${resolve(root)}${sep}`;
  return `${resolve(cwd)}${sep}`.startsWith(base);
}
