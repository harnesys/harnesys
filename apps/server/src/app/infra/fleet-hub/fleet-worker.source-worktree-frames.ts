import type { WSContext } from 'hono/ws';
import { settleWorktree } from '../../application/source/settle-worktree.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { PeerLink, SourceFrameDeps } from './fleet-worker.source-frame-types.ts';

export async function handleSourceWorktree(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  deps: SourceFrameDeps,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  if (typeof frame.worktreeId !== 'string' || typeof frame.operationId !== 'string') {
    return;
  }
  const orgId = current.orgId;
  const existing = await deps.worktrees.findById(orgId, frame.worktreeId);
  if (existing === null || existing.hostId !== current.nodeId) {
    return;
  }
  if (staleWorktreeFrame(deps, orgId, existing, frame.operationId)) {
    return;
  }
  const now = new Date().toISOString();
  if (frame.result === 'ready') {
    await applyWorktreeReady({
      deps,
      orgId,
      nodeId: current.nodeId,
      existing,
      frame,
      now,
    });
  } else if (frame.result === 'removed') {
    await deps.worktrees.remove(orgId, existing.id);
  } else if (frame.result === 'failed') {
    await applyWorktreeFailed(deps, orgId, existing, frame, now);
  }
  sendWorktreeAck(ws, frame);
}

function staleWorktreeFrame(
  deps: SourceFrameDeps,
  orgId: string,
  existing: RepositoryWorktree,
  operationId: string,
): boolean {
  if (
    existing.operationId === operationId &&
    (existing.state === 'creating' || existing.state === 'removing')
  ) {
    return false;
  }
  deps.log.warn(
    {
      orgId,
      worktreeId: existing.id,
      operationId,
      state: existing.state,
    },
    'STALE_OPERATION_FRAME',
  );
  return true;
}

async function applyWorktreeReady(input: {
  deps: SourceFrameDeps;
  orgId: string;
  nodeId: string;
  existing: RepositoryWorktree;
  frame: Record<string, unknown>;
  now: string;
}): Promise<void> {
  const { deps, orgId, nodeId, existing, frame, now } = input;
  const lock = await deps.locks.find(orgId, nodeId);
  if (lock && lock.operationId !== frame.operationId) {
    deps.log.warn(
      { orgId, worktreeId: existing.id, operationId: frame.operationId },
      'STALE_OPERATION_FRAME',
    );
    return;
  }
  const path = typeof frame.worktreePath === 'string' ? frame.worktreePath : existing.path;
  const branch = typeof frame.branch === 'string' ? frame.branch : existing.branch;
  await deps.worktrees.upsert({
    id: existing.id,
    orgId,
    sourceId: existing.sourceId,
    hostId: existing.hostId,
    branch,
    baseCommit: typeof frame.baseCommit === 'string' ? frame.baseCommit : existing.baseCommit,
    path,
    pathKey: typeof frame.pathKey === 'string' ? frame.pathKey : sourcePathKey(path),
    isPrimary: typeof frame.isPrimary === 'boolean' ? frame.isPrimary : existing.isPrimary,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: existing.activeRunId,
    operationId: existing.operationId,
    issueId: existing.issueId,
    lastErrorCode: null,
    createdAt: existing.createdAt,
    updatedAt: now,
  });
  deps.worktreeEvents.emit({
    orgId,
    sourceId: existing.sourceId,
    worktreeId: existing.id,
    branch,
    issueId: existing.issueId,
    state: 'ready',
    lastErrorCode: null,
  });
}

async function applyWorktreeFailed(
  deps: SourceFrameDeps,
  orgId: string,
  existing: RepositoryWorktree,
  frame: Record<string, unknown>,
  now: string,
): Promise<void> {
  const errorCode = typeof frame.errorCode === 'string' ? frame.errorCode : 'WORKTREE_FAILED';
  await settleWorktree(
    { worktrees: deps.worktrees, worktreeEvents: deps.worktreeEvents },
    {
      orgId,
      worktreeId: existing.id,
      sourceId: existing.sourceId,
      branch: existing.branch,
      issueId: existing.issueId,
      state: existing.state === 'removing' ? 'ready' : 'failed',
      lastErrorCode: errorCode,
    },
    {},
    now,
  );
}

function sendWorktreeAck(ws: WSContext, frame: Record<string, unknown>): void {
  try {
    ws.send(
      JSON.stringify({
        kind: 'SOURCE_WORKTREE_ACK',
        worktreeId: frame.worktreeId,
        operationId: frame.operationId,
      }),
    );
  } catch {
    // ignore
  }
}

export async function handleSourceSwitchBranch(
  frame: Record<string, unknown>,
  link: PeerLink,
  deps: SourceFrameDeps,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    return;
  }
  if (
    typeof frame.operationId !== 'string' ||
    typeof frame.worktreePath !== 'string' ||
    typeof frame.branch !== 'string' ||
    typeof frame.head !== 'string'
  ) {
    if (typeof frame.errorCode === 'string') {
      deps.log.warn(
        {
          orgId: current.orgId,
          operationId: frame.operationId,
          worktreePath: frame.worktreePath,
          errorCode: frame.errorCode,
        },
        'source branch switch failed on worker',
      );
    }
    return;
  }
  const lock = await deps.locks.find(current.orgId, current.nodeId);
  if (lock && lock.kind === 'switch' && lock.operationId !== frame.operationId) {
    deps.log.warn(
      { orgId: current.orgId, operationId: frame.operationId, worktreePath: frame.worktreePath },
      'STALE_OPERATION_FRAME',
    );
    return;
  }
  const rows = await deps.worktrees.listForOrgHost(current.orgId, current.nodeId);
  const row = rows.find((entry) => entry.path === frame.worktreePath);
  if (!row) {
    return;
  }
  const now = new Date().toISOString();
  await deps.worktrees.upsert({
    id: row.id,
    orgId: row.orgId,
    sourceId: row.sourceId,
    hostId: row.hostId,
    branch: frame.branch,
    baseCommit: frame.head,
    path: row.path,
    pathKey: row.pathKey,
    isPrimary: row.isPrimary,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: row.activeRunId,
    operationId: row.operationId,
    issueId: row.issueId,
    lastErrorCode: null,
    createdAt: row.createdAt,
    updatedAt: now,
  });
  deps.worktreeEvents.emit({
    orgId: row.orgId,
    sourceId: row.sourceId,
    worktreeId: row.id,
    branch: frame.branch,
    issueId: row.issueId,
    state: 'ready',
    lastErrorCode: null,
  });
}
