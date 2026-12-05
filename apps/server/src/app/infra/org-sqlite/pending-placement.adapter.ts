import { Injectable } from '@harnesys/brix';
import { type Kysely, type Selectable, sql, type Transaction } from 'kysely';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import {
  type PendingPlacement,
  type PendingPlacementPayload,
  type PlacementTriggerKind,
  upsertPendingPlacement,
} from '../../domain/fleet/pending-placement.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { scopeByOrg } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, PendingPlacementsTable } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type PendingPlacementRow = Pick<
  Selectable<PendingPlacementsTable>,
  | 'run_id'
  | 'thread_id'
  | 'profile_id'
  | 'config_revision'
  | 'created_at'
  | 'last_reason'
  | 'attempt'
  | 'priority'
  | 'trigger_kind'
  | 'trigger_id'
  | 'expires_at'
  | 'environment'
  | 'payload_json'
  | 'last_candidates_json'
  | 'claimed_by'
  | 'claimed_at'
  | 'claim_expires_at'
>;

const PLACEMENT_COLUMNS = [
  'run_id',
  'thread_id',
  'profile_id',
  'config_revision',
  'created_at',
  'last_reason',
  'attempt',
  'priority',
  'trigger_kind',
  'trigger_id',
  'expires_at',
  'environment',
  'payload_json',
  'last_candidates_json',
  'claimed_by',
  'claimed_at',
  'claim_expires_at',
] as const;

const PLACEMENT_UPDATE_COLUMNS = [
  'thread_id',
  'profile_id',
  'config_revision',
  'created_at',
  'last_reason',
  'attempt',
  'priority',
  'trigger_kind',
  'trigger_id',
  'expires_at',
  'environment',
  'payload_json',
  'last_candidates_json',
] as const;

@Injectable()
export class PendingPlacementAdapter extends PendingPlacementPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async upsert(row: PendingPlacement): Promise<PendingPlacement> {
    return await orgTransactions().runInTransaction(
      row.orgId,
      async () => {
        const session = await this.provider.openOrg(row.orgId);
        const executor = writeExecutorFor(row.orgId);
        const existingRow = await this.findRow(session, executor, row.orgId, row.runId);
        const existing = existingRow ? toRecord(row.orgId, existingRow) : null;
        const next = upsertPendingPlacement(existing, row);
        const values = toInsert(next);
        if (session.dialect === 'postgres') {
          await executor
            .insertInto('pending_placements')
            .values({
              org_id: row.orgId,
              ...values,
              claimed_by: null,
              claimed_at: null,
              claim_expires_at: null,
            })
            .onConflict((conflict) =>
              conflict.columns(['org_id', 'run_id']).doUpdateSet(placementUpdateSet(values)),
            )
            .execute();
        } else {
          await sql`INSERT INTO pending_placements (
            run_id, thread_id, profile_id, config_revision, created_at, last_reason, attempt,
            priority, trigger_kind, trigger_id, expires_at, environment, payload_json,
            last_candidates_json, claimed_by, claimed_at, claim_expires_at
          ) VALUES (
            ${values.run_id}, ${values.thread_id}, ${values.profile_id}, ${values.config_revision},
            ${values.created_at}, ${values.last_reason}, ${values.attempt}, ${values.priority},
            ${values.trigger_kind}, ${values.trigger_id}, ${values.expires_at}, ${values.environment},
            ${values.payload_json}, ${values.last_candidates_json}, NULL, NULL, NULL
          )
          ON CONFLICT(run_id) DO UPDATE SET
            thread_id = excluded.thread_id,
            profile_id = excluded.profile_id,
            config_revision = excluded.config_revision,
            created_at = excluded.created_at,
            last_reason = excluded.last_reason,
            attempt = excluded.attempt,
            priority = excluded.priority,
            trigger_kind = excluded.trigger_kind,
            trigger_id = excluded.trigger_id,
            expires_at = excluded.expires_at,
            environment = excluded.environment,
            payload_json = excluded.payload_json,
            last_candidates_json = excluded.last_candidates_json`.execute(executor);
        }
        const saved = await this.findRow(session, executor, row.orgId, row.runId);
        return saved ? toRecord(row.orgId, saved) : next;
      },
      'placement upsert',
    );
  }

  async findByRun(orgId: string, runId: string): Promise<PendingPlacement | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const row = await this.findRow(session, writeExecutorFor(orgId), orgId, runId);
        return row ? toRecord(orgId, row) : null;
      },
      'placement find by run',
    );
  }

  async listByOrg(orgId: string): Promise<PendingPlacement[]> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('pending_placements')
      .select(PLACEMENT_COLUMNS);
    const query = scopeByOrg(base, session, orgId);
    const rows = await query.execute();
    return rows.map((row) => toRecord(orgId, row));
  }

  async listByProfile(orgId: string, profileId: string): Promise<PendingPlacement[]> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('pending_placements')
      .select(PLACEMENT_COLUMNS)
      .where('profile_id', '=', profileId);
    const query = scopeByOrg(base, session, orgId);
    const rows = await query.execute();
    return rows.map((row) => toRecord(orgId, row));
  }

  async claim(
    orgId: string,
    runId: string,
    owner: string,
    nowIso: string,
    claimExpiresAt: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .updateTable('pending_placements')
          .set({ claimed_by: owner, claimed_at: nowIso, claim_expires_at: claimExpiresAt })
          .where('run_id', '=', runId)
          .where((eb) =>
            eb.or([
              eb('claimed_by', 'is', null),
              eb('claimed_at', 'is', null),
              eb('claim_expires_at', '<=', nowIso),
            ]),
          );
        const query = scopeByOrg(base, session, orgId);
        const claimed = await query.returning('run_id').executeTakeFirst();
        return claimed !== undefined;
      },
      'placement claim',
    );
  }

  async release(orgId: string, runId: string, owner: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .updateTable('pending_placements')
          .set({ claimed_by: null, claimed_at: null, claim_expires_at: null })
          .where('run_id', '=', runId)
          .where('claimed_by', '=', owner);
        const query = scopeByOrg(base, session, orgId);
        await query.execute();
      },
      'placement release',
    );
  }

  async removeClaimed(orgId: string, runId: string, owner: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .deleteFrom('pending_placements')
          .where('run_id', '=', runId)
          .where('claimed_by', '=', owner);
        const query = scopeByOrg(base, session, orgId);
        const removed = await query.returning('run_id').execute();
        return removed.length > 0;
      },
      'placement remove claimed',
    );
  }

  async remove(orgId: string, runId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor.deleteFrom('pending_placements').where('run_id', '=', runId);
        const query = scopeByOrg(base, session, orgId);
        await query.execute();
      },
      'placement remove',
    );
  }

  async updateReason(
    orgId: string,
    runId: string,
    input: {
      lastReason: string;
      attempt: number;
      configRevision: number;
      lastCandidatesJson: string;
    },
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .updateTable('pending_placements')
          .set({
            last_reason: input.lastReason,
            attempt: input.attempt,
            config_revision: input.configRevision,
            last_candidates_json: input.lastCandidatesJson,
          })
          .where('run_id', '=', runId);
        const query = scopeByOrg(base, session, orgId);
        await query.execute();
      },
      'placement update reason',
    );
  }

  private async findRow(
    session: OrgSession,
    executor: OrgExecutor,
    orgId: string,
    runId: string,
  ): Promise<PendingPlacementRow | undefined> {
    const base = executor
      .selectFrom('pending_placements')
      .select(PLACEMENT_COLUMNS)
      .where('run_id', '=', runId);
    const query = scopeByOrg(base, session, orgId);
    return await query.executeTakeFirst();
  }
}

