import type { RunLifecycleStore } from 'harnesys';
import { enqueueThreadMessage } from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { recoverIssueExecutionsIfPresent } from './recover-issue-executions.ts';
import { recoverOrphanedRuns } from './recover-orphaned-runs.ts';
import { recoverStaleWorktrees } from './recover-stale-worktrees.ts';
import type { RunStoreSession } from './run-append-context.ts';

export async function recoverOrgRuntimeOnOpen(
  deps: OrgRuntimeDeps,
  session: RunStoreSession,
  runLifecycle: RunLifecycleStore,
): Promise<void> {
  await recoverOrphanedRuns({
    session,
    orgId: deps.orgId,
    lifecycle: runLifecycle,
    enqueueReport: async (input) => {
      await enqueueThreadMessage(deps.transactions, deps.persistence, deps.orgId, input);
    },
    logger: deps.logger,
  });
  await recoverIssueExecutionsIfPresent({
    orgId: deps.orgId,
    executions: deps.issueExecutions,
    lifecycle: runLifecycle,
    journal: deps.journal,
    ...(deps.issueEvents === undefined ? {} : { events: deps.issueEvents }),
  });
  if (deps.worktrees && deps.sourceDriver && deps.worktreeEvents) {
    await recoverStaleWorktrees({
      orgId: deps.orgId,
      worktrees: deps.worktrees,
      worktreeEvents: deps.worktreeEvents,
      driver: deps.sourceDriver,
      machineConfig: deps.machineConfig,
    }).catch((error) => {
      deps.logger?.warn({ error, orgId: deps.orgId }, 'stale worktree recovery failed');
    });
  }
}
