import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import type { OrgDataPackContext, PlannedSource } from './org-data-pack.types.ts';

const execFileAsync = promisify(execFile);

export async function repairWorktrees(
  ctx: OrgDataPackContext,
  orgId: string,
  plans: Map<string, PlannedSource>,
): Promise<void> {
  for (const plan of plans.values()) {
    if (plan.entry.kind !== 'git' || plan.worktrees.size === 0) {
      continue;
    }
    const paths = [...plan.worktrees.values()];
    try {
      await execFileAsync('git', ['-C', plan.root, 'worktree', 'repair', ...paths]);
    } catch (error) {
      ctx.logger.warn(
        {
          orgId,
          sourceId: plan.entry.sourceId,
          error: error instanceof Error ? error.message : String(error),
        },
        'git worktree repair failed after restore',
      );
      await failWorktrees(ctx, orgId, [...plan.worktrees.keys()]);
    }
  }
}

async function failWorktrees(
  ctx: OrgDataPackContext,
  orgId: string,
  worktreeIds: string[],
): Promise<void> {
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await ctx.persistence.openOrg(orgId);
      const db = writeExecutorFor(orgId);
      for (const id of worktreeIds) {
        await db
          .updateTable('repository_worktrees')
          .set({
            state: 'failed',
            last_error_code: 'WORKTREE_REPAIR_FAILED',
            updated_at: new Date().toISOString(),
          })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      }
    },
    'org backup worktree repair failure',
  );
}
