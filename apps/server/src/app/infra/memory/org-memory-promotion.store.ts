import { MEMORY_PROMOTE_CANDIDATES_LIMIT, PROMOTION_MARKER } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type {
  PromotionCandidate,
  PromotionDecision,
  PromotionFactRow,
  PromotionPendingInput,
  PromotionPendingSummary,
} from '../../domain/agent/agent-memory.port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export function insertPromotionPending(
  executor: OrgExecutor,
  input: PromotionPendingInput,
): Promise<void> {
  return executor
    .insertInto('memory_promotions')
    .values({
      id: input.id,
      org_id: input.orgId,
      agent_name: input.agentName,
      fact_id: input.factId,
      status: 'pending',
      instruction_block: null,
      created_at: input.createdAt,
      decided_at: null,
      decided_by: null,
    })
    .onConflict((conflict) => conflict.columns(['org_id', 'agent_name', 'fact_id']).doNothing())
    .execute()
    .then(() => undefined);
}

export async function deletePendingPromotionByFact(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  factId: string,
): Promise<void> {
  await executor
    .deleteFrom('memory_promotions')
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('fact_id', '=', factId)
    .where('status', '=', 'pending')
    .execute();
}

export async function pendingPromotions(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
): Promise<PromotionFactRow[]> {
  const rows = await executor
    .selectFrom('memory_promotions')
    .innerJoin('memory_facts', (join) =>
      join
        .onRef('memory_facts.id', '=', 'memory_promotions.fact_id')
        .onRef('memory_facts.org_id', '=', 'memory_promotions.org_id')
        .onRef('memory_facts.agent_name', '=', 'memory_promotions.agent_name'),
    )
    .select([
      'memory_promotions.id',
      'memory_promotions.fact_id',
      'memory_facts.text',
      'memory_promotions.created_at',
    ])
    .where('memory_promotions.org_id', '=', orgId)
    .where('memory_promotions.agent_name', '=', agentName)
    .where('memory_promotions.status', '=', 'pending')
    .where('memory_facts.archived_at', 'is', null)
    .orderBy('memory_promotions.created_at', 'asc')
    .orderBy('memory_promotions.id', 'asc')
    .execute();
  return rows.map((row) => ({
    id: row.id,
    factId: row.fact_id,
    text: row.text,
    createdAt: row.created_at,
  }));
}

export async function pendingPromotionSummary(
  executor: OrgExecutor,
  orgId: string,
): Promise<PromotionPendingSummary[]> {
  const rows = await executor
    .selectFrom('memory_promotions')
    .innerJoin('memory_facts', (join) =>
      join
        .onRef('memory_facts.id', '=', 'memory_promotions.fact_id')
        .onRef('memory_facts.org_id', '=', 'memory_promotions.org_id')
        .onRef('memory_facts.agent_name', '=', 'memory_promotions.agent_name'),
    )
    .select([
      'memory_promotions.agent_name',
      (eb) => eb.fn.countAll<number>().as('count'),
      (eb) => eb.fn.max('memory_promotions.created_at').as('latest_created_at'),
    ])
    .where('memory_promotions.org_id', '=', orgId)
    .where('memory_promotions.status', '=', 'pending')
    .where('memory_facts.archived_at', 'is', null)
    .groupBy('memory_promotions.agent_name')
    .execute();
  return rows.map((row) => ({
    agentName: row.agent_name,
    count: Number(row.count),
    latestCreatedAt: row.latest_created_at ?? '',
  }));
}

export async function promotionCandidates(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  threshold: number,
  limit = MEMORY_PROMOTE_CANDIDATES_LIMIT,
): Promise<PromotionCandidate[]> {
  const rows = await executor
    .selectFrom('memory_facts as fact')
    .leftJoin('memory_promotions as promotion', (join) =>
      join
        .onRef('promotion.fact_id', '=', 'fact.id')
        .onRef('promotion.org_id', '=', 'fact.org_id')
        .onRef('promotion.agent_name', '=', 'fact.agent_name'),
    )
    .select(['fact.id', 'fact.text', 'fact.importance'])
    .where('fact.org_id', '=', orgId)
    .where('fact.agent_name', '=', agentName)
    .where('fact.scope', '=', 'long')
    .where('fact.superseded_by', 'is', null)
    .where('fact.archived_at', 'is', null)
    .where('fact.importance', '>=', threshold)
    .where('promotion.id', 'is', null)
    .orderBy('fact.updated_at', 'desc')
    .orderBy('fact.id', 'asc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({ id: row.id, text: row.text, importance: row.importance }));
}

export interface PromotionDecisionInput {
  orgId: string;
  id: string;
  status: PromotionDecision;
  decidedAt: string;
  decidedBy: string;
  instructionBlock?: string | null;
}

export async function decidePromotion(
  executor: OrgExecutor,
  input: PromotionDecisionInput,
): Promise<boolean> {
  const result = await executor
    .updateTable('memory_promotions')
    .set({
      status: input.status,
      decided_at: input.decidedAt,
      decided_by: input.decidedBy,
      ...(input.instructionBlock === undefined
        ? {}
        : { instruction_block: input.instructionBlock }),
    })
    .where('org_id', '=', input.orgId)
    .where('id', '=', input.id)
    .where('status', '=', 'pending')
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

export async function markFactPromoted(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  factId: string,
  promotedAt: string,
): Promise<void> {
  await executor
    .updateTable('memory_facts')
    .set({ promoted_at: promotedAt })
    .where('id', '=', factId)
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .execute();
}

export async function appendPromotionInstructionBlock(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  block: string,
): Promise<boolean> {
  for (;;) {
    const row = await executor
      .selectFrom('agents')
      .select('instructions')
      .where('org_id', '=', orgId)
      .where('name', '=', agentName)
      .executeTakeFirst();
    if (row === undefined || instructionBlockPresent(row.instructions, block)) {
      return false;
    }
    const next = row.instructions.length === 0 ? block : `${row.instructions}\n\n${block}`;
    const updated = await executor
      .updateTable('agents')
      .set({ instructions: next, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('name', '=', agentName)
      .where('instructions', '=', row.instructions)
      .executeTakeFirst();
    if (Number(updated.numUpdatedRows) > 0) {
      return true;
    }
  }
}

function instructionBlockPresent(instructions: string, block: string): boolean {
  const rest = block.slice(PROMOTION_MARKER.length);
  if (!block.startsWith(PROMOTION_MARKER) || rest.length === 0) {
    return instructions.includes(block);
  }
  const end = rest.indexOf(' ');
  const id = end === -1 ? undefined : rest.slice(0, end);
  return id === undefined
    ? instructions.includes(block)
    : instructions.includes(`${PROMOTION_MARKER}${id} `);
}
