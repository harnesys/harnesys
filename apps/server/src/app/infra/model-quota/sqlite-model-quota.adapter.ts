import type { ModelQuotaPort, ModelRateLimits, QuotaAdmission } from 'harnesys';
import {
  admitQuota,
  type QuotaBucket,
  type QuotaBucketState,
  type QuotaKeyState,
  type QuotaReservation,
  type QuotaState,
  settleQuota,
} from 'harnesys';
import { sql } from 'kysely';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

const PENDING_SCOPES_MAX = 64;

export class SqliteModelQuota implements ModelQuotaPort {
  private readonly state = new Map<string, QuotaKeyState>();
  private readonly pendingByScope = new Map<string, Map<string, QuotaKeyState>>();
  private seq = 0;
  private closed = false;

  constructor(
    private readonly orgId: string,
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {}

  dispose(): void {
    this.closed = true;
    this.state.clear();
    this.pendingByScope.clear();
  }

  async admit(key: string, limits: ModelRateLimits, estTokens: number): Promise<QuotaAdmission> {
    this.assertOpen();
    this.seq += 1;
    const reservationId = `${this.orgId}-quota-${this.seq}`;
    const now = Date.now();
    const scopeId = this.activeScopeId();
    let committed: QuotaKeyState | undefined;
    const admission = await this.transactions.runInTransaction(this.orgId, async () => {
      this.assertOpen();
      const keyState = await this.stateOf(key, scopeId);
      const admission = admitQuota(
        { state: stateWith(key, keyState), key, limits, estTokens, reservationId },
        now,
      );
      await this.persistKey(key, keyState);
      if (scopeId === undefined) {
        committed = keyState;
      } else {
        this.stagePending(scopeId, key, keyState);
      }
      return admission;
    });
    if (committed !== undefined && !this.closed) {
      this.state.set(key, committed);
    }
    return admission;
  }

  async settle(key: string, reservation: string, actualTokens: number | undefined): Promise<void> {
    this.assertOpen();
    const scopeId = this.activeScopeId();
    let committed: QuotaKeyState | undefined;
    await this.transactions.runInTransaction(this.orgId, async () => {
      this.assertOpen();
      const keyState = await this.stateOf(key, scopeId);
      settleQuota(stateWith(key, keyState), key, reservation, actualTokens);
      await this.persistKey(key, keyState);
      if (scopeId === undefined) {
        committed = keyState;
      } else {
        this.stagePending(scopeId, key, keyState);
      }
    });
    if (committed !== undefined && !this.closed) {
      this.state.set(key, committed);
    }
  }

  private activeScopeId(): string | undefined {
    const scope = currentTransactionScope();
    return scope !== undefined && scope.orgId === this.orgId ? scope.scopeId : undefined;
  }

  private async stateOf(key: string, scopeId: string | undefined): Promise<QuotaKeyState> {
    const scoped = scopeId === undefined ? undefined : this.pendingByScope.get(scopeId)?.get(key);
    const cached = scoped ?? this.state.get(key);
    return cached === undefined ? await this.loadKeyState(key) : cloneKeyState(cached);
  }

  private async loadKeyState(key: string): Promise<QuotaKeyState> {
    const session = await this.provider.openOrg(this.orgId);
    const rows = await writeExecutorFor(this.orgId, session)
      .selectFrom('model_quota_windows')
      .select(['bucket', 'window_start', 'requests', 'tokens'])
      .where('model_key', '=', key)
      .execute();
    const keyState: QuotaKeyState = { buckets: new Map(), reservations: new Map() };
    for (const row of rows) {
      keyState.buckets.set(row.bucket as QuotaBucket, {
        windowStartMs: Number(row.window_start),
        requests: Number(row.requests),
        tokens: Number(row.tokens),
        reservedRequests: 0,
        reservedTokens: 0,
      });
    }
    return keyState;
  }

  private async persistKey(key: string, keyState: QuotaKeyState): Promise<void> {
    const session = await this.provider.openOrg(this.orgId);
    const executor = writeExecutorFor(this.orgId, session);
    for (const [bucket, state] of keyState.buckets) {
      await sql`
        INSERT INTO model_quota_windows
          (model_key, bucket, window_start, requests, tokens, reserved_requests, reserved_tokens)
        VALUES (
          ${key}, ${bucket}, ${state.windowStartMs}, ${state.requests}, ${state.tokens},
          ${state.reservedRequests}, ${state.reservedTokens}
        )
        ON CONFLICT(model_key, bucket) DO UPDATE SET
          window_start = excluded.window_start,
          requests = excluded.requests,
          tokens = excluded.tokens,
          reserved_requests = excluded.reserved_requests,
          reserved_tokens = excluded.reserved_tokens
      `.execute(executor);
    }
  }

  private stagePending(scopeId: string, key: string, keyState: QuotaKeyState): void {
    const keys = this.pendingByScope.get(scopeId) ?? new Map<string, QuotaKeyState>();
    keys.set(key, keyState);
    this.pendingByScope.set(scopeId, keys);
    if (this.pendingByScope.size > PENDING_SCOPES_MAX) {
      const oldest = this.pendingByScope.keys().next().value;
      if (oldest !== undefined) {
        this.pendingByScope.delete(oldest);
      }
    }
    this.transactions.afterCommit(this.orgId, () => {
      if (this.closed) {
        return;
      }
      this.state.set(key, keyState);
      const current = this.pendingByScope.get(scopeId);
      current?.delete(key);
      if (current !== undefined && current.size === 0) {
        this.pendingByScope.delete(scopeId);
      }
    });
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error(`model quota store for org ${this.orgId} is closed`);
    }
  }
}

function stateWith(key: string, keyState: QuotaKeyState): QuotaState {
  return { keys: new Map([[key, keyState]]) };
}

function cloneKeyState(keyState: QuotaKeyState): QuotaKeyState {
  const buckets = new Map<QuotaBucket, QuotaBucketState>();
  for (const [bucket, state] of keyState.buckets) {
    buckets.set(bucket, { ...state });
  }
  const reservations = new Map<string, QuotaReservation>();
  for (const [id, reservation] of keyState.reservations) {
    reservations.set(id, { buckets: reservation.buckets.map((entry) => ({ ...entry })) });
  }
  return { buckets, reservations };
}
