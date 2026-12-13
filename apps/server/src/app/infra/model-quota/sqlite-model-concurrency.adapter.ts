import type {
  ModelConcurrencyAdmission,
  ModelConcurrencyCounters,
  ModelConcurrencyPort,
  ModelConcurrencySnapshot,
} from 'harnesys';
import {
  emptyModelConcurrencyState,
  grantModelConcurrency,
  type ModelConcurrencyLease,
  type ModelConcurrencyState,
  pruneModelConcurrency,
  releaseModelConcurrency,
} from 'harnesys';
import { sql } from 'kysely';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { MODEL_CONCURRENCY_OWNER_ID } from './model-concurrency-owner.ts';

interface LeaseRow {
  lease_id: string;
  provider_key: string;
  model_key: string;
  expires_at: string;
}

export class SqliteModelConcurrency implements ModelConcurrencyPort {
  private readonly state: ModelConcurrencyState = emptyModelConcurrencyState();
  private loading: Promise<void> | undefined;
  private closed = false;

  constructor(
    private readonly orgId: string,
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async acquire(counters: ModelConcurrencyCounters): Promise<ModelConcurrencyAdmission> {
    this.assertOpen();
    await this.ensureLoaded();
    const nowMs = Date.now();
    pruneModelConcurrency(this.state, nowMs);
    const leaseId = `${this.orgId}-concurrency-${crypto.randomUUID()}`;
    const grant = grantModelConcurrency({ state: this.state, counters, leaseId, nowMs });
    const lease = grant.lease;
    if (lease === undefined) {
      return grant.admission;
    }
    try {
      await this.withExecutor(async (executor) => {
        await deleteExpired(executor, this.orgId, new Date(nowMs).toISOString());
        await insertLease(executor, this.orgId, leaseId, lease);
      });
    } catch (error) {
      releaseModelConcurrency(this.state, leaseId);
      throw error;
    }
    return grant.admission;
  }

  async release(leaseId: string): Promise<void> {
    this.assertOpen();
    await this.ensureLoaded();
    releaseModelConcurrency(this.state, leaseId);
    await this.withExecutor((executor) => deleteLease(executor, this.orgId, leaseId));
  }

  async snapshot(): Promise<ModelConcurrencySnapshot> {
    this.assertOpen();
    await this.ensureLoaded();
    const nowIso = new Date().toISOString();
    let rows: LeaseRow[] = [];
    await this.withExecutor(async (executor) => {
      await deleteExpired(executor, this.orgId, nowIso);
      rows = await liveLeases(executor, this.orgId, nowIso);
    });
    pruneModelConcurrency(this.state, Date.parse(nowIso));
    return { provider: countsOf(rows, 'provider_key'), model: countsOf(rows, 'model_key') };
  }

  dispose(): void {
    this.closed = true;
    this.state.leases.clear();
    this.loading = undefined;
  }

  private ensureLoaded(): Promise<void> {
    if (this.loading === undefined) {
      this.loading = this.loadLeases().catch((error: unknown) => {
        this.loading = undefined;
        throw error;
      });
    }
    return this.loading;
  }

  private async loadLeases(): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.withExecutor(async (executor) => {
      await sql`
        DELETE FROM model_concurrency_leases
        WHERE org_id = ${this.orgId}
          AND (owner_id <> ${MODEL_CONCURRENCY_OWNER_ID} OR expires_at <= ${nowIso})
      `.execute(executor);
      for (const row of await liveLeases(executor, this.orgId, nowIso)) {
        this.state.leases.set(row.lease_id, {
          providerKey: row.provider_key,
          modelKey: row.model_key,
          expiresAt: Date.parse(row.expires_at),
        });
      }
    });
  }

  private async withExecutor(work: (executor: OrgExecutor) => Promise<void>): Promise<void> {
    await this.transactions.runInTransaction(this.orgId, async () => {
      this.assertOpen();
      await this.provider.openOrg(this.orgId);
      await work(writeExecutorFor(this.orgId));
    });
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error(`model concurrency store for org ${this.orgId} is closed`);
    }
  }
}

async function liveLeases(
  executor: OrgExecutor,
  orgId: string,
  nowIso: string,
): Promise<LeaseRow[]> {
  const result = await sql<LeaseRow>`
    SELECT lease_id, provider_key, model_key, expires_at
    FROM model_concurrency_leases
    WHERE org_id = ${orgId} AND expires_at > ${nowIso}
  `.execute(executor);
  return result.rows;
}

function countsOf(
  rows: readonly LeaseRow[],
  column: 'provider_key' | 'model_key',
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row[column], (counts.get(row[column]) ?? 0) + 1);
  }
  return counts;
}

async function deleteExpired(executor: OrgExecutor, orgId: string, nowIso: string): Promise<void> {
  await sql`
    DELETE FROM model_concurrency_leases
    WHERE org_id = ${orgId} AND expires_at <= ${nowIso}
  `.execute(executor);
}

async function insertLease(
  executor: OrgExecutor,
  orgId: string,
  leaseId: string,
  lease: ModelConcurrencyLease,
): Promise<void> {
  const expiresAt = new Date(lease.expiresAt).toISOString();
  await sql`
    INSERT INTO model_concurrency_leases (org_id, owner_id, lease_id, provider_key, model_key, expires_at)
    VALUES (${orgId}, ${MODEL_CONCURRENCY_OWNER_ID}, ${leaseId}, ${lease.providerKey}, ${lease.modelKey}, ${expiresAt})
  `.execute(executor);
}

async function deleteLease(executor: OrgExecutor, orgId: string, leaseId: string): Promise<void> {
  await sql`
    DELETE FROM model_concurrency_leases
    WHERE org_id = ${orgId} AND lease_id = ${leaseId}
  `.execute(executor);
}
