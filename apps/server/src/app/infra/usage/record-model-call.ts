import type { Logger } from '@harnesys/brix';
import { normalizeUsage } from '../../application/usage/pricing.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { ModelCallEntry } from '../../domain/usage/model-call-ledger.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { costOfUsage } from './usage-cost.ts';
import { writeUsageRow } from './usage-ledger.ts';

export interface ModelCallRecorderDeps {
  provider: PersistenceProvider;
  logger: Logger;
}

export async function recordModelCall(
  deps: ModelCallRecorderDeps,
  orgId: string,
  entry: ModelCallEntry,
): Promise<void> {
  const usage = normalizeUsage(entry.usage);
  try {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await deps.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const cost = await costOfUsage(executor, {
          orgId,
          model: entry.model,
          modelId: entry.modelId ?? null,
          usage: entry.usage,
        });
        await writeUsageRow(executor, {
          id: entry.id ?? crypto.randomUUID(),
          orgId,
          ts: new Date().toISOString(),
          threadId: entry.threadId ?? null,
          userId: null,
          agentId: entry.agentId ?? null,
          runId: entry.runId ?? null,
          model: entry.model,
          modelId: entry.modelId ?? null,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cacheReadTokens: usage.cacheReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
          reasoningTokens: usage.reasoningTokens,
          images: usage.images,
          durationMs: entry.durationMs ?? null,
          kind: entry.kind,
          purpose: entry.purpose,
          status: entry.status,
          cost,
          idempotencyKey: null,
        });
      },
      'usage ledger record',
    );
  } catch (error) {
    deps.logger.warn(
      {
        orgId,
        kind: entry.kind,
        purpose: entry.purpose,
        error: error instanceof Error ? error.message : String(error),
      },
      'model call ledger write failed',
    );
  }
}
