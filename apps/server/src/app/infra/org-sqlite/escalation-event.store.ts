import { Injectable } from '@harnesys/brix';
import {
  EscalationActionKindSchema,
  EscalationEventStateSchema,
  type EscalationSubjectKind,
  EscalationSubjectKindSchema,
} from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  type EscalationClaimInput,
  type EscalationClaimOutcome,
  type EscalationEventFinishInput,
  EscalationEventRepositoryPort,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationEventRecord } from '../../domain/escalation/escalation.ts';
import { EscalationEventsPort } from '../../domain/escalation/escalation-events.port.ts';
import {
  ESCALATION_MAX_ATTEMPTS,
  ESCALATION_STALE_CLAIM_MS,
} from '../../domain/escalation/escalation-policy.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EscalationEventsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type EventRow = Selectable<EscalationEventsTable>;

@Injectable()
export class EscalationEventStore extends EscalationEventRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly events?: EscalationEventsPort,
  ) {
    super();
  }

  async claim(input: EscalationClaimInput): Promise<EscalationClaimOutcome> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        const eventId = crypto.randomUUID();
        const inserted = await executor
          .insertInto('escalation_events')
          .values({
            id: eventId,
            org_id: input.orgId,
            policy_id: input.policy.id,
            policy_name: input.policy.name,
            step_id: input.step.id,
            step_position: input.step.position,
            subject_kind: input.subjectKind,
            subject_id: input.subjectId,
            anchor_at: input.anchorAt,
            state: 'claimed',
            attempts: 1,
            action_kind: input.step.action.kind,
            target_actor_id: null,
            detail: null,
            last_error: null,
            claimed_at: input.now,
            finished_at: null,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'step_id', 'subject_kind', 'subject_id', 'anchor_at'])
              .doNothing(),
          )
          .returningAll()
          .executeTakeFirst();
        if (inserted !== undefined) {
          return { outcome: 'claimed', event: toEvent(inserted) };
        }
        const existing = await this.findClaim(executor, input);
        if (existing === null) {
          throw new Error(
            `escalation claim ${input.step.id}/${input.subjectId}/${input.anchorAt} conflicted without a row`,
          );
        }
        if (existing.state !== 'claimed') {
          return { outcome: 'finished', event: null };
        }
        const staleBefore = new Date(
          Date.parse(input.now) - ESCALATION_STALE_CLAIM_MS,
        ).toISOString();
        if (existing.claimed_at > staleBefore) {
          return { outcome: 'already-claimed', event: null };
        }
        if (existing.attempts >= ESCALATION_MAX_ATTEMPTS) {
          await this.failStale(executor, existing, input.now);
          return { outcome: 'stale-exhausted', event: null };
        }
        const retried = await executor
          .updateTable('escalation_events')
          .set({ attempts: existing.attempts + 1, claimed_at: input.now })
          .where('org_id', '=', input.orgId)
          .where('id', '=', existing.id)
          .where('state', '=', 'claimed')
          .where('claimed_at', '=', existing.claimed_at)
          .returningAll()
          .executeTakeFirst();
        return retried === undefined
          ? { outcome: 'already-claimed', event: null }
          : { outcome: 'retried', event: toEvent(retried) };
      },
      'escalation claim',
    );
  }

  async finish(input: EscalationEventFinishInput): Promise<EscalationEventRecord | null> {
    const finished = await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const row = await writeExecutorFor(input.orgId)
          .updateTable('escalation_events')
          .set({
            state: input.state,
            target_actor_id: input.targetActorId,
            detail: input.detail,
            last_error: input.lastError,
            finished_at: input.now,
          })
          .where('org_id', '=', input.orgId)
          .where('id', '=', input.eventId)
          .where('state', '=', 'claimed')
          .where('claimed_at', '=', input.claimedAt)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : toEvent(row);
      },
      'escalation finish',
    );
    if (finished !== null) {
      this.events?.emit(input.orgId, { type: 'finished', event: finished });
    }
    return finished;
  }

  async listBySubject(
    orgId: string,
    subjectKind: EscalationSubjectKind,
    subjectId: string,
    limit: number,
  ): Promise<EscalationEventRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('escalation_events')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('subject_kind', '=', subjectKind)
      .where('subject_id', '=', subjectId)
      .orderBy('claimed_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map(toEvent);
  }

  private async findClaim(
    executor: OrgExecutor,
    input: EscalationClaimInput,
  ): Promise<EventRow | null> {
    const row = await executor
      .selectFrom('escalation_events')
      .selectAll()
      .where('org_id', '=', input.orgId)
      .where('step_id', '=', input.step.id)
      .where('subject_kind', '=', input.subjectKind)
      .where('subject_id', '=', input.subjectId)
      .where('anchor_at', '=', input.anchorAt)
      .executeTakeFirst();
    return row ?? null;
  }

  private async failStale(executor: OrgExecutor, existing: EventRow, now: string): Promise<void> {
    await executor
      .updateTable('escalation_events')
      .set({ state: 'failed', last_error: 'stale-claim', finished_at: now })
      .where('org_id', '=', existing.org_id)
      .where('id', '=', existing.id)
      .where('state', '=', 'claimed')
      .where('claimed_at', '=', existing.claimed_at)
      .execute();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toEvent(row: EventRow): EscalationEventRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    policyId: row.policy_id,
    policyName: row.policy_name,
    stepId: row.step_id,
    stepPosition: row.step_position,
    subjectKind: EscalationSubjectKindSchema.parse(row.subject_kind),
    subjectId: row.subject_id,
    anchorAt: row.anchor_at,
    state: EscalationEventStateSchema.parse(row.state),
    attempts: row.attempts,
    actionKind: EscalationActionKindSchema.parse(row.action_kind),
    targetActorId: row.target_actor_id,
    detail: row.detail,
    lastError: row.last_error,
    claimedAt: row.claimed_at,
    finishedAt: row.finished_at,
  };
}
