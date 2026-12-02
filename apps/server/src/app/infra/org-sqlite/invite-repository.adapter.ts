import { createHash } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { type Kysely, sql, type Transaction } from 'kysely';
import {
  type InviteRecord,
  InviteRepository,
  type IssueInviteRecordInput,
} from '../../domain/fleet/invite-repository.port.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

const INVITE_COLUMNS = ['id', 'node_name', 'expires_at', 'used_at', 'created_at'] as const;

function hashInviteCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

@Injectable()
export class InviteRepositoryAdapter extends InviteRepository {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async insert(orgId: string, invite: IssueInviteRecordInput): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const values = {
      org_id: orgId,
      id: invite.id,
      code_hash: hashInviteCode(invite.code),
      node_name: invite.nodeName,
      expires_at: invite.expiresAt,
      used_at: null,
      created_at: invite.createdAt,
    };
    if (session.dialect === 'postgres') {
      await executor.insertInto('invites').values(values).execute();
      return;
    }
    await sql`INSERT INTO invites (
      id, code_hash, node_name, expires_at, used_at, created_at
    ) VALUES (
      ${values.id}, ${values.code_hash}, ${values.node_name}, ${values.expires_at}, NULL,
      ${values.created_at}
    )`.execute(executor);
  }

  async findByCode(orgId: string, code: string): Promise<InviteRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('invites')
      .select(INVITE_COLUMNS)
      .where('code_hash', '=', hashInviteCode(code));
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const row = await query.executeTakeFirst();
    return row ? mapInvite(row) : null;
  }

  async markUsed(orgId: string, inviteId: string, usedAt: string): Promise<boolean> {
    return await this.consume(orgId, inviteId, usedAt, true);
  }

  async listActive(orgId: string, nowIso: string): Promise<InviteRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('invites')
      .select(INVITE_COLUMNS)
      .where('used_at', 'is', null)
      .where('expires_at', '>', nowIso);
    const query = session.dialect === 'postgres' ? base.where('org_id', '=', orgId) : base;
    const rows = await query.orderBy('created_at', 'desc').execute();
    return rows.map(mapInvite);
  }

  async revoke(orgId: string, inviteId: string, usedAt: string): Promise<boolean> {
    return await this.consume(orgId, inviteId, usedAt, false);
  }

  private async consume(
    orgId: string,
    inviteId: string,
    usedAt: string,
    requireUnexpired: boolean,
  ): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const scoped = executor
      .updateTable('invites')
      .set({ used_at: usedAt })
      .where('id', '=', inviteId)
      .where('used_at', 'is', null);
    const unexpired = requireUnexpired ? scoped.where('expires_at', '>', usedAt) : scoped;
    const query =
      session.dialect === 'postgres' ? unexpired.where('org_id', '=', orgId) : unexpired;
    const claimed = await query.returning('id').executeTakeFirst();
    return claimed !== undefined;
  }
}

function mapInvite(row: {
  id: string;
  node_name: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}): InviteRecord {
  return {
    id: row.id,
    nodeName: row.node_name,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    createdAt: row.created_at,
  };
}
