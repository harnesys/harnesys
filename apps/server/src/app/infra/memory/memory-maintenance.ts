import type { Logger } from '@harnesys/brix';
import { MEMORY_ARCHIVE_RETENTION_DAYS } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { packsFromConfig } from '../runtime/agent-definition.mapper.ts';

export function archiveCutoff(nowMs: number): string {
  return new Date(nowMs - MEMORY_ARCHIVE_RETENTION_DAYS * 24 * 3_600_000).toISOString();
}

export async function purgeArchivedFacts(
  executor: OrgExecutor,
  orgId: string,
  beforeIso: string,
): Promise<number> {
  const result = await executor
    .deleteFrom('memory_facts')
    .where('org_id', '=', orgId)
    .where('archived_at', 'is not', null)
    .where('archived_at', '<', beforeIso)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}

export async function purgeExpiredArchivedFacts(
  transactions: OrgTransactionPort,
  orgId: string,
  nowMs: number,
): Promise<number> {
  return transactions.runInTransaction(
    orgId,
    () => purgeArchivedFacts(writeExecutorFor(orgId), orgId, archiveCutoff(nowMs)),
    'memory archived purge',
  );
}

export interface EmbeddingBackfillDeps {
  agents: AgentRegistryPort;
  semantic: AgentSemanticStorePort;
  orgId: string;
  log: Logger;
}

export async function backfillMissingEmbeddings(deps: EmbeddingBackfillDeps): Promise<void> {
  const { agents, semantic, orgId, log } = deps;
  let records: AgentRecord[];
  try {
    records = await agents.list(orgId);
  } catch (err) {
    log.warn({ orgId, err: errorMessage(err) }, 'memory backfill agent list failed');
    return;
  }
  for (const agent of records) {
    if (!packsFromConfig(agent.config)['semantic-memory']) {
      continue;
    }
    try {
      const stats = await semantic.indexStats(orgId, agent.name);
      if (
        stats.model === null ||
        (stats.missing === 0 && stats.stale === 0 && stats.failed === 0)
      ) {
        continue;
      }
      const result = await semantic.reindexAll(orgId, agent.name);
      log.info({ orgId, agentName: agent.name, ...result }, 'memory embedding backfill finished');
    } catch (err) {
      log.warn(
        { orgId, agentName: agent.name, err: errorMessage(err) },
        'memory embedding backfill failed',
      );
    }
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
