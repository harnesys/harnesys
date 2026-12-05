import { settleWorktree } from '../../application/source/settle-worktree.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { decideStaleCreatingRecovery } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';

export interface RecoverStaleWorktreesDeps {
  orgId: string;
  worktrees: RepositoryWorktreePort;
  worktreeEvents: WorktreeEventsPort;
  driver: SourceDriverPort;
  layout: HostFsLayoutPort;
  machineConfig: MachineConfigPort;
}

const LOCAL_RECOVERY_GRACE_MS = 60_000;
const REMOTE_STALE_CREATING_MS = 30 * 60_000;

export async function recoverStaleWorktrees(
  deps: RecoverStaleWorktreesDeps,
  now = new Date(),
): Promise<number> {
  const localHostId = deps.machineConfig.get().id;
  const rows = await deps.worktrees.listCreating(deps.orgId);
  let recovered = 0;
  for (const row of rows) {
    const isLocalHost = row.hostId === localHostId;
    const head = isLocalHost ? await observeHead(deps, row) : null;
    const action = decideStaleCreatingRecovery({
      isLocalHost,
      head,
      ageMs: now.getTime() - Date.parse(row.createdAt),
      localGraceMs: LOCAL_RECOVERY_GRACE_MS,
      remoteStaleMs: REMOTE_STALE_CREATING_MS,
    });
    if (action.kind === 'keep') {
      continue;
    }
    await settleWorktree(
      { worktrees: deps.worktrees, worktreeEvents: deps.worktreeEvents },
      {
        orgId: deps.orgId,
        worktreeId: row.id,
        sourceId: row.sourceId,
        branch: row.branch,
        issueId: row.issueId,
        state: action.kind === 'adopt' ? 'ready' : 'failed',
        lastErrorCode: action.kind === 'fail' ? action.reason : null,
      },
      action.kind === 'adopt' ? { baseCommit: action.head } : {},
      now.toISOString(),
    );
    recovered += 1;
  }
  return recovered;
}

async function observeHead(deps: RecoverStaleWorktreesDeps, row: RepositoryWorktree) {
  try {
    const observation = await deps.driver.observeWorktree(
      {
        bareRepoPath: deps.layout.orgSourceDir(deps.orgId, row.sourceId),
        worktreesRoot: deps.layout.sourceWorktreesDir(deps.orgId, row.sourceId),
      },
      row.id,
    );
    if (!observation.head) {
      return null;
    }
    return observation.branch === row.branch || observation.branch === null
      ? observation.head
      : null;
  } catch {
    return null;
  }
}
