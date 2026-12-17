import { EvalInvalidState, EvalParticipantNotFound } from '../../domain/eval/eval.error.ts';
import type {
  AddEvalParticipantInput,
  EvalBenchAggregate,
  EvalParticipantTarget,
  UpdateEvalParticipantInput,
} from '../../domain/eval/eval-bench.ts';
import { EvalVariantNotFound } from '../../domain/eval/eval-lab.error.ts';
import {
  assertCanAddParticipant,
  assertCanRemoveParticipant,
  assertCanUpdateParticipant,
} from '../../domain/eval/eval-policy.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { lockRow } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import {
  countRunsForParticipant,
  type EvalStoreDeps,
  loadBenchRecord,
  loadParticipants,
  loadRequiredBenchAggregate,
  recomputeBenchStatus,
} from './eval-bench.store.queries.ts';

function participantTargetColumns(target: EvalParticipantTarget) {
  if (target.kind === 'agent') {
    return {
      agent_id: target.agentId,
      runner_id: null,
      variant_id: null,
      model: null,
      effort: null,
      variant: null,
    };
  }
  if (target.kind === 'variant') {
    return {
      agent_id: null,
      runner_id: null,
      variant_id: target.variantId,
      model: null,
      effort: null,
      variant: null,
    };
  }
  return {
    agent_id: null,
    runner_id: target.runnerId,
    variant_id: null,
    model: target.model ?? null,
    effort: target.effort ?? null,
    variant: target.variant ?? null,
  };
}

export async function addEvalParticipant(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: AddEvalParticipantInput,
): Promise<EvalBenchAggregate> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      await lockVariantTarget(executor, session, orgId, input.target);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const participants = await loadParticipants(executor, orgId, benchId);
      assertCanAddParticipant(bench, participants, input.target);
      const position = participants.reduce((max, item) => Math.max(max, item.position), -1) + 1;
      try {
        await executor
          .insertInto('eval_participants')
          .values({
            org_id: orgId,
            id: input.id,
            bench_id: benchId,
            position,
            kind: input.target.kind,
            ...participantTargetColumns(input.target),
            label: input.label,
            created_at: input.createdAt,
          })
          .execute();
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new EvalInvalidState('participant_conflict', { benchId });
        }
        throw error;
      }
      await recomputeBenchStatus(executor, orgId, bench, input.createdAt);
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval add participant',
  );
}

async function lockVariantTarget(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  target: EvalParticipantTarget,
): Promise<void> {
  if (target.kind !== 'variant') {
    return;
  }
  const variant = await lockRow(
    executor
      .selectFrom('eval_variants')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', target.variantId),
    session,
  ).executeTakeFirst();
  if (variant === undefined) {
    throw new EvalVariantNotFound(target.variantId);
  }
}

export async function removeEvalParticipant(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalBenchAggregate> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const participants = await loadParticipants(executor, orgId, benchId);
      const participant = participants.find((item) => item.id === participantId);
      if (participant === undefined) {
        throw new EvalParticipantNotFound(participantId);
      }
      const runCount = await countRunsForParticipant(executor, orgId, benchId, participantId);
      assertCanRemoveParticipant(bench, participant, runCount);
      await executor
        .deleteFrom('eval_trials')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .where('participant_id', '=', participantId)
        .execute();
      await executor
        .deleteFrom('eval_participants')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .where('id', '=', participantId)
        .execute();
      await recomputeBenchStatus(executor, orgId, bench, new Date().toISOString());
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval remove participant',
  );
}

export async function updateEvalParticipant(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  participantId: string,
  input: UpdateEvalParticipantInput,
): Promise<EvalBenchAggregate> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      await lockVariantTarget(executor, session, orgId, input.target);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const participants = await loadParticipants(executor, orgId, benchId);
      const participant = participants.find((item) => item.id === participantId);
      if (participant === undefined) {
        throw new EvalParticipantNotFound(participantId);
      }
      const runCount = await countRunsForParticipant(executor, orgId, benchId, participantId);
      assertCanUpdateParticipant(bench, participant, runCount, input.target);
      await executor
        .updateTable('eval_participants')
        .set({
          kind: input.target.kind,
          ...participantTargetColumns(input.target),
          label: input.label,
        })
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .where('id', '=', participantId)
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval update participant',
  );
}
