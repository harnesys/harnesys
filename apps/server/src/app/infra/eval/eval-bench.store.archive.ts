import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { assertCanArchiveBench } from '../../domain/eval/eval-policy.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import {
  type EvalStoreDeps,
  loadBenchRecord,
  loadRequiredBenchAggregate,
} from './eval-bench.store.queries.ts';

export async function setEvalBenchArchived(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  archived: boolean,
): Promise<EvalBenchAggregate> {
  const now = new Date().toISOString();
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const currentlyArchived = (bench.archivedAt ?? null) !== null;
      if (currentlyArchived === archived) {
        return await loadRequiredBenchAggregate(executor, orgId, benchId);
      }
      if (archived) {
        assertCanArchiveBench(bench);
      }
      await executor
        .updateTable('eval_benches')
        .set({
          archived_at: archived ? now : null,
          updated_at: now,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', benchId)
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    archived ? 'eval archive bench' : 'eval unarchive bench',
  );
}
