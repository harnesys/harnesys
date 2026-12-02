import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  AttemptExpiredException,
  AttemptTopologyException,
} from '../../domain/browser/browser-credential.error.ts';
import type { BrowserLoginAttemptInput } from '../../domain/browser/login-attempt.port.ts';
import {
  BrowserLoginAttemptPort,
  type BrowserLoginAttemptRef,
  type BrowserLoginAttemptStart,
  type BrowserLoginAttemptSubmit,
} from '../../domain/browser/login-attempt.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { BrowserLoginAttemptsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

const ATTEMPT_TTL_MS = 10 * 60_000;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class BrowserLoginAttemptAdapter extends BrowserLoginAttemptPort {
  private readonly buffers = new Map<
    string,
    { input: BrowserLoginAttemptInput; expiresAt: number }
  >();
  private readonly kinds = new Map<string, 'challenge' | 'manual'>();

  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async start(input: BrowserLoginAttemptStart): Promise<BrowserLoginAttemptRef> {
    const now = new Date();
    const attemptId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + ATTEMPT_TTL_MS);
    this.kinds.set(attemptId, input.kind);
    const session = await this.provider.openOrg(input.orgId);
    await this.writer(input.orgId, session)
      .insertInto('browser_login_attempts')
      .values({
        id: attemptId,
        org_id: input.orgId,
        credential_id: input.credentialId,
        run_id: input.runId,
        thread_id: input.threadId,
        status: 'waiting',
        expires_at: expiresAt.toISOString(),
        created_at: now.toISOString(),
      })
      .execute();
    return { attemptId, kind: input.kind, expiresAt: expiresAt.toISOString() };
  }

  async active(
    orgId: string,
    credentialId: string,
    threadId?: string | null,
  ): Promise<BrowserLoginAttemptRef | null> {
    const session = await this.provider.openOrg(orgId);
    let query = this.reader(orgId, session)
      .selectFrom('browser_login_attempts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('credential_id', '=', credentialId)
      .where('status', '=', 'waiting');
    if (threadId !== undefined && threadId !== null && threadId !== '') {
      query = query.where('thread_id', '=', threadId);
    }
    const row = await query.orderBy('created_at', 'desc').limit(1).executeTakeFirst();
    if (row === undefined || Date.parse(row.expires_at) <= Date.now()) {
      return null;
    }
    return {
      attemptId: row.id,
      kind: this.kinds.get(row.id) ?? 'challenge',
      expiresAt: row.expires_at,
    };
  }

  async takeInput(orgId: string, attemptId: string): Promise<BrowserLoginAttemptInput | null> {
    const buffer = this.buffers.get(attemptId);
    if (!buffer) {
      const row = await this.rowOf(orgId, attemptId);
      if (row === null) {
        return null;
      }
      if (Date.parse(row.expires_at) <= Date.now()) {
        await this.markExpired(orgId, attemptId);
        return null;
      }
      throw new AttemptTopologyException();
    }
    if (buffer.expiresAt <= Date.now()) {
      this.buffers.delete(attemptId);
      await this.markExpired(orgId, attemptId);
      return null;
    }
    return buffer.input;
  }

  async complete(orgId: string, attemptId: string): Promise<void> {
    this.buffers.delete(attemptId);
    this.kinds.delete(attemptId);
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('browser_login_attempts')
      .set({ status: 'completed' })
      .where('org_id', '=', orgId)
      .where('id', '=', attemptId)
      .execute();
  }

  async submit(input: BrowserLoginAttemptSubmit): Promise<{ accepted: boolean }> {
    const now = new Date().toISOString();
    const session = await this.provider.openOrg(input.orgId);
    const claimed = await this.writer(input.orgId, session)
      .updateTable('browser_login_attempts')
      .set({ status: 'completed' })
      .where('org_id', '=', input.orgId)
      .where('id', '=', input.attemptId)
      .where('credential_id', '=', input.credentialId)
      .where('status', '=', 'waiting')
      .where('expires_at', '>', now)
      .returning('expires_at')
      .executeTakeFirst();
    if (claimed === undefined) {
      const row = await this.rowOf(input.orgId, input.attemptId);
      if (row === null || row.credential_id !== input.credentialId) {
        return { accepted: false };
      }
      if (Date.parse(row.expires_at) <= Date.now()) {
        await this.markExpired(input.orgId, input.attemptId);
      }
      throw new AttemptExpiredException(input.attemptId);
    }
    this.buffers.set(input.attemptId, {
      input: input.input,
      expiresAt: Date.parse(claimed.expires_at),
    });
    return { accepted: true };
  }

  private async rowOf(
    orgId: string,
    attemptId: string,
  ): Promise<Selectable<BrowserLoginAttemptsTable> | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('browser_login_attempts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', attemptId)
      .executeTakeFirst();
    return row === undefined ? null : row;
  }

  private async markExpired(orgId: string, attemptId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('browser_login_attempts')
      .set({ status: 'expired' })
      .where('org_id', '=', orgId)
      .where('id', '=', attemptId)
      .where('status', '=', 'waiting')
      .execute();
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writer(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
}
