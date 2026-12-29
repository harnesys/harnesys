import type { Logger } from '@harnesys/brix';
import type { UsagePurpose } from '@harnesys/contracts';
import type { PendingSessionEvent } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import {
  type NormalizedUsage,
  normalizeUsage,
  type UsageCost,
} from '../../application/usage/pricing.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { costOfUsage } from '../usage/usage-cost.ts';
import { writeUsageRow } from '../usage/usage-ledger.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface RunAttribution {
  agentId: string | null;
  userId: string | null;
  threadId: string | null;
  purpose: string | null;
}

export async function prepareUsageEvents(input: {
  executor: OrgExecutor;
  orgId: string;
  runId: string;
  threadId: string;
  events: PendingSessionEvent[];
  logger?: Logger;
}): Promise<PendingSessionEvent[]> {
  const { executor, orgId, runId, threadId, events, logger } = input;
  if (!events.some((event) => event.type === 'model.usage')) {
    return events;
  }
  const run = await runOf(executor, orgId, runId);
  const prepared: PendingSessionEvent[] = [];
  for (const event of events) {
    if (event.type !== 'model.usage') {
      prepared.push(event);
      continue;
    }
    const usage = normalizeUsage(event.usage);
    const model = event.usage.model ?? '';
    const modelId = event.usage.modelId ?? null;
    const cost = await costOf(executor, {
      orgId: run.orgId,
      model,
      modelId,
      usage,
    });
    await recordUsage(
      executor,
      {
        runId,
        orgId: run.orgId,
        run,
        threadId,
        event,
        model,
        modelId,
        usage,
        cost,
      },
      logger,
    );
    prepared.push({ ...event, costUsd: cost.costUsd, pricingSource: cost.pricingSource });
  }
  return prepared;
}

async function costOf(
  executor: OrgExecutor,
  input: { orgId: string; model: string; modelId: string | null; usage: NormalizedUsage },
): Promise<UsageCost> {
  return await costOfUsage(executor, input);
}

async function recordUsage(
  executor: OrgExecutor,
  input: {
    runId: string;
    orgId: string;
    run: RunAttribution & { orgId: string };
    threadId: string;
    event: Extract<PendingSessionEvent, { type: 'model.usage' }>;
    model: string;
    modelId: string | null;
    usage: NormalizedUsage;
    cost: UsageCost;
  },
  logger?: Logger,
): Promise<void> {
  try {
    const idempotencyKey = idempotencyKeyOf(input.runId, input.event);
    await writeUsageRow(executor, {
      id: crypto.randomUUID(),
      orgId: input.orgId,
      ts: input.event.usage.startedAt ?? new Date().toISOString(),
      threadId: input.run.threadId ?? input.threadId,
      userId: input.run.userId,
      agentId: input.event.agentId ?? input.run.agentId,
      runId: input.runId,
      model: input.model,
      modelId: input.modelId,
      inputTokens: input.usage.inputTokens,
      outputTokens: input.usage.outputTokens,
      cacheReadTokens: input.usage.cacheReadTokens,
      cacheWriteTokens: input.usage.cacheWriteTokens,
      reasoningTokens: input.usage.reasoningTokens,
      images: input.usage.images,
      durationMs: input.event.usage.durationMs ?? null,
      kind: input.event.kind ?? 'chat',
      purpose: input.event.purpose ?? defaultPurposeOf(input.run.purpose),
      status: 'ok',
      cost: input.cost,
      idempotencyKey,
    });
  } catch (error) {
    logger?.warn(
      {
        orgId: input.orgId,
        runId: input.runId,
        model: input.model,
        purpose: input.event.purpose,
        error: error instanceof Error ? error.message : String(error),
      },
      'usage ledger write failed',
    );
  }
}

function defaultPurposeOf(runPurpose: string | null): UsagePurpose {
  return runPurpose === 'compact' ? 'run.compact' : 'run.chat';
}

function idempotencyKeyOf(
  runId: string,
  event: Extract<PendingSessionEvent, { type: 'model.usage' }> & {
    clientEventId?: string;
    engSeq?: number;
  },
): string | null {
  if (event.engSeq !== undefined) {
    return `${runId}:eng:${event.engSeq}`;
  }
  if (event.clientEventId !== undefined) {
    return `${runId}:client:${event.clientEventId}`;
  }
  const seq = (event as { seq?: number }).seq;
  if (seq !== undefined && seq > 0) {
    return `${runId}:seq:${seq}`;
  }
  return null;
}

async function runOf(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
): Promise<RunAttribution & { orgId: string }> {
  const run = await executor
    .selectFrom('runs')
    .select(['agent_id', 'started_by_user_id', 'thread_id', 'purpose', 'org_id'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return {
    agentId: run?.agent_id ?? null,
    userId: run?.started_by_user_id ?? null,
    threadId: run?.thread_id ?? null,
    purpose: run?.purpose ?? null,
    orgId: run?.org_id ?? orgId,
  };
}
