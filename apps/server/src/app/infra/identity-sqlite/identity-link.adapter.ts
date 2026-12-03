import { Injectable } from '@harnesys/brix';
import { IdentityLinkConflictException } from '../../domain/identity/identity.error.ts';
import {
  type ConsumedIdentityLinkCode,
  type ConsumeIdentityLinkCodeInput,
  type IdentityLinkRecord,
  IdentityLinkRepository,
  type IssueIdentityLinkCodeInput,
  type LinkIdentityInput,
} from '../../domain/identity/identity-link.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IdentityLinksTable } from '../persistence/schema/identity-db.ts';
import {
  runIdentityTransaction,
  withIdentityExecutor,
} from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class IdentityLinkAdapter extends IdentityLinkRepository {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async link(input: LinkIdentityInput): Promise<IdentityLinkRecord> {
    return runIdentityTransaction(this.identity, async (trx) => {
      const byIdentity = await trx
        .selectFrom('identity_links')
        .selectAll()
        .where('provider', '=', input.provider)
        .where('provider_user_id', '=', input.providerUserId)
        .executeTakeFirst();
      if (byIdentity && byIdentity.user_id !== input.userId) {
        throw new IdentityLinkConflictException(input.provider);
      }
      const existing = await trx
        .selectFrom('identity_links')
        .selectAll()
        .where('user_id', '=', input.userId)
        .where('provider', '=', input.provider)
        .executeTakeFirst();
      if (existing) {
        await trx
          .updateTable('identity_links')
          .set({
            provider_user_id: input.providerUserId,
            display_name: input.displayName ?? null,
            handle: input.handle ?? null,
            updated_at: input.at,
          })
          .where('user_id', '=', input.userId)
          .where('provider', '=', input.provider)
          .execute();
        return {
          userId: input.userId,
          provider: input.provider,
          providerUserId: input.providerUserId,
          displayName: input.displayName ?? null,
          handle: input.handle ?? null,
          createdAt: existing.created_at,
          updatedAt: input.at,
        };
      }
      await trx
        .insertInto('identity_links')
        .values({
          user_id: input.userId,
          provider: input.provider,
          provider_user_id: input.providerUserId,
          display_name: input.displayName ?? null,
          handle: input.handle ?? null,
          created_at: input.at,
          updated_at: input.at,
        })
        .execute();
      return {
        userId: input.userId,
        provider: input.provider,
        providerUserId: input.providerUserId,
        displayName: input.displayName ?? null,
        handle: input.handle ?? null,
        createdAt: input.at,
        updatedAt: input.at,
      };
    });
  }

  async findByIdentity(
    provider: string,
    providerUserId: string,
  ): Promise<IdentityLinkRecord | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('identity_links')
        .selectAll()
        .where('provider', '=', provider)
        .where('provider_user_id', '=', providerUserId)
        .executeTakeFirst();
      return row ? mapIdentityLink(row) : null;
    });
  }

  async findForUser(userId: string, provider: string): Promise<IdentityLinkRecord | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('identity_links')
        .selectAll()
        .where('user_id', '=', userId)
        .where('provider', '=', provider)
        .executeTakeFirst();
      return row ? mapIdentityLink(row) : null;
    });
  }

  async listByUser(userId: string): Promise<IdentityLinkRecord[]> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('identity_links')
        .selectAll()
        .where('user_id', '=', userId)
        .execute();
      return rows.map(mapIdentityLink);
    });
  }

  async unlink(userId: string, provider: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .deleteFrom('identity_links')
        .where('user_id', '=', userId)
        .where('provider', '=', provider)
        .execute();
    });
  }

  async issueCode(input: IssueIdentityLinkCodeInput): Promise<void> {
    await runIdentityTransaction(this.identity, async (trx) => {
      await trx.deleteFrom('identity_link_codes').where('expires_at', '<=', input.at).execute();
      await trx
        .deleteFrom('identity_link_codes')
        .where('user_id', '=', input.userId)
        .where('provider', '=', input.provider)
        .execute();
      await trx
        .insertInto('identity_link_codes')
        .values({
          code_hash: input.codeHash,
          user_id: input.userId,
          provider: input.provider,
          expires_at: input.expiresAt,
          created_at: input.at,
        })
        .execute();
    });
  }

  async consumeCode(input: ConsumeIdentityLinkCodeInput): Promise<ConsumedIdentityLinkCode | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .deleteFrom('identity_link_codes')
        .where('provider', '=', input.provider)
        .where('code_hash', '=', input.codeHash)
        .where('expires_at', '>', input.at)
        .returning('user_id')
        .executeTakeFirst();
      return row ? { userId: row.user_id } : null;
    });
  }
}

function mapIdentityLink(row: IdentityLinksTable): IdentityLinkRecord {
  return {
    userId: row.user_id,
    provider: row.provider,
    providerUserId: row.provider_user_id,
    displayName: row.display_name,
    handle: row.handle,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