function placementUpdateSet(values: ReturnType<typeof toInsert>) {
  return {
    thread_id: values.thread_id,
    profile_id: values.profile_id,
    config_revision: values.config_revision,
    created_at: values.created_at,
    last_reason: values.last_reason,
    attempt: values.attempt,
    priority: values.priority,
    trigger_kind: values.trigger_kind,
    trigger_id: values.trigger_id,
    expires_at: values.expires_at,
    environment: values.environment,
    payload_json: values.payload_json,
    last_candidates_json: values.last_candidates_json,
  } satisfies Record<(typeof PLACEMENT_UPDATE_COLUMNS)[number], string | number | null>;
}

function toInsert(row: PendingPlacement) {
  return {
    run_id: row.runId,
    thread_id: row.threadId,
    profile_id: row.profileId,
    config_revision: row.configRevision,
    created_at: row.createdAt,
    last_reason: row.lastReason,
    attempt: row.attempt,
    priority: row.priority,
    trigger_kind: row.trigger.kind,
    trigger_id: row.trigger.id,
    expires_at: row.expiresAt,
    environment: row.environmentJson ?? null,
    payload_json: JSON.stringify(row.payload),
    last_candidates_json: row.lastCandidatesJson,
  };
}

function toRecord(orgId: string, row: PendingPlacementRow): PendingPlacement {
  return {
    runId: row.run_id,
    orgId,
    threadId: row.thread_id,
    profileId: row.profile_id,
    configRevision: row.config_revision,
    createdAt: row.created_at,
    lastReason: row.last_reason,
    attempt: row.attempt,
    priority: row.priority,
    trigger: {
      kind: row.trigger_kind as PlacementTriggerKind,
      id: row.trigger_id,
    },
    expiresAt: row.expires_at,
    environmentJson: row.environment,
    payload: parsePayload(row.payload_json),
    lastCandidatesJson: row.last_candidates_json,
  };
}

function parsePayload(raw: string): PendingPlacementPayload {
  try {
    const parsed = JSON.parse(raw) as PendingPlacementPayload;
    if (!parsed || typeof parsed.agentId !== 'string' || typeof parsed.text !== 'string') {
      return { agentId: '', text: '' };
    }
    return parsed;
  } catch {
    return { agentId: '', text: '' };
  }
}
