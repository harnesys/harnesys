import type { WSContext } from 'hono/ws';
import type { PeerLink, SourceFrameDeps } from './fleet-worker.source-frame-types.ts';

export type { PeerLink, SourceFrameDeps } from './fleet-worker.source-frame-types.ts';
export { handleSourceMaterialization } from './fleet-worker.source-materialization-frames.ts';
export {
  handleSourceSwitchBranch,
  handleSourceWorktree,
} from './fleet-worker.source-worktree-frames.ts';

export async function handleSourceOperationHeartbeat(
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
  if (typeof frame.operationId !== 'string') {
    return;
  }
  const operationId = frame.operationId;
  const lock = await deps.locks.find(current.orgId, current.nodeId);
  if (!lock || lock.operationId !== operationId) {
    return;
  }
  const worktree =
    lock.worktreeId === null ? null : await deps.worktrees.findById(current.orgId, lock.worktreeId);
  const liveWorktree =
    worktree !== null && (lock.sourceId === null || lock.sourceId === worktree.sourceId);
  const liveMaterialization =
    !liveWorktree && lock.sourceId !== null
      ? (await deps.materializations.find(current.orgId, lock.sourceId, current.nodeId)) !== null
      : false;
  if (!liveWorktree && !liveMaterialization) {
    return;
  }
  await deps.locks
    .renew(current.orgId, current.nodeId, operationId, new Date().toISOString())
    .catch(() => undefined);
}

export function handleSourceOperationAck(
  frame: Record<string, unknown>,
  link: PeerLink,
  deps: SourceFrameDeps,
  kind: string,
): void {
  const current = link.get();
  if (current === null) {
    return;
  }
  if (typeof frame.errorCode === 'string') {
    deps.log.warn(
      { orgId: current.orgId, hostId: current.nodeId, kind, errorCode: frame.errorCode },
      'source worker operation failed',
    );
    return;
  }
  if (kind === 'SOURCE_REPO_STATE') {
    deps.log.info(
      { orgId: current.orgId, hostId: current.nodeId, operationId: frame.operationId },
      'source repo state observed',
    );
  }
}
