import type { MemoryScopeId, SemanticRemoveInput } from 'harnesys';
import { orgTransactions } from '../../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { targetRowOf } from './org-semantic.facts.ts';

export async function removeFact(
  provider: PersistenceProvider,
  scopeId: MemoryScopeId,
  input: SemanticRemoveInput,
): Promise<boolean> {
  return await orgTransactions().runInTransaction(
    scopeId.orgId,
    async () => {
      const session = await provider.openOrg(scopeId.orgId);
      const executor = writeExecutorFor(scopeId.orgId);
      const row = await targetRowOf(kyselyExecutorFor(scopeId.orgId, session), scopeId, input, {
        includeArchived: true,
      });
      if (row === null) {
        return false;
      }
      if (input.purge === true) {
        await executor
          .deleteFrom('memory_facts')
          .where('id', '=', row.id)
          .where('org_id', '=', scopeId.orgId)
          .where('agent_name', '=', scopeId.agentName)
          .execute();
        return true;
      }
      if (row.archived_at !== null) {
        return false;
      }
      await executor
        .updateTable('memory_facts')
        .set({ archived_at: new Date().toISOString() })
        .where('id', '=', row.id)
        .where('org_id', '=', scopeId.orgId)
        .where('agent_name', '=', scopeId.agentName)
        .execute();
      return true;
    },
    'fact archive',
  );
}
